import { deepEqual } from './deep-equal';
import {
  HISTORY_SESSION_GAP_MS,
  type HistoryChange,
  type HistoryMarker,
  type HistoryRevision,
  type HistorySession,
  type StoredValue,
} from './history-types';

/**
 * ─── LANDMARK: HISTORY SESSION ──────────────────────────────────────────────
 * Журнал хранит каждое сохранение, но человеку нужны не PUT-ы, а игровые
 * сессии. Здесь ревизии склеиваются в сессии по паузе (30 минут), а изменения
 * внутри сессии сворачиваются: для одного поля остаются первое «было» и
 * последнее «стало». Так автосохранение на каждом изменении не превращает
 * таймлайн в сотню одинаковых строк.
 *
 * Функции чистые: ни fs, ни сети, ни знания игр.
 */

export interface GroupSessionsOptions {
  /** Пауза, после которой начинается новая сессия. */
  gapMs?: number;
}

function storedEqual(
  a: StoredValue | undefined,
  b: StoredValue | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.truncated === true || b.truncated === true) {
    return (
      a.truncated === true &&
      b.truncated === true &&
      a.preview === b.preview &&
      a.length === b.length
    );
  }
  return deepEqual(a.value, b.value);
}

function changeKey(change: HistoryChange): string {
  const sep = '\u0000';
  if (change.kind === 'bulk') return `bulk${sep}${change.path}`;
  if (change.kind === 'array-add' || change.kind === 'array-remove') {
    return `${change.kind}${sep}${change.path}`;
  }
  if (change.key !== undefined) {
    return `item${sep}${change.path}${sep}${change.key}${sep}${change.field ?? ''}`;
  }
  return `path${sep}${change.path}`;
}

function withExistence(
  base: HistoryChange,
  existedBefore: boolean,
  existsAfter: boolean,
  before: StoredValue | undefined,
  after: StoredValue | undefined,
): HistoryChange | null {
  const initial = existedBefore && before !== undefined;
  const final = existsAfter && after !== undefined;
  if (!initial && !final) return null;

  const result: HistoryChange = {
    kind: !initial ? 'added' : !final ? 'removed' : 'changed',
    path: base.path,
    ...(base.key !== undefined ? { key: base.key } : {}),
    ...(base.label !== undefined ? { label: base.label } : {}),
    ...(base.field !== undefined ? { field: base.field } : {}),
  };

  if (!initial) {
    result.after = after;
  } else if (!final) {
    result.before = before;
  } else {
    if (storedEqual(before, after)) return null;
    result.before = before;
    result.after = after;
  }
  return result;
}

function mergeScalar(
  existing: HistoryChange,
  next: HistoryChange,
): HistoryChange | null {
  const existedBefore = existing.kind !== 'added';
  const existsAfter = next.kind !== 'removed';
  const before = existing.before ?? next.before;
  const after = next.after ?? existing.after;
  return withExistence(existing, existedBefore, existsAfter, before, after);
}

/**
 * Свернуть изменения одной сессии. Порядок — по последнему появлению ключа
 * по убыванию: свежие правки сверху. Внутри одного ключа остаются первое
 * «было» и последнее «стало» — сворачивание не теряет историю значения.
 */
export function collapseSessionChanges(
  changes: readonly HistoryChange[],
): HistoryChange[] {
  const merged = new Map<string, HistoryChange>();
  const lastSeen = new Map<string, number>();

  for (let index = 0; index < changes.length; index += 1) {
    const change = changes[index];
    const key = changeKey(change);
    lastSeen.set(key, index);
    const existing = merged.get(key);

    if (!existing) {
      merged.set(key, {
        ...change,
        ...(change.values ? { values: [...change.values] } : {}),
      });
      continue;
    }

    if (change.kind === 'array-add' && existing.kind === 'array-add') {
      merged.set(key, {
        ...existing,
        values: [...(existing.values ?? []), ...(change.values ?? [])],
      });
      continue;
    }
    if (change.kind === 'array-remove' && existing.kind === 'array-remove') {
      merged.set(key, {
        ...existing,
        values: [...(existing.values ?? []), ...(change.values ?? [])],
      });
      continue;
    }

    if (change.kind === 'bulk' || existing.kind === 'bulk') {
      merged.set(key, change);
      continue;
    }

    const next = mergeScalar(existing, change);
    if (next) {
      merged.set(key, next);
    } else {
      merged.delete(key);
    }
  }

  return [...merged.keys()]
    .sort((left, right) => {
      const leftChange = merged.get(left);
      const rightChange = merged.get(right);
      // Для одного массива «добавлено» показываем раньше «удалено»: иначе
      // глазами это читается как удаление до добавления, хотя свёртка
      // сохраняет оба набора.
      if (
        leftChange?.path === rightChange?.path &&
        leftChange?.kind === 'array-add' &&
        rightChange?.kind === 'array-remove'
      ) {
        return -1;
      }
      if (
        leftChange?.path === rightChange?.path &&
        leftChange?.kind === 'array-remove' &&
        rightChange?.kind === 'array-add'
      ) {
        return 1;
      }
      return (lastSeen.get(right) ?? 0) - (lastSeen.get(left) ?? 0);
    })
    .map((key) => merged.get(key))
    .filter((change): change is HistoryChange => change !== undefined);
}

