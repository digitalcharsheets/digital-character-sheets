import fs from 'node:fs/promises';
import path from 'node:path';

import { writeJsonAtomic } from '@/lib/storage';

/**
 * ─── LANDMARK: TOKEN FILE ───────────────────────────────────────────────────
 * Общий каркас файлов одноразовых токенов (`tokens.json`,
 * `email-tokens.json`): формат `{ version: 1, tokens: { <sha256>: record } }`,
 * битый файл читается как пустой, запись атомарная, просроченные записи
 * вычищаются с потолком на число живых.
 *
 * Конкретные модули (`security/tokens.ts`, `mail/tokens.ts`) задают только
 * валидатор записи и правила TTL: так чтение/запись/чистка не расходятся.
 * Ключ — всегда SHA-256 токена; сам токен на диск не попадает.
 */

export interface TokenFile<T> {
  version: 1;
  tokens: Record<string, T>;
}

export function emptyTokenFile<T>(): TokenFile<T> {
  return { version: 1, tokens: {} };
}

/**
 * Прочитать файл. Отсутствующий/битый JSON — пустой набор: «нет токена» —
 * безопасный ответ, падать из-за обрезанного файла нельзя.
 */
export async function readTokenFile<T>(
  file: string,
  parseRecord: (value: unknown) => T | null,
): Promise<TokenFile<T>> {
  let raw: string;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch {
    return emptyTokenFile<T>();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptyTokenFile<T>();
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return emptyTokenFile<T>();
  }

  const rawTokens = (parsed as { tokens?: unknown }).tokens;
  if (!rawTokens || typeof rawTokens !== 'object' || Array.isArray(rawTokens)) {
    return emptyTokenFile<T>();
  }

  const tokens: Record<string, T> = {};
  for (const [hash, value] of Object.entries(
    rawTokens as Record<string, unknown>,
  )) {
    if (!/^[0-9a-f]{64}$/.test(hash)) continue;
    const record = parseRecord(value);
    if (record) tokens[hash] = record;
  }
  return { version: 1, tokens };
}

export async function writeTokenFile<T>(
  file: string,
  data: TokenFile<T>,
): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeJsonAtomic(file, data);
}

/**
 * Убрать просроченные записи; при переполнении — самые старые. Сортировка по
 * `createdAt` стабильна для записей, созданных в одну миллисекунду.
 */
export function pruneTokenMap<T>(
  tokens: Record<string, T>,
  nowMs: number,
  getExpiresAt: (record: T) => string,
  getCreatedAt: (record: T) => string,
  maxActive: number,
): Record<string, T> {
  const alive: [string, T][] = [];
  for (const [hash, record] of Object.entries(tokens)) {
    if (Date.parse(getExpiresAt(record)) > nowMs) alive.push([hash, record]);
  }
  alive.sort(
    (a, b) => Date.parse(getCreatedAt(a[1])) - Date.parse(getCreatedAt(b[1])),
  );
  if (alive.length > maxActive) alive.splice(0, alive.length - maxActive);
  return Object.fromEntries(alive);
}
