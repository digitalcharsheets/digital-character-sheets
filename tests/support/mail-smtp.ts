/**
 * Обвязка интеграционных тестов почты: временный data-dir, in-process SMTP-
 * приёмник и конфиг инстанса, направленный на него.
 *
 * Один и тот же каркас нужен E2E подтверждения адреса и E2E кода входа:
 * поднимать сервер и хранить путь к сертификатам в каждом файле — это копия,
 * которая расходится при первом же изменении конфига.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { getInstanceConfig } from '@/lib/config';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';

import {
  createSmtpSink,
  generateTestCertificates,
  type SmtpSink,
} from '../helpers/smtp-sink';
import { removeDir } from './data-dir';

export interface MailSmtpHarness {
  /** SMTP-приёмник после `start()`; до него — ошибка. */
  readonly sink: SmtpSink;
  /** Поднять приёмник и направить на него почтовый канал. */
  start(options?: { enabled?: boolean }): Promise<SmtpSink>;
}

export interface MailSmtpHarnessApi {
  /** `dataDir` создаёт тест (`useTempDataDir`) — обвязка его не заводит. */
  setup(dataDir: string): MailSmtpHarness;
  teardown(): void;
}

const saved: { path?: string; inline?: string } = {
  path: process.env.DCS_CONFIG_PATH,
  inline: process.env.DCS_CONFIG,
};

export function createMailSmtpHarness(): MailSmtpHarnessApi {
  let dataDir = '';
  let sink: SmtpSink | null = null;
  let certDir = '';

  return {
    setup(dir: string): MailSmtpHarness {
      dataDir = dir;
      sink = null;
      certDir = '';
      saved.path = process.env.DCS_CONFIG_PATH;
      saved.inline = process.env.DCS_CONFIG;
      resetAuthRateLimits();

      return {
        get sink(): SmtpSink {
          if (!sink)
            throw new Error('SMTP-приёмник не поднят: вызовите start()');
          return sink;
        },
        async start(options = {}): Promise<SmtpSink> {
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
                enabled: options.enabled ?? true,
                from: 'Digital Character Sheets <no-reply@example.org>',
                smtp: {
                  host: '127.0.0.1',
                  port: sink.port,
                  secure: false,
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
          return sink;
        },
      };
    },
    teardown(): void {
      // Закрытие сокета асинхронное, но тесту уже нечего ждать: закрываем
      // синхронно доступную часть, остальное отпустит GC процесса воркера.
      void sink?.close();
      sink = null;
      if (certDir) removeDir(certDir);
      certDir = '';
      if (saved.path === undefined) delete process.env.DCS_CONFIG_PATH;
      else process.env.DCS_CONFIG_PATH = saved.path;
      if (saved.inline === undefined) delete process.env.DCS_CONFIG;
      else process.env.DCS_CONFIG = saved.inline;
      if (dataDir) removeDir(dataDir);
      dataDir = '';
    },
  };
}