interface MutableSession {
  id: string;
  startedAt: string;
  endedAt: string;
  revisionCount: number;
  changes: HistoryChange[];
  markers: HistoryMarker[];
  lastAt: number;
}

function newSession(revision: HistoryRevision, at: number): MutableSession {
  return {
    id: revision.id,
    startedAt: revision.at,
    endedAt: revision.at,
    revisionCount: 0,
    changes: [],
    markers: [],
    lastAt: at,
  };
}

function appendRevision(
  session: MutableSession,
  revision: HistoryRevision,
): void {
  session.endedAt = revision.at;
  session.revisionCount += 1;
  session.changes.push(...revision.changes);
  if (revision.source !== 'save') {
    session.markers.push({ source: revision.source, at: revision.at });
  }
  const at = Date.parse(revision.at);
  if (Number.isFinite(at)) session.lastAt = at;
}

/** Публичная форма сессии: свернуть изменения и отдать маркеры. */
function finalizeSession(session: MutableSession): HistorySession {
  return {
    id: session.id,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    revisionCount: session.revisionCount,
    changes: collapseSessionChanges(session.changes),
    markers: session.markers,
    truncated: false,
  };
}

/** Сессия из ревизий в хронологическом порядке (старые сверху). */
function sessionFromChronological(
  revisions: readonly HistoryRevision[],
): HistorySession {
  const first = revisions[0];
  const session = newSession(first, Date.parse(first.at));
  for (const revision of revisions) appendRevision(session, revision);
  return finalizeSession(session);
}

/**
 * Сгруппировать ревизии в сессии. Возвращает **новые сверху**: API и экран
 * показывают свежие изменения первыми.
 */
export function groupHistorySessions(
  revisions: readonly HistoryRevision[],
  options: GroupSessionsOptions = {},
): HistorySession[] {
  if (revisions.length === 0) return [];

  const gapMs = options.gapMs ?? HISTORY_SESSION_GAP_MS;
  // Файл и так пишется по порядку, но после ручной правки/компакции порядок
  // лучше не предполагать.
  const sorted = [...revisions].sort((a, b) => {
    const left = Date.parse(a.at);
    const right = Date.parse(b.at);
    if (Number.isFinite(left) && Number.isFinite(right) && left !== right) {
      return left - right;
    }
    return 0;
  });

  const sessions: MutableSession[] = [];
  let current: MutableSession | null = null;

  for (const revision of sorted) {
    const at = Date.parse(revision.at);
    let target: MutableSession;

    if (
      current === null ||
      (Number.isFinite(at) &&
        Number.isFinite(current.lastAt) &&
        at - current.lastAt > gapMs)
    ) {
      target = newSession(revision, at);
      current = target;
      sessions.push(target);
    } else {
      target = current;
    }

    appendRevision(target, revision);
  }

  return sessions.map(finalizeSession).reverse();
}

export interface HistoryPageOptions {
  /** Максимум сессий в ответе. */
  limit: number;
  /** Курсор: только сессии, начавшиеся раньше этого момента; `null` — с начала. */
  beforeMs: number | null;
  /** Потолок изменений на страницу (кроме первой сессии). */
  maxChanges: number;
  /** Пауза между сессиями; по умолчанию 30 минут. */
  gapMs?: number;
}

export interface HistoryPageSelection {
  sessions: HistorySession[];
  nextCursor: string | null;
}

function startedBefore(session: HistorySession, beforeMs: number | null) {
  if (beforeMs === null) return true;
  const started = Date.parse(session.startedAt);
  return Number.isFinite(started) && started < beforeMs;
}

