import crypto from 'node:crypto';

import { getEmailTokensFile } from '../data-dir';
import { withDataLock } from '../data-lock';
import { isUid } from '../ids';
import {
  pruneTokenMap,
  readTokenFile,
  writeTokenFile,
  type TokenFile,
} from '../security/token-file';
import { hashEmail, normalizeEmail } from './address';

/**
 * ─── LANDMARK: EMAIL TOKENS ─────────────────────────────────────────────────
 * Одноразовые токены подтверждения адреса и сброса пароля. Клиент получает
 * 32 случайных байта, на диске (`<data-dir>/email-tokens.json`) лежит только
 * SHA-256 и `emailHash` — копия файла не даёт ни подтвердить адрес, ни сбросить
 * пароль и не раскрывает сам адрес.
 *
 * Формат: `{ version: 1, tokens: { <sha256 hex>: { uid, kind, emailHash,
 * createdAt, expiresAt, attempts } } }`.
 *
 * Инварианты:
 *   • один активный токен на `uid + kind`: новая выдача гасит старый;
 *   • успешный обмен удаляет запись (одноразовость);
 *   • TTL: verify 24 часа, reset 30 минут;
 *   • `attempts` считает попытки использовать токен не тем действием; после
 *     пяти запись удаляется.
 * Все операции идут под `withDataLock`.
 */

export type EmailTokenKind = 'verify' | 'reset';

export const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
export const EMAIL_RESET_TTL_MS = 30 * 60 * 1000;
export const EMAIL_TOKEN_MAX_ATTEMPTS = 5;

const TOKEN_BYTES = 32;
/** Больше живых токенов одновременно не держим: старые вытесняются. */
const MAX_ACTIVE_TOKENS = 2000;

interface EmailTokenRecord {
  uid: string;
  kind: EmailTokenKind;
  emailHash: string;
  createdAt: string;
  expiresAt: string;
  attempts: number;
}

type EmailTokensFile = TokenFile<EmailTokenRecord>;

/** SHA-256 токена — ключ записи в `email-tokens.json`. */
export function hashEmailToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export type ConsumeEmailTokenResult =
  | { success: true; uid: string; emailHash: string }
  | { success: false; reason: 'invalid' | 'expired' | 'wrong_kind' };

function isKind(value: unknown): value is EmailTokenKind {
  return value === 'verify' || value === 'reset';
}

function parseTokenRecord(value: unknown): EmailTokenRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.uid !== 'string' || !isUid(record.uid)) return null;
  if (!isKind(record.kind)) return null;
  if (typeof record.emailHash !== 'string') return null;
  if (!/^[0-9a-f]{64}$/.test(record.emailHash)) return null;
  if (typeof record.createdAt !== 'string') return null;
  if (typeof record.expiresAt !== 'string') return null;
  if (!Number.isFinite(Date.parse(record.expiresAt))) return null;
  return {
    uid: record.uid,
    kind: record.kind,
    emailHash: record.emailHash,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    attempts:
      typeof record.attempts === 'number' && record.attempts >= 0
        ? Math.floor(record.attempts)
        : 0,
  };
}

function readTokensFile(): Promise<EmailTokensFile> {
  return readTokenFile(getEmailTokensFile(), parseTokenRecord);
}

function writeTokensFile(file: EmailTokensFile): Promise<void> {
  return writeTokenFile(getEmailTokensFile(), file);
}

/** Убрать просроченные записи; при переполнении — самые старые. */
function pruneTokens(
  tokens: Record<string, EmailTokenRecord>,
  nowMs: number,
): Record<string, EmailTokenRecord> {
  return pruneTokenMap(
    tokens,
    nowMs,
    (record) => record.expiresAt,
    (record) => record.createdAt,
    MAX_ACTIVE_TOKENS,
  );
}

export interface IssueEmailTokenInput {
  uid: string;
  kind: EmailTokenKind;
  /** Нормализуется; в токен попадает только хэш адреса. */
  email: string;
  ttlMs?: number;
  nowMs?: number;
}

/**
 * Выдать одноразовый токен. Возвращает сам токен (его видит только
 * вызывающий); на диск уходит SHA-256.
 */
