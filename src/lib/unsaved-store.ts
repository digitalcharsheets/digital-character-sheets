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
 *
 * `base` — значения изменённых полей на сервере до локальной правки. Нужны
 * для честного «Применить» поверх более новой версии: поле, которое сервер
 * уже изменил после `baseRev`, не перетирается устаревшим снимком (иначе
 * правка заклинаний из прошлой сессии сбрасывала чужие уровни ячеек). Записи
 * старого формата без `base` отбрасываются: безопасно применить их нельзя.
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
  /** Значения этих же полей на сервере до правки (для трёхстороннего слияния). */
  base: Record<string, unknown>;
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
  const { id, page, seq, data, base, baseRev, savedAt } = raw;
  if (typeof id !== 'string' || !SAFE_ID.test(id)) return null;
  if (typeof page !== 'string' || page === '') return null;
  if (typeof seq !== 'number' || !Number.isFinite(seq)) return null;
  if (!isRecord(data) || Object.keys(data).length === 0) return null;
  // Формат без базового снимка (старые записи v1) не восстанавливаем: нельзя
  // отличить правку пользователя от устаревшего «попутного» поля.
  if (!isRecord(base)) return null;
  if (typeof baseRev !== 'number' || !Number.isFinite(baseRev)) return null;
  if (typeof savedAt !== 'number' || !Number.isFinite(savedAt)) return null;
  if (now - savedAt > UNSAVED_TTL_MS || savedAt > now + 60_000) return null;
  return {
    id,
    page,
    seq: Math.max(0, Math.trunc(seq)),
    data,
    base: { ...base },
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

/** Снимок значений полей листа до локальной правки — для `base` записи. */
export function pickBaseValues(
  character: Character,
  keys: readonly string[],
): Record<string, unknown> {
  const source = character as unknown as Record<string, unknown>;
  const base: Record<string, unknown> = {};
  for (const key of keys) base[key] = source[key];
  return base;
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Трёхстороннее слияние восстановленной записи с текущим листом:
 *  - поле уже совпадает с патчем → ничего не делаем (правка уже на сервере);
 *  - поле не менялось локально (патч равен `base`) → не трогаем сервер;
 *  - сервер изменил поле после `baseRev` → оставляем серверное значение и
 *    сообщаем ключ в `skipped` (иначе старое значение затрёт чужое сохранение);
 *  - иначе применяем локальную правку.
 *
 * `base` неполный (поле было `undefined`) трактуется как отсутствие поля:
 * если сервер уже что-то записал, это тоже конфликт.
 */
export function mergeRestoredPatch(
  entry: UnsavedEntry,
  character: Character,
): { data: Record<string, unknown>; skipped: string[] } {
  const source = character as unknown as Record<string, unknown>;
  const data: Record<string, unknown> = {};
  const skipped: string[] = [];
  for (const [key, value] of Object.entries(entry.data)) {
    const current = source[key];
    if (sameValue(current, value)) continue;
    const baseKnown = key in entry.base;
    const base = entry.base[key];
    if (baseKnown && sameValue(value, base)) continue;
    if (baseKnown ? !sameValue(current, base) : current !== undefined) {
      skipped.push(key);
      continue;
    }
    data[key] = value;
  }
  return { data, skipped };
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
