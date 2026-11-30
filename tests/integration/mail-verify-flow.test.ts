import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as confirmRoute } from '@/app/api/auth/email/verify/confirm/route';
import { POST as requestRoute } from '@/app/api/auth/email/verify/request/route';
import { getInstanceConfig } from '@/lib/config';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import { processMailQueue } from '@/lib/mail/worker';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';
import { getStoredUser } from '@/lib/server-auth';

import {
  createSmtpSink,
  generateTestCertificates,
  hasOpenssl,
  type SmtpSink,
} from '@tests/helpers/smtp-sink';
import { removeDir, sessionHeaders, useTempDataDir } from '@tests/support';
import { loginAs } from '@tests/support/api-auth';
import { json } from '@tests/support/http';

const OPENSSL = hasOpenssl();

let dataDir: string;
let sink: SmtpSink | null = null;
let certDir: string;
const saved = {
  path: process.env.DCS_CONFIG_PATH,
  inline: process.env.DCS_CONFIG,
};

beforeEach(() => {
  dataDir = useTempDataDir();
  resetAuthRateLimits();
});

afterEach(async () => {
  removeDir(dataDir);
  if (sink) {
    await sink.close();
    sink = null;
  }
  if (certDir) removeDir(certDir);
  if (saved.path === undefined) delete process.env.DCS_CONFIG_PATH;
  else process.env.DCS_CONFIG_PATH = saved.path;
  if (saved.inline === undefined) delete process.env.DCS_CONFIG;
  else process.env.DCS_CONFIG = saved.inline;
});

describe('verify email end-to-end через in-process SMTP', () => {
  it('request → worker → письмо → confirm', async ({ skip }) => {
    if (!OPENSSL) {
      skip('OpenSSL недоступен — E2E SMTP-подтверждение пропущено');
      return;
    }

    certDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-mail-e2e-'));
    const certificates = generateTestCertificates(certDir);
    sink = await createSmtpSink({
      user: 'dcs-test',
      password: 'test-pass',
      certificates,
    });

    const configPath = path.join(dataDir, 'dcs.config.json');
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        instance: { publicUrl: 'http://127.0.0.1:3000' },
        mail: {
          enabled: true,
          from: 'Digital Character Sheets <no-reply@example.org>',
          smtp: {
            host: '127.0.0.1',
            port: sink.port,
            user: 'dcs-test',
            password: 'test-pass',
            caFile: certificates.caPath,
          },
        },
      }),
    );
    process.env.DCS_CONFIG_PATH = configPath;
    delete process.env.DCS_CONFIG;
    getInstanceConfig({ fresh: true });
    expect(getMailRuntimeConfig().available).toBe(true);

    const { uid } = await loginAs('hero@example.com');
    const headers = await sessionHeaders(uid);
    const request = await requestRoute(json({}, headers));
    expect(request.status).toBe(200);

    const result = await processMailQueue({ nowMs: Date.now() + 1000 });
    expect(result.sent).toBe(1);
    expect(sink.messages).toHaveLength(1);

    // Текст письма цитируется quoted-printable: склеиваем мягкие переводы и
    // раскодируем `=3D`, чтобы достать ссылку с токеном.
    const decoded = sink.messages[0].raw
      .replace(/=\r?\n/g, '')
      .replace(/=3D/gi, '=');
    const match = /#token=([A-Za-z0-9_-]+)/.exec(decoded);
    expect(match).not.toBeNull();

    const confirm = await confirmRoute(json({ token: match![1] }));
    expect(confirm.status).toBe(200);
    expect((await getStoredUser(uid))?.contactEmailVerifiedAt).toBeTruthy();
  });
});
