import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import nodemailer from 'nodemailer';

import { getMailPreviewDir, writeTextAtomic } from '@/lib/storage';

import { normalizeEmail } from './address';
import type { MailRuntimeConfig } from './config';

/**
 * ─── LANDMARK: MAIL TRANSPORT ───────────────────────────────────────────────
 * Один интерфейс `send()` на три реализации:
 *   • `smtp` — nodemailer, submission 587, STARTTLS обязателен, TLS >= 1.2,
 *     проверка сертификата (можно задать приватный CA), без file/url-доступа;
 *   • `file` — только non-production: рендерит `.eml` в data-dir и не
 *     открывает сеть (удобно смотреть письма глазами);
 *   • fake — в тестах, живёт в `tests/support`, а не в прод-коде.
 *
 * Транспорт не строит ссылки и не знает шаблонов: на вход приходит готовое
 * письмо, на выход — `messageId` или ошибка. Очередь и worker решают, что
 * делать с ошибкой.
 */

export interface OutgoingMail {
  to: string;
  from?: string;
  subject: string;
  text: string;
  html: string;
}

export interface MailTransport {
  send(mail: OutgoingMail): Promise<{ messageId: string }>;
}

function assertNoHeaderInjection(value: string, field: string): void {
  if (/[\r\n]/.test(value)) {
    throw new Error(`Mail ${field} must not contain CR/LF.`);
  }
}

function recipientAddress(to: string): string {
  const normalized = normalizeEmail(to);
  if (!normalized) throw new Error('Mail recipient is not a valid address.');
  return normalized;
}

function senderAddress(from: string): string {
  assertNoHeaderInjection(from, 'from');
  const trimmed = from.trim();
  if (!trimmed) throw new Error('Mail sender is empty.');
  return trimmed;
}

/**
 * SMTP-транспорт. Создаётся один раз на worker: соединения открываются на
 * каждое письмо (pool выключен), поэтому падение сервера не копит сокеты.
 */
function createSmtpTransport(config: MailRuntimeConfig): MailTransport {
  const ca = config.smtp.caFile
    ? fs.readFileSync(config.smtp.caFile)
    : undefined;
  const hasAuth = config.smtp.user.trim() !== '';

  const transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    requireTLS: true,
    ...(hasAuth
      ? { auth: { user: config.smtp.user, pass: config.smtp.password } }
      : {}),
    tls: {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
      ...(ca ? { ca } : {}),
    },
    disableFileAccess: true,
    disableUrlAccess: true,
    logger: false,
    debug: false,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });

  return {
    async send(mail: OutgoingMail): Promise<{ messageId: string }> {
      const to = recipientAddress(mail.to);
      const from = senderAddress(mail.from ?? config.from);
      assertNoHeaderInjection(mail.subject, 'subject');
      const info = await transporter.sendMail({
        from,
        to,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        // Bounce-адрес — это MAIL FROM (Return-Path), а не заголовок From:
        // DSN вернётся оператору, а не пользователю.
        ...(config.bounceTo ? { envelope: { from: config.bounceTo, to } } : {}),
      });
      return { messageId: info.messageId ?? `smtp:${crypto.randomUUID()}` };
    },
  };
}

/**
 * Dev-транспорт: тот же nodemailer, но `streamTransport` — письмо
 * сериализуется в RFC822 и пишется в `<data-dir>/mail/preview/<id>.eml`.
 * SMTP не открывается; сервер не нужен.
 */
function createFileTransport(config: MailRuntimeConfig): MailTransport {
  const builder = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    newline: 'unix',
  });

  return {
    async send(mail: OutgoingMail): Promise<{ messageId: string }> {
      const to = recipientAddress(mail.to);
      const from = senderAddress(mail.from ?? config.from);
      assertNoHeaderInjection(mail.subject, 'subject');
      const info = await builder.sendMail({
        from,
        to,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      });
      const id = crypto.randomUUID();
      const dir = getMailPreviewDir();
      await fsp.mkdir(dir, { recursive: true });
      // UUID-имя уникально, .bak не нужен: preview — dev-only и живёт сутки.
      await writeTextAtomic(
        path.join(dir, `${id}.eml`),
        info.message.toString('utf8'),
      );
      return { messageId: `file:${id}` };
    },
  };
}

/** Транспорт по конфигу; вызывающий обязан проверить `available`. */
export function createMailTransport(config: MailRuntimeConfig): MailTransport {
  return config.transport === 'file'
    ? createFileTransport(config)
    : createSmtpTransport(config);
}