export async function issueEmailToken(
  input: IssueEmailTokenInput,
): Promise<{ token: string; expiresAt: string }> {
  if (!isUid(input.uid)) {
    throw new Error('Email token requires a valid uid.');
  }
  if (!isKind(input.kind)) {
    throw new Error('Email token requires a valid kind.');
  }
  const email = normalizeEmail(input.email);
  if (!email) {
    throw new Error('Email token requires a valid email.');
  }

  const nowMs = input.nowMs ?? Date.now();
  const ttlMs =
    input.ttlMs ??
    (input.kind === 'verify' ? EMAIL_VERIFY_TTL_MS : EMAIL_RESET_TTL_MS);
  const expiresAt = new Date(nowMs + ttlMs).toISOString();
  const token = crypto.randomBytes(TOKEN_BYTES).toString('base64url');
  const hash = hashEmailToken(token);

  await withDataLock(async () => {
    const file = await readTokensFile();
    const tokens = pruneTokens(file.tokens, nowMs);
    // Один активный токен на uid+kind: повторная отправка гасит старый.
    for (const [existing, record] of Object.entries(tokens)) {
      if (record.uid === input.uid && record.kind === input.kind) {
        delete tokens[existing];
      }
    }
    tokens[hash] = {
      uid: input.uid,
      kind: input.kind,
      emailHash: hashEmail(email),
      createdAt: new Date(nowMs).toISOString(),
      expiresAt,
      attempts: 0,
    };
    await writeTokensFile({ version: 1, tokens });
  });

  return { token, expiresAt };
}

export interface ConsumeEmailTokenOptions {
  nowMs?: number;
}

function invalidateToken(
  tokens: Record<string, EmailTokenRecord>,
  hash: string,
): void {
  delete tokens[hash];
}

/**
 * Обменять токен на `{ uid, emailHash }`. Успешный обмен гасит запись;
 * просроченный удаляется; токен другого действия удаляется после пяти
 * неверных попыток.
 */
export async function consumeEmailToken(
  token: string,
  kind: EmailTokenKind,
  options: ConsumeEmailTokenOptions = {},
): Promise<ConsumeEmailTokenResult> {
  if (typeof token !== 'string' || token.trim() === '') {
    return { success: false, reason: 'invalid' };
  }
  if (!isKind(kind)) {
    return { success: false, reason: 'invalid' };
  }

  const nowMs = options.nowMs ?? Date.now();
  const hash = hashEmailToken(token.trim());

  return withDataLock(async () => {
    const file = await readTokensFile();
    const record = file.tokens[hash];
    const tokens = pruneTokens(file.tokens, nowMs);

    if (!record) {
      await writeTokensFile({ version: 1, tokens });
      return { success: false, reason: 'invalid' };
    }

    if (record.kind !== kind) {
      const attempts = record.attempts + 1;
      if (attempts >= EMAIL_TOKEN_MAX_ATTEMPTS) {
        invalidateToken(tokens, hash);
      } else {
        tokens[hash] = { ...record, attempts };
      }
      await writeTokensFile({ version: 1, tokens });
      return { success: false, reason: 'wrong_kind' };
    }

    invalidateToken(tokens, hash);
    await writeTokensFile({ version: 1, tokens });

    if (Date.parse(record.expiresAt) <= nowMs) {
      return { success: false, reason: 'expired' };
    }
    return { success: true, uid: record.uid, emailHash: record.emailHash };
  });
}

/**
 * Погасить все токены пользователя (или только одного вида). Нужно при смене
 * пароля, удалении почты и удалении аккаунта.
 */
export async function revokeEmailTokensForUser(
  uid: string,
  kind?: EmailTokenKind,
  options: { locked?: boolean } = {},
): Promise<number> {
  const run = async (): Promise<number> => {
    const file = await readTokensFile();
    const tokens = { ...file.tokens };
    let removed = 0;
    for (const [hash, record] of Object.entries(tokens)) {
      if (record.uid !== uid) continue;
      if (kind && record.kind !== kind) continue;
      delete tokens[hash];
      removed += 1;
    }
    await writeTokensFile({ version: 1, tokens });
    return removed;
  };
  return options.locked ? run() : withDataLock(run);
}

/** Удалить просроченные токены; вызывается на старте и раз в сутки. */
export async function pruneEmailTokens(
  options: { nowMs?: number; locked?: boolean } = {},
): Promise<number> {
  const nowMs = options.nowMs ?? Date.now();
  const run = async (): Promise<number> => {
    const file = await readTokensFile();
    const before = Object.keys(file.tokens).length;
    const tokens = pruneTokens(file.tokens, nowMs);
    const removed = before - Object.keys(tokens).length;
    if (removed > 0) {
      await writeTokensFile({ version: 1, tokens });
    }
    return removed;
  };
  return options.locked ? run() : withDataLock(run);
}

/**
 * Жив ли токен с таким хэшем: worker выбрасывает письмо, если токен уже
 * погашен или истёк. Адрес и сам токен не нужны — только хэш.
 */
export async function isEmailTokenHashActive(
  hash: string,
  nowMs = Date.now(),
): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(hash)) return false;
  const file = await readTokensFile();
  const record = file.tokens[hash];
  return !!record && Date.parse(record.expiresAt) > nowMs;
}
