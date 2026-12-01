import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DELETE as disableRoute,
  POST as enableRoute,
} from '@/app/api/auth/email-otp/route';
import { totpCodeForStep } from '@/lib/security/totp';
import { getStoredUser } from '@/lib/server-auth';
import { writeStoredUser } from '@/lib/user-schema';

import { sessionCookie, useTempDataDir } from '@tests/support';
import { registerAs, TEST_PASSWORD } from '@tests/support/api-auth';
import { json } from '@tests/support/http';
import {
  createTwoFactorHarness,
  enableTotpForUser,
  type TwoFactorHarness,
} from '@tests/support/two-factor';

/**
 * Включение и выключение второго фактора по почте: предусловия (почта, адрес,
 * пароль, TOTP-код) и последствия (сессии, флаг в профиле).
 */

let dataDir: string;
let env: TwoFactorHarness;
const harness = createTwoFactorHarness();

beforeEach(() => {
  dataDir = useTempDataDir();
  env = harness.setup(dataDir);
});

afterEach(() => {
  harness.teardown();
});

/** Подтверждённый контакт в профиле — то, что пользователь уже сделал до включения. */
async function setVerifiedContact(
  uid: string,
  email = 'hero@example.com',
): Promise<void> {
  const user = await getStoredUser(uid);
  if (!user) throw new Error('no user');
  await writeStoredUser(uid, {
    ...user,
    contactEmail: email,
    contactEmailVerifiedAt: '2026-01-01T00:00:00.000Z',
    contactEmailStatus: 'ok',
  });
}

/** Контакт без подтверждения: адрес есть, но письма на него не ходят. */
async function setUnverifiedContact(
  uid: string,
  email = 'hero@example.com',
): Promise<void> {
  const user = await getStoredUser(uid);
  if (!user) throw new Error('no user');
  await writeStoredUser(uid, { ...user, contactEmail: email });
}

const enable = (cookie: string, body: Record<string, unknown> = {}) =>
  enableRoute(json({ currentPassword: TEST_PASSWORD, ...body }, { cookie }));

const disable = (cookie: string, body: Record<string, unknown> = {}) =>
  disableRoute(json({ currentPassword: TEST_PASSWORD, ...body }, { cookie }));

describe('API включения email-OTP', () => {
  it('включает способ без TOTP при подтверждённой почте', async () => {
    env.setMail(true);
    const { uid, cookie } = await registerAs('otp-settings');
    await setVerifiedContact(uid);

    const response = await enable(cookie);
    expect(response.status).toBe(200);

    const stored = await getStoredUser(uid);
    expect(stored?.emailOtpEnabled).toBe(true);
    expect(stored?.emailOtpEnabledAt).toBeTruthy();
  });

  it('без сессии — 401', async () => {
    env.setMail(true);
    const response = await enableRoute(
      json({ currentPassword: TEST_PASSWORD }),
    );
    expect(response.status).toBe(401);
  });

  it('неверный пароль — 403 и флаг не меняется', async () => {
    env.setMail(true);
    const { uid, cookie } = await registerAs('otp-settings');
    await setVerifiedContact(uid);

    const response = await enable(cookie, {
      currentPassword: 'wrong-pass-1234',
    });
    expect(response.status).toBe(403);
    expect((await response.json()).reason).toBe('invalid_password');
    expect((await getStoredUser(uid))?.emailOtpEnabled).toBe(false);
  });

  it('неподтверждённый адрес не даёт включить', async () => {
    env.setMail(true);
    const { uid, cookie } = await registerAs('otp-settings');
    await setUnverifiedContact(uid);

    const response = await enable(cookie);
    expect(response.status).toBe(400);
    expect((await response.json()).reason).toBe('contact_unverified');
  });

  it('выключенная почта на инстансе не даёт включить', async () => {
    env.setMail(false);
    const { uid, cookie } = await registerAs('otp-settings');
    await setVerifiedContact(uid);

    const response = await enable(cookie);
    expect(response.status).toBe(503);
    expect((await response.json()).reason).toBe('mail_unavailable');
    expect((await getStoredUser(uid))?.emailOtpEnabled).toBe(false);
  });

  it('при включённом TOTP требует текущий код', async () => {
    env.setMail(true);
    const { uid, cookie } = await registerAs('otp-settings');
    await setVerifiedContact(uid);
    const { secret, step } = await enableTotpForUser(uid, TEST_PASSWORD);

    const withoutCode = await enable(cookie);
    expect(withoutCode.status).toBe(403);
    expect((await withoutCode.json()).reason).toBe('totp_invalid');

    const withCode = await enable(cookie, {
      code: totpCodeForStep(secret, step + 1),
    });
    expect(withCode.status).toBe(200);
    expect((await getStoredUser(uid))?.emailOtpEnabled).toBe(true);
  });

  it('повторное включение — 409', async () => {
    env.setMail(true);
    const { uid, cookie } = await registerAs('otp-settings');
    await setVerifiedContact(uid);

    expect((await enable(cookie)).status).toBe(200);
    const again = await enable(cookie);
    expect(again.status).toBe(409);
    expect((await again.json()).reason).toBe('already_enabled');
  });

  it('выключение снимает флаг и гасит коды', async () => {
    env.setMail(true);
    const { uid, cookie } = await registerAs('otp-settings');
    await setVerifiedContact(uid);
    expect((await enable(cookie)).status).toBe(200);

    const response = await disable(cookie);
    expect(response.status).toBe(200);
    const stored = await getStoredUser(uid);
    expect(stored?.emailOtpEnabled).toBe(false);
    expect(stored?.emailOtpEnabledAt).toBeUndefined();
  });

  it('повторное выключение — 409', async () => {
    env.setMail(true);
    const { cookie } = await registerAs('otp-settings');
    const response = await disable(cookie);
    expect(response.status).toBe(409);
    expect((await response.json()).reason).toBe('already_disabled');
  });

  it('включение гасит другие сессии, но не текущую', async () => {
    env.setMail(true);
    const { uid, cookie } = await registerAs('otp-settings');
    await setVerifiedContact(uid);

    // Вторая сессия «с другого устройства».
    const secondCookie = await sessionCookie(uid);

    expect((await enable(cookie)).status).toBe(200);

    const { GET: sessionRoute } = await import('@/app/api/auth/session/route');
    const current = await sessionRoute(
      new Request('http://localhost/api/auth/session', {
        headers: { cookie },
      }),
    );
    expect(current.status).toBe(200);
    const other = await sessionRoute(
      new Request('http://localhost/api/auth/session', {
        headers: { cookie: secondCookie },
      }),
    );
    expect(other.status).toBe(401);
  });
});
