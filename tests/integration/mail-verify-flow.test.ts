import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as confirmRoute } from '@/app/api/auth/email/verify/confirm/route';
import { POST as requestRoute } from '@/app/api/auth/email/verify/request/route';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import { processMailQueue } from '@/lib/mail/worker';
import { getStoredUser } from '@/lib/server-auth';

import { hasOpenssl } from '@tests/helpers/smtp-sink';
import { sessionHeaders, useTempDataDir } from '@tests/support';
import { loginAs } from '@tests/support/api-auth';
import { json } from '@tests/support/http';
import {
  createMailSmtpHarness,
  type MailSmtpHarness,
} from '@tests/support/mail-smtp';

const OPENSSL = hasOpenssl();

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

describe('verify email end-to-end через in-process SMTP', () => {
  it('request → worker → письмо → confirm', async ({ skip }) => {
    if (!OPENSSL) {
      skip('OpenSSL недоступен — E2E SMTP-подтверждение пропущено');
      return;
    }

    await mail.start();
    expect(getMailRuntimeConfig().available).toBe(true);

    const { uid } = await loginAs('hero@example.com');
    const headers = await sessionHeaders(uid);
    const request = await requestRoute(json({}, headers));
    expect(request.status).toBe(200);

    const result = await processMailQueue({ nowMs: Date.now() + 1000 });
    expect(result.sent).toBe(1);
    expect(mail.sink.messages).toHaveLength(1);

    // Текст письма цитируется quoted-printable: склеиваем мягкие переводы и
    // раскодируем `=3D`, чтобы достать ссылку с токеном.
    const decoded = mail.sink.messages[0].raw
      .replace(/=\r?\n/g, '')
      .replace(/=3D/gi, '=');
    const match = /#token=([A-Za-z0-9_-]+)/.exec(decoded);
    expect(match).not.toBeNull();

    const confirm = await confirmRoute(json({ token: match![1] }));
    expect(confirm.status).toBe(200);
    expect((await getStoredUser(uid))?.contactEmailVerifiedAt).toBeTruthy();
  });
});
