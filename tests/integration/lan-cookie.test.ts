import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { POST as preConsent } from '@/app/api/auth/pre-consent/route';
import { POST as loginRoute } from '@/app/api/auth/route';
import { getStoredUser } from '@/lib/identity';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';
import { writeStoredUser } from '@/lib/user-schema';

import { removeDir, useTempDataDir } from '@tests/support';
import { registerAs, TEST_PASSWORD } from '@tests/support/api-auth';
import { json } from '@tests/support/http';

/**
 * ─── LANDMARK: LAN COOKIES ─────────────────────────────────────────────────
 * Реальные route handler'ы в production-окружении: LAN снимает `Secure` и
 * `__Host-` у сессии и языка, публичный HTTPS-режим остаётся прежним.
 * Отдельно проверяем pre-consent: очистка сессии идёт через общий builder,
 * поэтому `__Host-` больше не остаётся в браузере после удаления аккаунта.
 */

let dataDir: string;

const consents = () => path.join(dataDir, 'consents.jsonl');

beforeEach(() => {
  dataDir = useTempDataDir();
  resetAuthRateLimits();
});

afterEach(() => {
  vi.unstubAllEnvs();
  removeDir(dataDir);
});

function setProduction(options: { lan?: boolean } = {}): void {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('DCS_COOKIE_SECURE', '');
  vi.stubEnv('DCS_COOKIE_INSECURE', '');
  vi.stubEnv('DCS_LAN', options.lan ? '1' : '');
}

function setCookies(response: Response): string[] {
  return response.headers.getSetCookie();
}

function cookieNamed(cookies: string[], name: string): string | undefined {
  return cookies.find((cookie) => cookie.startsWith(`${name}=`));
}

describe('LAN-режим: Set-Cookie без Secure и __Host-', () => {
  it('регистрация ставит dcs_session без Secure и без __Host-', async () => {
    setProduction({ lan: true });

    const registered = await registerAs('lan-register');
    expect(registered.res.status).toBe(200);

    const header = cookieNamed(setCookies(registered.res), 'dcs_session');
    expect(header).toBeDefined();
    expect(header).not.toContain('Secure');
    expect(header).not.toContain('__Host-');
    expect(header).toContain('HttpOnly');
    expect(header).toContain('SameSite=Lax');
  });

  it('вход ставит сессию и язык без Secure; имена без __Host-', async () => {
    setProduction({ lan: true });
    const registered = await registerAs('lan-login');
    const user = await getStoredUser(registered.uid);
    if (!user) throw new Error('пользователь не найден');
    await writeStoredUser(registered.uid, { ...user, language: 'ru' });

    const res = await loginRoute(
      json({ username: 'lan-login', password: TEST_PASSWORD }),
    );
    expect(res.status).toBe(200);

    const cookies = setCookies(res);
    const session = cookieNamed(cookies, 'dcs_session');
    const language = cookieNamed(cookies, 'dcs_language');
    expect(session).toBeDefined();
    expect(language).toBeDefined();
    expect(session).not.toContain('Secure');
    expect(language).not.toContain('Secure');
    expect(cookies.some((cookie) => cookie.startsWith('__Host-'))).toBe(false);
    expect(language).toContain('dcs_language=ru');
  });

  it('pre-consent delete стирает оба имени сессии без Secure', async () => {
    setProduction({ lan: true });
    await registerAs('lan-delete');
    fs.rmSync(consents(), { force: true });

    const res = await preConsent(
      json({
        action: 'delete',
        username: 'lan-delete',
        password: TEST_PASSWORD,
      }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).deleted).toBe(true);

    const cookies = setCookies(res);
    const legacy = cookieNamed(cookies, 'dcs_session');
    const host = cookieNamed(cookies, '__Host-dcs_session');
    expect(legacy).toBeDefined();
    expect(host).toBeDefined();
    expect(legacy).toContain('Max-Age=0');
    expect(host).toContain('Max-Age=0');
    expect(cookies.every((cookie) => !cookie.includes('Secure'))).toBe(true);
  });

  it('публичный production сохраняет Secure и __Host-', async () => {
    setProduction();
    const registered = await registerAs('public-login');
    const user = await getStoredUser(registered.uid);
    if (!user) throw new Error('пользователь не найден');
    await writeStoredUser(registered.uid, { ...user, language: 'ru' });

    const registration = cookieNamed(
      setCookies(registered.res),
      '__Host-dcs_session',
    );
    expect(registration).toBeDefined();
    expect(registration).toContain('Secure');

    const res = await loginRoute(
      json({ username: 'public-login', password: TEST_PASSWORD }),
    );
    expect(res.status).toBe(200);
    const cookies = setCookies(res);
    const session = cookieNamed(cookies, '__Host-dcs_session');
    const language = cookieNamed(cookies, 'dcs_language');
    expect(session).toBeDefined();
    expect(session).toContain('Secure');
    expect(language).toBeDefined();
    expect(language).toContain('Secure');
    expect(cookies.some((cookie) => cookie.startsWith('dcs_session='))).toBe(
      false,
    );
  });
});
