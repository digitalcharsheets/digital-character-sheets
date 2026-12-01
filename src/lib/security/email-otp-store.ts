import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

import { getEmailOtpFile } from '../data-dir';
import { withDataLock } from '../data-lock';
import { writeJsonAtomic } from '../fs-atomic';
import { getSessionSecret } from '../session';

/**
 * ─── LANDMARK: EMAIL OTP STORE ──────────────────────────────────────────────
 * Коды второй ступени входа на почту: `security/email-otp.json`.
 *
 * На диске только HMAC-SHA256 от `email-otp:<uid>:<binding>:<code>` с ключом
 * подписи инстанса, срок и счётчик попыток — сам код живёт в письме и в памяти
 * на время одного вызова. Домен в сообщении отделяет этот хэш от подписи
 * сессии: утечка одного файла не даёт подделать другой.
 *
 * `binding` — состояние аккаунта на момент выдачи (адрес и хэш пароля).
 * В проверке участвует текущее состояние, поэтому смена пароля или почты
 * гасит выданные коды без отдельного «отзыва»: старый код просто не сходится.
 * Это не даёт забыть отзыв в одном из путей смены пароля (профиль, админка,
 * восстановление, сброс по ссылке).
 *
 * Правила:
 *   • один активный код на пользователя — новый перезаписывает старый;
 *   • TTL 10 минут: письмо успевает дойти, а перехваченный код стареет;
 *   • 5 неверных попыток удаляют код целиком: подбирать больше нечего,
 *     придётся запрашивать новый (и упираться в лимиты отправки);
 *   • успешная проверка гасит запись — повтор с тем же кодом не пройдёт;
 *   • просроченные записи вычищаются при чтении и записи, отдельного cron нет.
 *
 * Код не логируется и не возвращается наружу из API: наружу уходит только
 * маскированный адрес и срок.
 */

export const EMAIL_OTP_CODE_LENGTH = 6;
/** Предел попыток на код: после него запись удаляется. */
const EMAIL_OTP_MAX_ATTEMPTS = 5;
export const EMAIL_OTP_TTL_MS = 10 * 60_000;
const FILE_VERSION = 1;
const CODE_DOMAIN = 'email-otp';
const MAX_CODES = 10_000;

export interface EmailOtpRecord {
  /** HMAC-хэш кода, base64url; сам код не хранится. */
  hash: string;
  createdAt: string;
  expiresAt: string;
  /** Сколько раз код вводили неверно. */
  attempts: number;
}

interface EmailOtpFile {
  version: number;
  codes: Record<string, EmailOtpRecord>;
}

/** Состояние аккаунта, к которому привязан код: адрес и хэш пароля. */
export type EmailOtpBinding = string;

export interface IssuedEmailOtp {
  code: string;
  /** Уникальный id выдачи: нужен идемпотентности письма при повторной отправке. */
  otpId: string;
  expiresAt: string;
}

export type EmailOtpVerifyResult =
  'ok' | 'missing' | 'expired' | 'invalid' | 'too_many_attempts';

