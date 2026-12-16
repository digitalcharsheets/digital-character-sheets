import type { DisplayViewMode } from '@/lib/parties/shared';

/**
 * ─── LANDMARK: DISPLAY VIEW OVERRIDE ─────────────────────────────────────
 * ГМ из экрана ведения может «пушить» вид ТВ (плоский / скос / диорама) на
 * текущую сессию. Это не данные стола: состояние живёт в памяти процесса,
 * не пишется в `party.json`/сцену/портable и сбрасывается рестартом, явным
 * «как на ТВ» или TTL (12 часов без обновления). Хранилище лежит на
 * `globalThis`, чтобы разные серверные чанки Next (route/page) видели один и
 * тот же Map, а не свои копии модуля.
 *
 * ТВ опрашивает payload; поле `view` входит в ETag, поэтому смена
 * переопределения приходит следующим опросом. Локальный выбор на самом ТВ
 * действует, когда переопределения нет; при активном переопределении оно
 * побеждает (D21/D61).
 */
const TTL_MS = 12 * 60 * 60 * 1000;
const MAX_ENTRIES = 500;

interface ViewOverrideEntry {
  view: DisplayViewMode;
  updatedAt: number;
}

interface OverrideGlobal {
  __dcsDisplayViewOverrides?: Map<string, ViewOverrideEntry>;
}

function store(): Map<string, ViewOverrideEntry> {
  const holder = globalThis as typeof globalThis & OverrideGlobal;
  holder.__dcsDisplayViewOverrides ??= new Map();
  return holder.__dcsDisplayViewOverrides;
}

export function isDisplayViewMode(value: unknown): value is DisplayViewMode {
  return value === 'flat' || value === 'skew' || value === 'diorama';
}

function prune(nowMs: number): void {
  const current = store();
  for (const [partyId, entry] of current) {
    if (nowMs - entry.updatedAt > TTL_MS) current.delete(partyId);
  }
  if (current.size <= MAX_ENTRIES) return;
  const oldest = [...current.entries()]
    .sort((left, right) => left[1].updatedAt - right[1].updatedAt)
    .slice(0, current.size - MAX_ENTRIES);
  for (const [partyId] of oldest) current.delete(partyId);
}

/** Текущее переопределение вида ТВ или `null`, если ТВ решает само. */
export function getDisplayViewOverride(
  partyId: string,
  nowMs: number = Date.now(),
): DisplayViewMode | null {
  const current = store();
  const entry = current.get(partyId);
  if (!entry) return null;
  if (nowMs - entry.updatedAt > TTL_MS) {
    current.delete(partyId);
    return null;
  }
  return entry.view;
}

/**
 * Установить (`flat`/`skew`/`diorama`) или снять (`null`) переопределение.
 * Возвращает новое значение; `null` означает «ТВ снова решает само».
 */
export function setDisplayViewOverride(
  partyId: string,
  view: DisplayViewMode | null,
  nowMs: number = Date.now(),
): DisplayViewMode | null {
  const current = store();
  if (view === null) {
    current.delete(partyId);
    return null;
  }
  current.delete(partyId);
  current.set(partyId, { view, updatedAt: nowMs });
  prune(nowMs);
  return view;
}
