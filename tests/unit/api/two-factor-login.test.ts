import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as requestRoute } from '@/app/api/auth/2fa/request/route';
import { POST as verifyRoute } from '@/app/api/auth/2fa/verify/route';
import { POST as loginRoute } from '@/app/api/auth/route';
import { GET as sessionRoute } from '@/app/api/auth/session/route';
import { totpCodeForStep } from '@/lib/security/totp';
import { getStoredUser } from '@/lib/server-auth';
import { writeStoredUser } from '@/lib/user-schema';

import { useTempDataDir } from '@tests/support';
import { registerAs, TEST_PASSWORD } from '@tests/support/api-auth';
import { json } from '@tests/support/http';
import { queuedMailJobs } from '@tests/support/mail-queue';
import {
  allCookies,
  cookieOf,
  createTwoFactorHarness,
  enableTotpForUser,
  type TwoFactorHarness,
} from '@tests/support/two-factor';

/**
 * Двухступенчатый вход целиком, через настоящие route handler'ы: пароль →
 * challenge → запрос кода → проверка → сессия.
 *
 * Проверяем главное обещание: до верного кода сессии нет, код одноразовый,
 * а лимит отправки не даёт превратить форму в рассылку.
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

/**
 * Включить второй фактор по почте в обход API: предусловия включения
 * проверяет отдельный тест, здесь нужен только результат.
 */
async function enableEmailOtpFor(
  uid: string,
  contactEmail = 'otp-hero@example.com',
): Promise<void> {
  const user = await getStoredUser(uid);
  if (!user) throw new Error('no user');
  await writeStoredUser(uid, {
    ...user,
    contactEmail,
    contactEmailVerifiedAt: '2026-01-01T00:00:00.000Z',
    contactEmailStatus: 'ok',
    emailOtpEnabled: true,
    emailOtpEnabledAt: '2026-01-02T00:00:00.000Z',
  });
}

/** Код из очереди писем: наружу он не отдаётся ни одним API. */
function queuedCode(): string {
  const job = queuedMailJobs().find((item) => item.kind === 'email_otp');
  if (!job) throw new Error('no queued email_otp mail');
  const match = /\b(\d{6})\b/.exec(String(job.text));
  if (!match) throw new Error('no code in queued mail');
  return match[1];
}

async function startChallenge(username: string, password = TEST_PASSWORD) {
  const response = await loginRoute(json({ username, password }));
  const body = await response.json();
  return { response, body, challenge: cookieOf(response, 'dcs_2fa') ?? '' };
}