function emptyFile(): EmailOtpFile {
  return { version: FILE_VERSION, codes: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

async function readFile(): Promise<EmailOtpFile> {
  let raw: string;
  try {
    raw = await fs.readFile(getEmailOtpFile(), 'utf8');
  } catch {
    return emptyFile();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptyFile();
  }
  if (!isRecord(parsed)) return emptyFile();
  const rawCodes = parsed.codes;
  if (!isRecord(rawCodes)) return emptyFile();

  const codes: Record<string, EmailOtpRecord> = {};
  for (const [uid, value] of Object.entries(rawCodes)) {
    if (!uid || !isRecord(value)) continue;
    const { hash, createdAt, expiresAt, attempts } = value;
    if (typeof hash !== 'string' || !hash) continue;
    if (
      typeof createdAt !== 'string' ||
      !Number.isFinite(Date.parse(createdAt))
    )
      continue;
    if (
      typeof expiresAt !== 'string' ||
      !Number.isFinite(Date.parse(expiresAt))
    ) {
      continue;
    }
    if (typeof attempts !== 'number' || !Number.isFinite(attempts)) continue;
    codes[uid] = { hash, createdAt, expiresAt, attempts };
  }
  return { version: FILE_VERSION, codes };
}

async function writeFile(file: EmailOtpFile): Promise<void> {
  await fs.mkdir(path.dirname(getEmailOtpFile()), { recursive: true });
  await writeJsonAtomic(getEmailOtpFile(), file);
}

function prune(
  codes: Record<string, EmailOtpRecord>,
  nowMs: number,
): Record<string, EmailOtpRecord> {
  const alive = Object.entries(codes).filter(
    ([, record]) => Date.parse(record.expiresAt) > nowMs,
  );
  if (alive.length > MAX_CODES) {
    alive.sort(
      (a, b) => Date.parse(a[1].createdAt) - Date.parse(b[1].createdAt),
    );
    alive.splice(0, alive.length - MAX_CODES);
  }
  return Object.fromEntries(alive);
}

function hashCode(
  secret: string,
  uid: string,
  binding: EmailOtpBinding,
  code: string,
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${CODE_DOMAIN}:${uid}:${binding}:${code}`)
    .digest('base64url');
}

/** Шесть цифр из криптостойкого источника; ведущие нули сохраняются. */
function generateCode(): string {
  return String(crypto.randomInt(0, 10 ** EMAIL_OTP_CODE_LENGTH)).padStart(
    EMAIL_OTP_CODE_LENGTH,
    '0',
  );
}

/**
 * Выдать новый код, погасив предыдущий. Возвращает открытый код — он уходит
 * только в письмо и не сохраняется.
 */
export async function issueEmailOtpCode(
  uid: string,
  binding: EmailOtpBinding,
  nowMs: number = Date.now(),
): Promise<IssuedEmailOtp> {
  const code = generateCode();
  const otpId = crypto.randomBytes(9).toString('base64url');
  const expiresAt = new Date(nowMs + EMAIL_OTP_TTL_MS).toISOString();
  const secret = await getSessionSecret();
  const record: EmailOtpRecord = {
    hash: hashCode(secret, uid, binding, code),
    createdAt: new Date(nowMs).toISOString(),
    expiresAt,
    attempts: 0,
  };

  await withDataLock(async () => {
    const file = await readFile();
    const codes = prune(file.codes, nowMs);
    codes[uid] = record;
    await writeFile({ version: FILE_VERSION, codes });
  });

  return { code, otpId, expiresAt };
}

/**
 * Проверить код. Результат `ok` гасит запись: код одноразовый.
 * `invalid` увеличивает счётчик попыток, пятая неудача удаляет код.
 */
export async function verifyEmailOtpCode(
  uid: string,
  code: string,
  binding: EmailOtpBinding,
  nowMs: number = Date.now(),
): Promise<EmailOtpVerifyResult> {
  const candidate = (code ?? '').trim();
  if (!/^\d{6}$/.test(candidate)) {
    // Формат проверяем до файла: мусор в поле не должен тратить попытки и
    // не должен давать разные ответы для «нет кода» и «код есть».
    return 'invalid';
  }

  return withDataLock(async () => {
    const file = await readFile();
    const record = file.codes[uid];
    if (!record) {
      await writeFile({
        version: FILE_VERSION,
        codes: prune(file.codes, nowMs),
      });
      return 'missing';
    }
    if (Date.parse(record.expiresAt) <= nowMs) {
      delete file.codes[uid];
      await writeFile({
        version: FILE_VERSION,
        codes: prune(file.codes, nowMs),
      });
      return 'expired';
    }

    const secret = await getSessionSecret();
    const expected = Buffer.from(hashCode(secret, uid, binding, candidate));
    const stored = Buffer.from(record.hash);
    const matches =
      expected.length === stored.length &&
      crypto.timingSafeEqual(expected, stored);

    if (matches) {
      delete file.codes[uid];
      await writeFile({
        version: FILE_VERSION,
        codes: prune(file.codes, nowMs),
      });
      return 'ok';
    }

    const attempts = record.attempts + 1;
    if (attempts >= EMAIL_OTP_MAX_ATTEMPTS) {
      delete file.codes[uid];
      await writeFile({
        version: FILE_VERSION,
        codes: prune(file.codes, nowMs),
      });
      return 'too_many_attempts';
    }
    file.codes[uid] = { ...record, attempts };
    await writeFile({ version: FILE_VERSION, codes: prune(file.codes, nowMs) });
    return 'invalid';
  });
}

/**
 * Погасить активный код пользователя: выключение способа, смена пароля или
 * почты, блокировка, восстановление доступа. `false` — гасить было нечего.
 */
export async function revokeEmailOtpCode(uid: string): Promise<boolean> {
  if (!uid) return false;
  return withDataLock(async () => {
    const file = await readFile();
    if (!file.codes[uid]) {
      // Просроченный мусор всё равно вычищаем: файл не должен копиться.
      const codes = prune(file.codes, Date.now());
      if (Object.keys(codes).length !== Object.keys(file.codes).length) {
        await writeFile({ version: FILE_VERSION, codes });
      }
      return false;
    }
    delete file.codes[uid];
    await writeFile({
      version: FILE_VERSION,
      codes: prune(file.codes, Date.now()),
    });
    return true;
  });
}
