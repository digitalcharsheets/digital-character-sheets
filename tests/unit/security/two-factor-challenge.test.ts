import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { newUid } from '@/lib/ids';
import {
  clearTwoFactorCookieHeader,
  consumeTwoFactorChallenge,
  createTwoFactorChallenge,
  readTwoFactorChallenge,
} from '@/lib/security/two-factor-challenge';
import { getTwoFactorChallengesFile } from '@/lib/storage';

import { readJson, removeDir, useTempDataDir } from '@tests/support';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  delete process.env.DCS_COOKIE_INSECURE;
});

afterEach(() => {
  removeDir(dataDir);
  delete process.env.DCS_COOKIE_INSECURE;
});

const NOW = Date.parse('2026-12-01T12:00:00.000Z');

/** Запрос с одной cookie — ровно так challenge приходит из браузера. */
function withCookie(cookieHeader: string): Request {
  return new Request('http://localhost/api/auth/2fa/verify', {
    method: 'POST',
    headers: { cookie: cookieHeader.split(';')[0] },
  });
}

describe('challenge второй ступени', () => {
  it('подписывает cookie и читает её обратно', async () => {
    const uid = newUid();
    const created = await createTwoFactorChallenge(uid, NOW);

    expect(created.cookieHeader).toContain('dcs_2fa=');
    expect(created.cookieHeader).toContain('HttpOnly');
    expect(created.cookieHeader).toContain('SameSite=Lax');
    expect(created.cookieHeader).toContain('Max-Age=300');
    expect(created.cookieHeader).not.toContain('Secure');
    // Пять минут: срок в ответе и Max-Age cookie совпадают.
    expect(Date.parse(created.expiresAt)).toBe(
      Math.floor(NOW / 1000) * 1000 + 5 * 60_000,
    );

    const verified = await readTwoFactorChallenge(
      withCookie(created.cookieHeader),
      NOW + 1000,
    );
    expect(verified).toEqual({ uid, jti: created.jti });
  });

  it('подделанная подпись не проходит', async () => {
    const uid = newUid();
    const created = await createTwoFactorChallenge(uid, NOW);
    const value = created.cookieHeader.split(';')[0];
    const tampered = `${value.slice(0, -1)}x`;

    expect(
      await readTwoFactorChallenge(
        new Request('http://localhost/', {
          headers: { cookie: tampered },
        }),
        NOW + 1000,
      ),
    ).toBeNull();
  });

  it('подмена uid в cookie не проходит', async () => {
    const uid = newUid();
    const other = newUid();
    const created = await createTwoFactorChallenge(uid, NOW);
    const value = created.cookieHeader.split(';')[0];
    const parts = value.split('=')[1].split('.');
    const swapped = `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3]}`;
    const forged = `dcs_2fa=${other}.${parts.slice(1).join('.')}`;

    expect(
      await readTwoFactorChallenge(
        new Request('http://localhost/', { headers: { cookie: forged } }),
        NOW + 1000,
      ),
    ).toBeNull();
    // Исходное значение всё ещё рабочее: подмена не «портит» запись.
    expect(
      await readTwoFactorChallenge(
        new Request('http://localhost/', {
          headers: { cookie: `dcs_2fa=${swapped}` },
        }),
        NOW + 1000,
      ),
    ).toEqual({ uid, jti: created.jti });
  });

  it('просроченный challenge не читается', async () => {
    const uid = newUid();
    const created = await createTwoFactorChallenge(uid, NOW);

    expect(
      await readTwoFactorChallenge(
        withCookie(created.cookieHeader),
        Date.parse(created.expiresAt),
      ),
    ).toBeNull();
  });

  it('challenge одноразовый', async () => {
    const uid = newUid();
    const created = await createTwoFactorChallenge(uid, NOW);
    const request = withCookie(created.cookieHeader);

    expect(await consumeTwoFactorChallenge(created.jti)).toBe(true);
    expect(await consumeTwoFactorChallenge(created.jti)).toBe(false);
    expect(await readTwoFactorChallenge(request, NOW + 1000)).toBeNull();
  });

  it('новый challenge гасит предыдущий', async () => {
    const uid = newUid();
    const first = await createTwoFactorChallenge(uid, NOW);
    const second = await createTwoFactorChallenge(uid, NOW + 1000);

    expect(
      await readTwoFactorChallenge(withCookie(first.cookieHeader), NOW + 2000),
    ).toBeNull();
    expect(
      await readTwoFactorChallenge(withCookie(second.cookieHeader), NOW + 2000),
    ).toEqual({ uid, jti: second.jti });

    const stored = readJson<{
      challenges: Record<string, { uid: string }>;
    }>(getTwoFactorChallengesFile());
    expect(Object.keys(stored.challenges)).toEqual([second.jti]);
  });

  it('протухшие записи вычищаются при следующей выдаче', async () => {
    const stale = newUid();
    const fresh = newUid();
    await createTwoFactorChallenge(stale, NOW);
    await createTwoFactorChallenge(fresh, NOW + 5 * 60_000 + 1);

    const stored = readJson<{ challenges: Record<string, { uid: string }> }>(
      getTwoFactorChallengesFile(),
    );
    const owners = Object.values(stored.challenges).map((item) => item.uid);
    expect(owners).toEqual([fresh]);
  });

  it('очистка cookie повторяет атрибуты выдачи', async () => {
    const header = clearTwoFactorCookieHeader();
    expect(header).toContain('dcs_2fa=');
    expect(header).toContain('Max-Age=0');
    expect(header).toContain('HttpOnly');
    expect(header).toContain('Path=/');
  });

  it('с Secure cookie получает префикс __Host-', async () => {
    process.env.DCS_COOKIE_SECURE = '1';
    try {
      const created = await createTwoFactorChallenge(newUid(), NOW);
      expect(created.cookieHeader).toContain('__Host-dcs_2fa=');
      expect(created.cookieHeader).toContain('Secure');
    } finally {
      delete process.env.DCS_COOKIE_SECURE;
    }
  });

  it('в LAN снимает Secure и __Host- даже в production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DCS_LAN', '1');
    try {
      const created = await createTwoFactorChallenge(newUid(), NOW);
      expect(created.cookieHeader).toContain('dcs_2fa=');
      expect(created.cookieHeader).not.toContain('__Host-');
      expect(created.cookieHeader).not.toContain('Secure');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
