import { readCharacterRevision } from '@/lib/character-revision';

import type { Character } from './types';

/**
 * ─── LANDMARK: UNSAVED STORE ───────────────────────────────────────────────
 * Неудачная правка не должна исчезать вместе с закрытым приложением. На
 * устройстве хранится **патч** (то, что ушло бы в PUT), а не копия листа:
 * ключ `dcs:unsaved:v1:<uid>`, TTL 24 часа, ограничение по числу записей и
 * байтам. Запись появляется только после окончательной ошибки сохранения или
 * на `pagehide` при непустой очереди — не на каждое нажатие клавиши.
 *
 * `baseRev` — версия листа, на которой сделана правка. При следующей загрузке
 * она решает: дослать молча (версия совпала), показать выбор (сервер ушёл
 * вперёд) или удалить запись (правка уже на сервере).
 */

const STORAGE_PREFIX = 'dcs:unsaved:v1:';
export const UNSAVED_TTL_MS = 24 * 60 * 60 * 1000;
export const UNSAVED_MAX_ENTRIES = 20;
export const UNSAVED_MAX_BYTES = 200_000;

export interface UnsavedEntry {
  id: string;
  page: string;
  seq: number;
  data: Record<string, unknown>;
  baseRev: number;
  savedAt: number;
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    // Приватный режим/запрет хранилища: свежесть работает, досылка — нет.
    return null;
  }
}

function unsavedStorageKey(uid: string): string {
  return `${STORAGE_PREFIX}${uid}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Разобрать одну запись; всё постороннее/старое отбрасывается. */
function parseUnsavedEntry(
  raw: unknown,
  now = Date.now(),
): UnsavedEntry | null {
  if (!isRecord(raw)) return null;
  const { id, page, seq, data, baseRev, savedAt } = raw;
  if (typeof id !== 'string' || !SAFE_ID.test(id)) return null;
  if (typeof page !== 'string' || page === '') return null;
  if (typeof seq !== 'number' || !Number.isFinite(seq)) return null;
  if (!isRecord(data) || Object.keys(data).length === 0) return null;
  if (typeof baseRev !== 'number' || !Number.isFinite(baseRev)) return null;
  if (typeof savedAt !== 'number' || !Number.isFinite(savedAt)) return null;
  if (now - savedAt > UNSAVED_TTL_MS || savedAt > now + 60_000) return null;
  return {
    id,
    page,
    seq: Math.max(0, Math.trunc(seq)),
    data,
    baseRev: Math.max(0, Math.trunc(baseRev)),
    savedAt,
  };
}

/** Прочитать записи пользователя: TTL, валидация, порядок «свежие сверху». */
export function readUnsaved(uid: string, now = Date.now()): UnsavedEntry[] {
  const store = storage();
  if (!store) return [];
  let parsed: unknown;
  try {
    const raw = store.getItem(unsavedStorageKey(uid));
    if (!raw) return [];
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((item) => parseUnsavedEntry(item, now))
    .filter((item): item is UnsavedEntry => !!item)
    .sort((a, b) => b.savedAt - a.savedAt);
}

function writeUnsaved(uid: string, entries: UnsavedEntry[]): void {
  const store = storage();
  if (!store) return;
  // Сначала ограничение по числу, затем по байтам: вытесняем самые старые.
  let kept = [...entries].sort((a, b) => b.savedAt - a.savedAt);
  kept = kept.slice(0, UNSAVED_MAX_ENTRIES);
  const key = unsavedStorageKey(uid);
  try {
    while (kept.length > 1 && JSON.stringify(kept).length > UNSAVED_MAX_BYTES) {
      kept = kept.slice(0, -1);
    }
    // Один патч больше лимита хранить бессмысленно: он не влезет в квоту.
    if (
      kept.length === 1 &&
      JSON.stringify(kept[0]).length > UNSAVED_MAX_BYTES
    ) {
      kept = [];
    }
    if (kept.length === 0) store.removeItem(key);
    else store.setItem(key, JSON.stringify(kept));
  } catch {
    // Квота браузера: молча отказываемся, сохранение на сервере важнее.
  }
}

/**
 * Добавить/заменить патч листа. Один лист — одна запись: более новый патч
 * (по `seq`) перекрывает старый, иначе два набора правок спорили бы между
 * собой при восстановлении.
 */
export function appendUnsaved(
  uid: string,
  entry: UnsavedEntry,
  now = Date.now(),
): UnsavedEntry[] {
  const all = readUnsaved(uid, now);
  const existing = all.find((item) => item.id === entry.id);
  if (existing && existing.seq > entry.seq) return all;
  const current = all.filter((item) => item.id !== entry.id);
  const next = [entry, ...current];
  writeUnsaved(uid, next);
  return next;
}

export function removeUnsaved(uid: string, id: string, now = Date.now()): void {
  const next = readUnsaved(uid, now).filter((item) => item.id !== id);
  writeUnsaved(uid, next);
}

export function clearUnsaved(uid: string): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(unsavedStorageKey(uid));
  } catch {
    /* недоступное хранилище — чистить нечего */
  }
}

/** Все значения патча уже совпадают с листом на сервере. */
function patchMatchesCharacter(
  character: Character,
  data: Record<string, unknown>,
): boolean {
  const source = character as unknown as Record<string, unknown>;
  return Object.entries(data).every(([key, value]) => {
    return JSON.stringify(source[key]) === JSON.stringify(value);
  });
}

/**
 * Что делать с восстановленной записью:
 *  - `applied` — правка уже на сервере (или листа нет) → запись удаляем;
 *  - `resend` — `baseRev` совпал, досылаем обычной очередью;
 *  - `conflict` — сервер ушёл вперёд, нужен выбор «Применить/Отбросить».
 */
export function classifyRestoredEntry(
  entry: UnsavedEntry,
  character: Character | undefined,
): 'applied' | 'resend' | 'conflict' {
  if (!character) return 'applied';
  if (patchMatchesCharacter(character, entry.data)) return 'applied';
  return readCharacterRevision(character) === entry.baseRev
    ? 'resend'
    : 'conflict';
}