describe('вход с кодом на почту', () => {
  it('пароль даёт challenge, а не сессию', async () => {
    env.setMail(true);
    const { uid } = await registerAs('otp-hero@example.com');
    await enableEmailOtpFor(uid);

    const { response, body, challenge } = await startChallenge(
      'otp-hero@example.com',
    );

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      success: false,
      reason: 'two_factor_required',
      twoFactorRequired: true,
      methods: ['email'],
    });
    expect(body.user).toBeUndefined();
    expect(challenge).toMatch(/^dcs_2fa=/);
    expect(allCookies(response)).not.toContain('dcs_session=');

    // Без второго шага сессии нет: /api/auth/session отвечает 401.
    const session = await sessionRoute(
      new Request('http://localhost/api/auth/session', {
        headers: { cookie: challenge },
      }),
    );
    expect(session.status).toBe(401);
  });

  it('код на почту завершает вход и гасит challenge', async () => {
    env.setMail(true);
    const { uid } = await registerAs('otp-hero@example.com');
    await enableEmailOtpFor(uid);
    const { challenge } = await startChallenge('otp-hero@example.com');

    const requested = await requestRoute(
      json({ method: 'email' }, { cookie: challenge }),
    );
    expect(requested.status).toBe(200);
    const sent = await requested.json();
    expect(sent).toMatchObject({
      success: true,
      method: 'email',
      sentTo: 'o***@example.com',
      codeLength: 6,
      retryAfterSeconds: 60,
    });
    // Код не попадает в ответ и не попадает в аудит очереди.
    expect(JSON.stringify(sent)).not.toContain(queuedCode());

    const verified = await verifyRoute(
      json({ method: 'email', code: queuedCode() }, { cookie: challenge }),
    );
    expect(verified.status).toBe(200);
    const verifiedBody = await verified.json();
    expect(verifiedBody.success).toBe(true);
    expect(verifiedBody.user.uid).toBe(uid);
    expect(verifiedBody.user.emailOtpEnabled).toBe(true);
    expect(cookieOf(verified, 'dcs_session')).toBeTruthy();

    // Сессия рабочая.
    const sessionCookie = cookieOf(verified, 'dcs_session') ?? '';
    const session = await sessionRoute(
      new Request('http://localhost/api/auth/session', {
        headers: { cookie: sessionCookie },
      }),
    );
    expect(session.status).toBe(200);

    // Challenge одноразовый: повтор с тем же кодом уже не проходит.
    const replay = await verifyRoute(
      json({ method: 'email', code: queuedCode() }, { cookie: challenge }),
    );
    expect(replay.status).toBe(401);
    expect((await replay.json()).reason).toBe('challenge_required');
  });

  it('неверный код не создаёт сессию', async () => {
    env.setMail(true);
    const { uid } = await registerAs('otp-hero@example.com');
    await enableEmailOtpFor(uid);
    const { challenge } = await startChallenge('otp-hero@example.com');
    await requestRoute(json({ method: 'email' }, { cookie: challenge }));

    const wrong = queuedCode() === '000000' ? '111111' : '000000';
    const verified = await verifyRoute(
      json({ method: 'email', code: wrong }, { cookie: challenge }),
    );
    expect(verified.status).toBe(401);
    expect((await verified.json()).reason).toBe('email_otp_invalid');
    expect(cookieOf(verified, 'dcs_session')).toBeNull();
  });

  it('пять неверных попыток удаляют код, после чего верный не подходит', async () => {
    env.setMail(true);
    const { uid } = await registerAs('otp-hero@example.com');
    await enableEmailOtpFor(uid);
    const { challenge } = await startChallenge('otp-hero@example.com');
    await requestRoute(json({ method: 'email' }, { cookie: challenge }));
    const code = queuedCode();
    const wrong = code === '000000' ? '111111' : '000000';

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const response = await verifyRoute(
        json({ method: 'email', code: wrong }, { cookie: challenge }),
      );
      expect((await response.json()).reason).toBe('email_otp_invalid');
    }
    const fifth = await verifyRoute(
      json({ method: 'email', code: wrong }, { cookie: challenge }),
    );
    expect(fifth.status).toBe(429);
    expect((await fifth.json()).reason).toBe('email_otp_too_many_attempts');

    const withRealCode = await verifyRoute(
      json({ method: 'email', code }, { cookie: challenge }),
    );
    expect((await withRealCode.json()).reason).toBe('email_otp_expired');
  });

  it('повторная отправка упирается в минутную паузу', async () => {
    env.setMail(true);
    const { uid } = await registerAs('otp-hero@example.com');
    await enableEmailOtpFor(uid);
    const { challenge } = await startChallenge('otp-hero@example.com');

    expect(
      (await requestRoute(json({ method: 'email' }, { cookie: challenge })))
        .status,
    ).toBe(200);
    const second = await requestRoute(
      json({ method: 'email' }, { cookie: challenge }),
    );
    expect(second.status).toBe(429);
    expect(second.headers.get('Retry-After')).toBeTruthy();
  });

  it('при выключенной почте способ не предлагается', async () => {
    env.setMail(false);
    const { uid } = await registerAs('otp-hero@example.com');
    await enableEmailOtpFor(uid);

    const { response, body } = await startChallenge('otp-hero@example.com');
    // Второй фактор настроен, но выполнить его нечем: вход закрыт, а не открыт.
    expect(response.status).toBe(403);
    expect(body.reason).toBe('method_unavailable');
    expect(body.methods).toBeUndefined();
  });

  it('неверный пароль не раскрывает способы и наличие почты', async () => {
    env.setMail(true);
    const { uid } = await registerAs('otp-hero@example.com');
    await enableEmailOtpFor(uid);

    const response = await loginRoute(
      json({
        username: 'otp-hero@example.com',
        password: 'definitely-wrong-1234',
      }),
    );
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.reason).toBe('invalid_credentials');
    // Ни способов, ни признака «почта настроена» до верного пароля.
    expect(body.methods).toBeUndefined();
    expect(body.twoFactorRequired).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('email');
  });

  it('запрос кода без challenge отклоняется', async () => {
    const response = await requestRoute(json({ method: 'email' }));
    expect(response.status).toBe(401);
    expect((await response.json()).reason).toBe('challenge_required');
  });

  it('неизвестный способ не отправляет письмо', async () => {
    env.setMail(true);
    const { uid } = await registerAs('otp-hero@example.com');
    await enableEmailOtpFor(uid);
    const { challenge } = await startChallenge('otp-hero@example.com');

    const response = await requestRoute(
      json({ method: 'sms' }, { cookie: challenge }),
    );
    expect(response.status).toBe(400);
    expect(queuedMailJobs()).toHaveLength(0);
  });

  it('TOTP и почта вместе дают оба способа, TOTP первым', async () => {
    env.setMail(true);
    const { uid } = await registerAs('otp-both');
    await enableEmailOtpFor(uid, 'both@example.com');

    const { secret, step } = await enableTotpForUser(uid, TEST_PASSWORD);

    const { body } = await startChallenge('otp-both');
    expect(body.methods).toEqual(['totp', 'email']);
  });

  it('вход по TOTP через вторую ступень создаёт сессию', async () => {
    const { uid } = await registerAs('otp-totp');
    const { secret, step } = await enableTotpForUser(uid, TEST_PASSWORD);

    const { body, challenge } = await startChallenge('otp-totp');
    expect(body.methods).toEqual(['totp']);

    const verified = await verifyRoute(
      json(
        { method: 'totp', code: totpCodeForStep(secret, step + 1) },
        { cookie: challenge },
      ),
    );
    expect(verified.status).toBe(200);
    expect(cookieOf(verified, 'dcs_session')).toBeTruthy();
  });
});
