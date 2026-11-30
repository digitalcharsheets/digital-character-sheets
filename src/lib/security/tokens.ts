import crypto from 'crypto';

import { getRecoveryTokensFile } from '../data-dir';
import { withDataLock } from '../data-lock';
import { isUid } from '../ids';
import {
  pruneTokenMap,
  readTokenFile,
  writeTokenFile,
  type TokenFile,
} from './token-file';

/**
 * ─── LANDMARK: RECOVERY TOKENS ──────────────────────────────────────────────
 * Одноразовый токен — единственное, что получает клиент после проверки
 * recovery-фразы. Пароль и фразу меняет только `recover/update`, и только по
 * непогашенному токену: логин в теле запроса ничего не доказывает.
 *
 * На диске (`<data-dir>/tokens.json`) лежит **хэш** токена, а не он сам: копия
 * файла не даёт войти. Запись исчезает при первой успешной попытке обмена
 * (одноразовость) и выбрасывается по истечении TTL.
 *
 * Формат файла: `{ version: 1, tokens: { <sha256 hex>: { uid, createdAt,
 * expiresAt } } }`. Все операции идут под `withDataLock`: два параллельных
 * обмена одного токена иначе могли бы оба увидеть запись живой.
 */

export const RECOVERY_TOKEN_TTL_MS = 15 * 60 * 1000;

const TOKEN_BYTES = 32;
/** Больше живых токенов одновременно не держим: старые вытесняются. */
const MAX_ACTIVE_TOKENS = 500;

interface TokenRecord {
  uid: string;
  createdAt: string;
  expiresAt: string;
}

type TokensFile = TokenFile<TokenRecord>;

export type ConsumeRecoveryTokenResult =
  | { success: true; uid: string }
  | { success: false; reason: 'invalid' | 'expired' };

export interface IssueRecoveryTokenOptions {
  ttlMs?: number;
  /** Часы (тесты подставляют управляемое время). */
  nowMs?: number;
}

export interface ConsumeRecoveryTokenOptions {
  nowMs?: number;
}

/** Хэш токена — ключ записи в `tokens.json`. */
export function hashRecoveryToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function parseTokenRecord(value: unknown): TokenRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.uid !== 'string' || !isUid(record.uid)) return null;
  if (typeof record.createdAt !== 'string') return null;
  if (typeof record.expiresAt !== 'string') return null;
  if (!Number.isFinite(Date.parse(record.expiresAt))) return null;
  return {
    uid: record.uid,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
  };
}

function readTokensFile(): Promise<TokensFile> {
  return readTokenFile(getRecoveryTokensFile(), parseTokenRecord);
}

function writeTokensFile(file: TokensFile): Promise<void> {
  return writeTokenFile(getRecoveryTokensFile(), file);
}

/** Убрать просроченные записи; при переполнении — самые старые. */
function pruneTokens(
  tokens: Record<string, TokenRecord>,
  nowMs: number,
): Record<string, TokenRecord> {
  return pruneTokenMap(
    tokens,
    nowMs,
    (record) => record.expiresAt,
    (record) => record.createdAt,
    MAX_ACTIVE_TOKENS,
  );
}

/**
 * Выдать одноразовый токен для uid. Возвращает сам токен (его видит только
 * вызывающий) и срок жизни; на диск уходит только хэш.
 */
export async function issueRecoveryToken(
  uid: string,
  options: IssueRecoveryTokenOptions = {},
): Promise<{ token: string; expiresAt: string }> {
  if (!isUid(uid)) {
    throw new Error('Recovery token requires a valid uid.');
  }

  const nowMs = options.nowMs ?? Date.now();
  const ttlMs = options.ttlMs ?? RECOVERY_TOKEN_TTL_MS;
  const expiresAt = new Date(nowMs + ttlMs).toISOString();
  const token = crypto.randomBytes(TOKEN_BYTES).toString('base64url');
  const hash = hashRecoveryToken(token);

  await withDataLock(async () => {
    const file = await readTokensFile();
    const tokens = pruneTokens(file.tokens, nowMs);
    tokens[hash] = {
      uid,
      createdAt: new Date(nowMs).toISOString(),
      expiresAt,
    };
    await writeTokensFile({ version: 1, tokens });
  });

  return { token, expiresAt };
}

/**
 * Обменять токен на uid. Успешный обмен гасит запись: повторный вызов с тем же
 * токеном вернёт `invalid`. Просроченный токен удаляется и помечается
 * `expired` (для журнала; наружу роут отвечает одинаково — см. SEC-9).
 */
export async function consumeRecoveryToken(
  token: string,
  options: ConsumeRecoveryTokenOptions = {},
): Promise<ConsumeRecoveryTokenResult> {
  if (typeof token !== 'string' || token.trim() === '') {
    return { success: false, reason: 'invalid' };
  }

  const nowMs = options.nowMs ?? Date.now();
  const hash = hashRecoveryToken(token.trim());

  return withDataLock(async () => {
    const file = await readTokensFile();
    // Запись ищем до чистки: иначе просроченный токен выглядел бы как
    // неизвестный, и в журнале не отличить истечение от подделки.
    const record = file.tokens[hash];
    const tokens = pruneTokens(file.tokens, nowMs);

    if (!record) {
      await writeTokensFile({ version: 1, tokens });
      return { success: false, reason: 'invalid' };
    }

    delete tokens[hash];
    await writeTokensFile({ version: 1, tokens });

    if (Date.parse(record.expiresAt) <= nowMs) {
      return { success: false, reason: 'expired' };
    }
    return { success: true, uid: record.uid };
  });
}

/**
 * Погасить все токены пользователя. Нужно при смене пароля/фразы и удалении
 * аккаунта: выданный ранее токен не должен пережить смену секретов.
 */
export async function revokeRecoveryTokensForUser(
  uid: string,
  options: { locked?: boolean } = {},
): Promise<number> {
  const run = async (): Promise<number> => {
    const file = await readTokensFile();
    const tokens = { ...file.tokens };
    let removed = 0;
    for (const [hash, record] of Object.entries(tokens)) {
      if (record.uid !== uid) continue;
      delete tokens[hash];
      removed += 1;
    }
    await writeTokensFile({ version: 1, tokens });
    return removed;
  };
  return options.locked ? run() : withDataLock(run);
}
