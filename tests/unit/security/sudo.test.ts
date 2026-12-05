import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resetAuthRateLimits } from '@/lib/security/rate-limit';
import {
  clearSessionSudo,
  getSessionSudoUntil,
  revokeSession,
} from '@/lib/security/sessions';
import { clearSudo, issueSudo, readSudo } from '@/lib/security/sudo';
import { resetWriteSeqGuard } from '@/lib/server-storage';
import { createSession, readSession } from '@/lib/session';

import { removeDir, useTempDataDir } from '@tests/support';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  resetAuthRateLimits();
  resetWriteSeqGuard();
});

afterEach(() => {
  removeDir(dataDir);
  resetWriteSeqGuard();
});

function requestWith(cookie: string): Request {
  return new Request('http://localhost/api/auth/re-auth', {
    headers: { cookie },
  });
}

function valueOf(setCookie: string): string {
  return setCookie.split(';')[0];
}

describe('sudo: cookie, TTL и привязка к сессии', () => {
  it('выдаёт cookie на 10 минут и читает активное окно', async () => {
    const created = await createSession('sudo-user');
    const session = await readSession(
      requestWith(`dcs_session=${created.value}`),
    );
    expect(session).not.toBeNull();

    const issued = await issueSudo(session!);
    expect(issued).not.toBeNull();
    const sudoPair = valueOf(issued!.cookieHeader);
    expect(sudoPair.startsWith('dcs_sudo=')).toBe(true);
    expect(issued!.cookieHeader).toContain('HttpOnly');
    expect(issued!.cookieHeader).toContain('SameSite=Lax');
    expect(issued!.cookieHeader).toContain('Path=/');
    expect(issued!.cookieHeader).toContain('Max-Age=600');
    expect(issued!.expiresAt).toBeTruthy();

    const state = await readSudo(
      requestWith(`dcs_session=${created.value}; ${sudoPair}`),
      session!,
    );
    expect(state.active).toBe(true);
    expect(state.expiresAt).toBe(issued!.expiresAt);
    expect(await getSessionSudoUntil(created.jti, 'sudo-user')).toBe(
      issued!.expiresAt,
    );
  });

  it('истекает ровно через 600 секунд и не продлевается чтением', async () => {
    const created = await createSession('sudo-ttl');
    const session = await readSession(
      requestWith(`dcs_session=${created.value}`),
    );
    const issued = await issueSudo(session!);
    const sudoPair = valueOf(issued!.cookieHeader);
    // exp округляется вниз до секунды; берём точку отсчёта от самого exp,
    // иначе вызов на границе секунды попадает ровно в exp и тест флапает.
    const nowMs = Date.parse(issued!.expiresAt) - 600_000;

    const still = await readSudo(
      requestWith(`dcs_session=${created.value}; ${sudoPair}`),
      session!,
      nowMs + 599_999,
    );
    expect(still.active).toBe(true);

    const expired = await readSudo(
      requestWith(`dcs_session=${created.value}; ${sudoPair}`),
      session!,
      nowMs + 601_000,
    );
    expect(expired.active).toBe(false);
    expect(
      await getSessionSudoUntil(created.jti, 'sudo-user', nowMs + 601_000),
    ).toBeNull();
  });

  it('не принимает cookie чужой сессии и подделанную подпись', async () => {
    const first = await createSession('sudo-first');
    const second = await createSession('sudo-second');
    const firstSession = await readSession(
      requestWith(`dcs_session=${first.value}`),
    );
    const secondSession = await readSession(
      requestWith(`dcs_session=${second.value}`),
    );
    const issued = await issueSudo(firstSession!);
    const sudoPair = valueOf(issued!.cookieHeader);

    const foreign = await readSudo(
      requestWith(`dcs_session=${second.value}; ${sudoPair}`),
      secondSession!,
    );
    expect(foreign.active).toBe(false);

    const tampered = `${sudoPair.slice(0, -1)}x`;
    const broken = await readSudo(
      requestWith(`dcs_session=${first.value}; ${tampered}`),
      firstSession!,
    );
    expect(broken.active).toBe(false);
  });

  it('отзыв сессии и clearSudo убивают окно', async () => {
    const created = await createSession('sudo-revoke');
    const session = await readSession(
      requestWith(`dcs_session=${created.value}`),
    );
    const issued = await issueSudo(session!);
    const sudoPair = valueOf(issued!.cookieHeader);

    await revokeSession(created.jti);
    const afterRevoke = await readSudo(
      requestWith(`dcs_session=${created.value}; ${sudoPair}`),
      session!,
    );
    expect(afterRevoke.active).toBe(false);
  });

  it('clearSudo снимает sudoUntil и отдаёт очистку обеих cookie', async () => {
    const created = await createSession('sudo-clear');
    const session = await readSession(
      requestWith(`dcs_session=${created.value}`),
    );
    const issued = await issueSudo(session!);
    const sudoPair = valueOf(issued!.cookieHeader);

    const headers = await clearSudo(session!);
    expect(headers).toHaveLength(2);
    for (const header of headers) {
      expect(header).toContain('Max-Age=0');
    }
    expect(await getSessionSudoUntil(created.jti, 'sudo-clear')).toBeNull();
    expect(
      (
        await readSudo(
          requestWith(`dcs_session=${created.value}; ${sudoPair}`),
          session!,
        )
      ).active,
    ).toBe(false);
  });
});

describe('sessions: sudoUntil в реестре', () => {
  it('clearSessionSudo не гасит саму сессию', async () => {
    const created = await createSession('sudo-record');
    const until = new Date(Date.now() + 600_000).toISOString();
    const { setSessionSudo } = await import('@/lib/security/sessions');
    expect(await setSessionSudo(created.jti, until)).toBe(true);
    expect(await getSessionSudoUntil(created.jti)).toBe(until);

    expect(await clearSessionSudo(created.jti)).toBe(true);
    expect(await getSessionSudoUntil(created.jti)).toBeNull();
    const alive = await readSession(
      requestWith(`dcs_session=${created.value}`),
    );
    expect(alive).not.toBeNull();
  });
});