function nextCursorAfter(
  selected: readonly HistorySession[],
  filteredLength: number,
): string | null {
  return selected.length < filteredLength
    ? (selected[selected.length - 1]?.startedAt ?? null)
    : null;
}

/**
 * Выбрать страницу из уже сгруппированных сессий (новые сверху). Нужна для
 * полного пути, когда файл не отсортирован по времени и ленивый хвост
 * неприменим.
 */
export function selectHistorySessions(
  sessions: readonly HistorySession[],
  options: Pick<HistoryPageOptions, 'limit' | 'beforeMs' | 'maxChanges'>,
): HistoryPageSelection {
  const filtered =
    options.beforeMs === null
      ? sessions
      : sessions.filter((session) => startedBefore(session, options.beforeMs));

  const selected: HistorySession[] = [];
  let changeCount = 0;
  for (const session of filtered) {
    if (selected.length >= options.limit) break;
    if (
      selected.length > 0 &&
      changeCount + session.changes.length > options.maxChanges
    ) {
      break;
    }
    selected.push(session);
    changeCount += session.changes.length;
  }

  return {
    sessions: selected,
    nextCursor: nextCursorAfter(selected, filtered.length),
  };
}

/**
 * ─── LANDMARK: HISTORY LAZY PAGE ───────────────────────────────────────────
 * Страница истории из ревизий, которые приходят **от новых к старым**
 * (хвост журнала читается с конца файла). Сессии собираются по мере чтения и
 * сворачиваются только для выбранного окна: старые ревизии за пределами
 * страницы не разбираются и не группируются.
 *
 * Поток обязан быть отсортирован по `at` (файл append-only; неотсортированный
 * случай обрабатывает вызывающий полным путём). Останавливает чтение, как
 * только страница собрана и известно, есть ли более старые сессии, поэтому
 * источник должен поддерживать ранний `break` (генератор закрывает файл).
 */
export async function collectHistoryPageFromNewest(
  revisionsNewestFirst:
    AsyncIterable<HistoryRevision> | Iterable<HistoryRevision>,
  options: HistoryPageOptions,
): Promise<HistoryPageSelection> {
  const gapMs = options.gapMs ?? HISTORY_SESSION_GAP_MS;
  const selected: HistorySession[] = [];
  let changeCount = 0;
  let nextCursor: string | null = null;

  /** Открытая (самая старая из прочитанных) сессия: ревизии от новых к старым. */
  let open: HistoryRevision[] = [];
  /** `at` последней прочитанной ревизии — она моложе следующей. */
  let youngerAt: number | null = null;
  let stopped = false;

  /**
   * Учесть готовую сессию. Возвращает `false`, когда чтение пора прекратить:
   * страница набрана или очередная сессия не влезает в потолок изменений.
   * `olderExists` — за текущей сессией уже есть более старая ревизия (сессия
   * закрылась по паузе, а не по концу файла).
   */
  const accept = (session: HistorySession, olderExists: boolean): boolean => {
    if (!startedBefore(session, options.beforeMs)) return true;
    if (
      selected.length > 0 &&
      changeCount + session.changes.length > options.maxChanges
    ) {
      nextCursor = selected[selected.length - 1]?.startedAt ?? null;
      stopped = true;
      return false;
    }
    selected.push(session);
    changeCount += session.changes.length;
    if (selected.length >= options.limit) {
      nextCursor = olderExists ? session.startedAt : null;
      stopped = true;
      return false;
    }
    return true;
  };

  for await (const revision of revisionsNewestFirst) {
    if (stopped) break;
    const at = Date.parse(revision.at);
    if (open.length > 0 && youngerAt !== null && youngerAt - at > gapMs) {
      const finished = sessionFromChronological([...open].reverse());
      // Новая (более старая) ревизия уже прочитана — значит, за закрытой
      // сессией точно есть ещё одна, даже если она не попадёт на страницу.
      if (!accept(finished, true)) break;
      open = [revision];
    } else {
      open.push(revision);
    }
    youngerAt = at;
  }

  if (!stopped && open.length > 0) {
    const finished = sessionFromChronological([...open].reverse());
    // Конец файла: более старых сессий нет, курсор не нужен.
    if (startedBefore(finished, options.beforeMs)) {
      if (
        selected.length > 0 &&
        changeCount + finished.changes.length > options.maxChanges
      ) {
        nextCursor = selected[selected.length - 1]?.startedAt ?? null;
      } else {
        selected.push(finished);
      }
    }
  }

  return { sessions: selected, nextCursor };
}
