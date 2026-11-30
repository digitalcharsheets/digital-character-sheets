import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { instanceConfigSchema } from '@/lib/config';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import { createMailTransport } from '@/lib/mail/transport';

import {
  createSmtpSink,
  generateTestCertificates,
  hasOpenssl,
  type SmtpSink,
} from '@tests/helpers/smtp-sink';

const OPENSSL = hasOpenssl();

describe('SMTP транспорт на in-process приёмнике', () => {
  it('проходит STARTTLS и AUTH, письмо доходит с токеном', async ({ skip }) => {
    if (!OPENSSL) {
      // Условный skip: без openssl нельзя проверить TLS, но молча отключать
      // проверку нельзя.
      skip('OpenSSL недоступен — TLS-тест SMTP пропущен');
      return;
    }

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-smtp-'));
    let sink: SmtpSink | null = null;
    try {
      const certificates = generateTestCertificates(dir);
      sink = await createSmtpSink({
        user: 'dcs-test',
        password: 'test-pass',
        certificates,
      });

      const config = instanceConfigSchema.parse({
        instance: { publicUrl: 'http://127.0.0.1:3000' },
        mail: {
          enabled: true,
          from: 'Digital Character Sheets <no-reply@example.org>',
          bounceTo: 'bounces@example.org',
          smtp: {
            host: '127.0.0.1',
            port: sink.port,
            secure: false,
            user: 'dcs-test',
            password: 'test-pass',
            caFile: certificates.caPath,
          },
        },
      });
      const runtime = getMailRuntimeConfig({
        config,
        env: { NODE_ENV: 'test' } as NodeJS.ProcessEnv,
        log: false,
      });
      expect(runtime.available).toBe(true);

      const transport = createMailTransport(runtime);
      const result = await transport.send({
        to: 'Hero@Example.org',
        subject: 'Подтверждение адреса',
        text: 'Ссылка: https://dcs.example.org/verify-email#token=SMTP-TOKEN-1',
        html: '<p>Ссылка: https://dcs.example.org/verify-email#token=SMTP-TOKEN-1</p>',
      });
      expect(result.messageId).toBeTruthy();

      for (let i = 0; i < 100 && sink.messages.length === 0; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(sink.messages).toHaveLength(1);
      const message = sink.messages[0];
      expect(message.secure).toBe(true);
      expect(message.envelope.rcptTo[0].address).toBe('hero@example.org');
      // bounceTo уходит в MAIL FROM/Return-Path, а From остаётся красивым.
      const mailFrom = message.envelope.mailFrom as { address: string };
      expect(mailFrom.address).toBe('bounces@example.org');
      expect(message.raw).toContain('SMTP-TOKEN-1');
      expect(message.raw).toContain('no-reply@example.org');
      expect(message.raw).toContain('Subject:');

      // Неверный пароль отвергается сервером: AUTH действительно проверяется.
      const badRuntime = {
        ...runtime,
        smtp: { ...runtime.smtp, password: 'wrong-password' },
      };
      const badTransport = createMailTransport(badRuntime);
      await expect(
        badTransport.send({
          to: 'hero@example.org',
          subject: 'bad auth',
          text: 'x',
          html: '<p>x</p>',
        }),
      ).rejects.toThrow();
    } finally {
      if (sink) await sink.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
