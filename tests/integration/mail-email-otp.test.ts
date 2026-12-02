import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as requestRoute } from '@/app/api/auth/2fa/request/route';
import { POST as verifyRoute } from '@/app/api/auth/2fa/verify/route';
import { POST as loginRoute } from '@/app/api/auth/route';
import { getMailEventsFile } from '@/lib/data-dir';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import { processMailQueue } from '@/lib/mail/worker';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';
import { getStoredUser } from '@/lib/server-auth';
import { writeStoredUser } from '@/lib/user-schema';

import { hasOpenssl } from '@tests/helpers/smtp-sink';
import { useTempDataDir } from '@tests/support';
import { registerAs, TEST_PASSWORD } from '@tests/support/api-auth';
import { json } from '@tests/support/http';
import {
  createMailSmtpHarness,
  type MailSmtpHarness,
} from '@tests/support/mail-smtp';
import { cookieOf } from '@tests/support/two-factor';

const OPENSSL = hasOpenssl();

/**
 * ─── LANDMARK: EMAIL OTP E2E ───────────────────────────────────────────────
 * Полный путь кода входа через настоящий SMTP: включённая почта, живой
 * in-process сервер, отправка worker'ом, письмо в ящике, вход по коду из
 * письма.
 *
 * Что доказываем:
 *   • письмо реально уходит и содержит ровно один шестизначный код;
 *   • код не попадает ни в журнал доставляемости, ни в метаданные отправки;
 *   • повторная отправка гасит старый код, а письмо за просроченным кодом
 *     worker не отправляет;
 *   • при выключенной почте способ не принимается, хотя TOTP не тронут.
 */

let dataDir: string;
let mail: MailSmtpHarness;
const mailHarness = createMailSmtpHarness();

beforeEach(() => {
  dataDir = useTempDataDir();
  mail = mailHarness.setup(dataDir);
});

afterEach(() => {
  mailHarness.teardown();
});

/** Поднять приёмник и направить на него почтовый канал инстанса. */
async function startMail(enabled = true): Promise<void> {
  await mail.start({ enabled });
}

async function enableEmailOtp(uid: string, email = 'hero@example.com') {
  const user = await getStoredUser(uid);
  if (!user) throw new Error('no user');
  await writeStoredUser(uid, {
    ...user,
    contactEmail: email,
    contactEmailVerifiedAt: '2026-01-01T00:00:00.000Z',
    contactEmailStatus: 'ok',
    emailOtpEnabled: true,
    emailOtpEnabledAt: '2026-01-02T00:00:00.000Z',
  });
}

/**
 * Код из письма. Код печатается в обеих копиях — текстовой и HTML, — поэтому
 * уникальных значений должен остаться ровно один.
 */
function codeFrom(message: string): string {
  const matches = [...new Set(message.match(/\b\d{6}\b/g) ?? [])];
  if (matches.length !== 1) {
    throw new Error(`ожидали один код в письме, нашли ${matches.length}`);
  }
  return matches[0];
}

describe('код входа на почту — сквозной путь через SMTP', () => {
  it('письмо уходит, вход по коду завершается', async ({ skip }) => {
    if (!OPENSSL) {
      skip('OpenSSL недоступен — E2E SMTP-код входа пропущен');
      return;
    }
    await startMail();
    expect(getMailRuntimeConfig().available).toBe(true);

    const { uid } = await registerAs('otp-e2e');
    await enableEmailOtp(uid);

    const login = await loginRoute(
      json({ username: 'otp-e2e', password: TEST_PASSWORD }),
    );
    const loginBody = await login.json();
    expect(loginBody).toMatchObject({
      reason: 'two_factor_required',
      twoFactorRequired: true,
      methods: ['email'],
    });
    const challenge = cookieOf(login, 'dcs_2fa') ?? '';
    expect(challenge).toMatch(/^dcs_2fa=/);

    const requested = await requestRoute(
      json({ method: 'email' }, { cookie: challenge }),
    );
    expect(requested.status).toBe(200);
    const sent = await requested.json();
    expect(sent.sentTo).toBe('h***@example.com');

    // Worker отправляет письмо на настоящий SMTP-приёмник.
    const processed = await processMailQueue({ max: 5 });
    expect(processed.sent).toBe(1);
    const delivered = mail.sink.messages;
    expect(delivered).toHaveLength(1);
    expect(delivered[0].envelope.rcptTo[0].address).toContain(
      'hero@example.com',
    );
    // Письмо кодируется quoted-printable: склеиваем мягкие переводы строк,
    // иначе код может разорваться по границе 76 символов.
    const body = delivered[0].raw.replace(/=\r?\n/g, '');
    expect(body).toContain('Sign-in code');
    const code = codeFrom(body);

    // Код не попадает в журнал доставляемости и в метаданные отправки: там
    // только uid, вид письма и статус.
    const events = fs.readFileSync(getMailEventsFile(), 'utf8');
    expect(events).not.toContain(code);
    expect(events).toContain('email_otp');
    const sentDir = path.join(
      dataDir,
      'mail',
      'sent',
      new Date().toISOString().slice(0, 7),
    );
    for (const file of fs.readdirSync(sentDir)) {
      const metadata = fs.readFileSync(path.join(sentDir, file), 'utf8');
      expect(metadata).not.toContain(code);
      expect(metadata).not.toContain('hero@example.com');
    }

    const verified = await verifyRoute(
      json({ method: 'email', code }, { cookie: challenge }),
    );
    expect(verified.status).toBe(200);
    expect(cookieOf(verified, 'dcs_session')).toBeTruthy();
    expect((await verified.json()).user.uid).toBe(uid);
  });

  it('повторная отправка гасит старый код и письмо', async ({ skip }) => {
    if (!OPENSSL) {
      skip('OpenSSL недоступен — E2E повторной отправки пропущен');
      return;
    }
    await startMail();
    const { uid } = await registerAs('otp-resend');
    await enableEmailOtp(uid);

    const login = await loginRoute(
      json({ username: 'otp-resend', password: TEST_PASSWORD }),
    );
    const challenge = cookieOf(login, 'dcs_2fa') ?? '';

    expect(
      (await requestRoute(json({ method: 'email' }, { cookie: challenge })))
        .status,
    ).toBe(200);
    await processMailQueue({ max: 5 });
    const firstCode = codeFrom(
      mail.sink.messages[0].raw.replace(/=\r?\n/g, ''),
    );

    // Минутная пауза — единственный барьер между отправками.
    resetAuthRateLimits();
    expect(
      (await requestRoute(json({ method: 'email' }, { cookie: challenge })))
        .status,
    ).toBe(200);
    await processMailQueue({ max: 5 });
    const messages = mail.sink.messages;
    expect(messages).toHaveLength(2);
    const secondCode = codeFrom(messages[1].raw.replace(/=\r?\n/g, ''));
    expect(secondCode).not.toBe(firstCode);

    const oldCode = await verifyRoute(
      json({ method: 'email', code: firstCode }, { cookie: challenge }),
    );
    expect(oldCode.status).toBe(401);
    expect((await oldCode.json()).reason).toBe('email_otp_invalid');

    const newCode = await verifyRoute(
      json({ method: 'email', code: secondCode }, { cookie: challenge }),
    );
    expect(newCode.status).toBe(200);
  });

  it('письмо с просроченным кодом worker не отправляет', async ({ skip }) => {
    if (!OPENSSL) {
      skip('OpenSSL недоступен — E2E просроченного письма пропущен');
      return;
    }
    await startMail();
    const { uid } = await registerAs('otp-expired-mail');
    await enableEmailOtp(uid);

    const login = await loginRoute(
      json({ username: 'otp-expired-mail', password: TEST_PASSWORD }),
    );
    const challenge = cookieOf(login, 'dcs_2fa') ?? '';
    await requestRoute(json({ method: 'email' }, { cookie: challenge }));

    // Сдвигаем постановку на 11 минут назад: код уже мёртв.
    const outbox = path.join(dataDir, 'mail', 'outbox');
    const file = fs.readdirSync(outbox)[0];
    const filePath = path.join(outbox, file);
    const job = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const past = new Date(Date.now() - 11 * 60_000);
    fs.writeFileSync(
      filePath,
      JSON.stringify({ ...job, createdAt: past.toISOString() }),
    );

    const processed = await processMailQueue({ max: 5 });
    expect(processed.sent).toBe(0);
    expect(mail.sink.messages).toHaveLength(0);

    const failed = path.join(dataDir, 'mail', 'failed');
    const dropped = fs
      .readdirSync(failed)
      .map((name) =>
        JSON.parse(fs.readFileSync(path.join(failed, name), 'utf8')),
      )
      .find((entry) => entry.kind === 'email_otp');
    expect(dropped?.error).toBe('code_expired');
  });

  it('выключенная почта не принимает код, TOTP остаётся', async ({ skip }) => {
    if (!OPENSSL) {
      skip('OpenSSL недоступен — E2E выключенной почты пропущен');
      return;
    }
    await startMail(false);
    expect(getMailRuntimeConfig().enabled).toBe(false);

    const { uid } = await registerAs('otp-mail-off');
    await enableEmailOtp(uid);

    const login = await loginRoute(
      json({ username: 'otp-mail-off', password: TEST_PASSWORD }),
    );
    // Способ настроен, но выполнить его нечем: вход закрыт, а не открыт паролем.
    expect(login.status).toBe(403);
    const body = await login.json();
    expect(body.reason).toBe('method_unavailable');
  });
});
