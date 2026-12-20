import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

import { logFailure } from '@/lib/log';
import {
  appendText,
  getHistoryFile,
  invalidateCachedFile,
  readThroughCache,
  withDataLock,
  writeTextAtomic,
} from '@/lib/storage';

import {
  collectHistoryPageFromNewest,
  groupHistorySessions,
  selectHistorySessions,
} from './history-session';
import {
  emptyHistorySummary,
  HISTORY_DEFAULT_MAX_BYTES,
  HISTORY_FORMAT_VERSION,
  HISTORY_MAX_BYTES_CEILING,
  HISTORY_MAX_BYTES_FLOOR,
  HISTORY_SESSION_GAP_MS,
  type HistoryChange,
  type HistoryReadResult,
  type HistoryRevision,
  type HistorySession,
  type HistorySource,
  type HistoryStorageInfo,
  type HistorySummary,
  type HistoryTruncationMarker,
} from './history-types';
import { isUid } from './ids';

/**
 * ─── LANDMARK: CHARACTER HISTORY STORE ──────────────────────────────────────
 * Append-only журнал изменений листа: `<data-dir>/users/<uid>/history/<id>.jsonl`.
 * Одна строка — одна ревизия; отдельного файла/БД нет, схема листа не меняется.
 *
 * Запись best-effort: вызывающий (хранилище листов) ловит ошибки, поэтому сбой
 * журнала не отменяет сохранение листа. При превышении лимита файл
 * компактится: старые ревизии удаляются, первой строкой остаётся маркер с их
 * количеством. Полные снимки листа не хранятся — это история изменений, а не
 * бэкап.
 */

const MAX_LINE_BYTES = 256 * 1024;
const COMPACT_KEEP_RATIO = 0.7;
export interface HistoryDiffInput {
  changes: readonly HistoryChange[];
  summary: HistorySummary;
}

export interface AppendHistoryOptions {
  source?: HistorySource;
  nowMs?: number;
  /** Только для тестов; иначе env `DCS_HISTORY_MAX_BYTES`/дефолт. */
  maxBytes?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isHistoryChange(value: unknown): value is HistoryChange {
  if (!isRecord(value)) return false;
  if (typeof value.path !== 'string') return false;
  if (
    value.kind !== 'changed' &&
    value.kind !== 'added' &&
    value.kind !== 'removed' &&
    value.kind !== 'array-add' &&
    value.kind !== 'array-remove' &&
    value.kind !== 'bulk'
  ) {
    return false;
  }
  return true;
}

function isHistoryRevision(value: unknown): value is HistoryRevision {
  if (!isRecord(value)) return false;
  if (value.v !== HISTORY_FORMAT_VERSION) return false;
  if (typeof value.id !== 'string' || value.id.trim() === '') return false;
  if (typeof value.at !== 'string' || !Number.isFinite(Date.parse(value.at))) {
    return false;
  }
  if (
    value.source !== 'save' &&
    value.source !== 'create' &&
    value.source !== 'migration'
  ) {
    return false;
  }
  if (!Array.isArray(value.changes) || !value.changes.every(isHistoryChange)) {
    return false;
  }
  if (!isRecord(value.summary)) return false;
  for (const key of ['changed', 'added', 'removed', 'bulk'] as const) {
    if (typeof value.summary[key] !== 'number') return false;
  }
  return true;
}

/**
 * Разобрать одну строку JSONL. Общий классификатор для компакции, полного
 * чтения, индекса и хвоста: битая/пустая строка, маркер обрезки или ревизия.
 * Возвращает `null` для пустой строки; `raw` — исходный trimmed-текст, чтобы
 * компакция сохраняла строки байт-в-байт.
 */
type ParsedHistoryLine =
  | { kind: 'truncated'; dropped: number }
  | { kind: 'revision'; revision: HistoryRevision; raw: string }
  | { kind: 'error' };

function parseHistoryLine(line: string): ParsedHistoryLine | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (
      isRecord(parsed) &&
      parsed.kind === 'truncated' &&
      typeof parsed.dropped === 'number'
    ) {
      return { kind: 'truncated', dropped: parsed.dropped };
    }
    if (isHistoryRevision(parsed)) {
      return { kind: 'revision', revision: parsed, raw: trimmed };
    }
    return { kind: 'error' };
  } catch {
    return { kind: 'error' };
  }
}

/** Лимит из env/опции с зажимом в безопасный диапазон. */
export function getHistoryMaxBytes(override?: number): number {
  const raw =
    override ??
    (process.env.DCS_HISTORY_MAX_BYTES
      ? Number(process.env.DCS_HISTORY_MAX_BYTES)
      : NaN);
  if (!Number.isFinite(raw)) return HISTORY_DEFAULT_MAX_BYTES;
  return Math.min(
    Math.max(Math.floor(raw), HISTORY_MAX_BYTES_FLOOR),
    HISTORY_MAX_BYTES_CEILING,
  );
}

function makeRevisionId(nowMs: number): string {
  return `${nowMs.toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

function emptyReadResult(bytes = 0): HistoryReadResult {
  return {
    revisions: [],
    truncated: false,
    dropped: 0,
    bytes,
    oldestAt: null,
    parseErrors: 0,
  };
}

function historyFileFor(userId: string, characterId: string): string {
  if (!isUid(userId)) throw new Error('History requires a valid uid.');
  const file = getHistoryFile(userId, characterId);
  if (!file) throw new Error('History requires a safe character id.');
  return file;
}

async function endsWithNewline(file: string): Promise<boolean> {
  const stat = await fs.stat(file);
  if (stat.size === 0) return true;
  const handle = await fs.open(file, 'r');
  try {
    const buffer = Buffer.alloc(1);
    await handle.read(buffer, 0, 1, stat.size - 1);
    return buffer[0] === 0x0a;
  } finally {
    await handle.close();
  }
}

async function compactHistory(
  file: string,
  maxBytes: number,
  nowMs: number,
): Promise<void> {
  await withDataLock(async () => {
    let raw = '';
    try {
      raw = await fs.readFile(file, 'utf8');
    } catch {
      return;
    }

    let existingDropped = 0;
    const validLines: string[] = [];
    for (const line of raw.split('\n')) {
      const parsed = parseHistoryLine(line);
      if (!parsed) continue;
      if (parsed.kind === 'truncated') {
        existingDropped += parsed.dropped;
      } else if (parsed.kind === 'revision') {
        validLines.push(parsed.raw);
      }
      // Битая/обрезанная строка не должна пережить компакцию.
    }

    const keepTarget = Math.max(
      HISTORY_MAX_BYTES_FLOOR,
      maxBytes * COMPACT_KEEP_RATIO,
    );
    const kept: string[] = [];
    let keptBytes = 0;
    for (let index = validLines.length - 1; index >= 0; index -= 1) {
      const line = validLines[index];
      const bytes = Buffer.byteLength(`${line}\n`, 'utf8');
      if (kept.length > 0 && keptBytes + bytes > keepTarget) break;
      kept.push(line);
      keptBytes += bytes;
    }
    kept.reverse();

    const dropped = existingDropped + (validLines.length - kept.length);
    const marker: HistoryTruncationMarker = {
      v: HISTORY_FORMAT_VERSION,
      kind: 'truncated',
      at: new Date(nowMs).toISOString(),
      dropped,
    };
    await writeTextAtomic(
      file,
      `${JSON.stringify(marker)}\n${kept.length > 0 ? `${kept.join('\n')}\n` : ''}`,
    );
  });
}

function toRecord(
  diff: HistoryDiffInput,
  options: AppendHistoryOptions,
): HistoryRevision {
  const nowMs = options.nowMs ?? Date.now();
  return {
    v: HISTORY_FORMAT_VERSION,
    id: makeRevisionId(nowMs),
    at: new Date(nowMs).toISOString(),
    source: options.source ?? 'save',
    changes: [...diff.changes],
    summary: { ...diff.summary },
  };
}

function reduceOversizedRecord(record: HistoryRevision): HistoryRevision {
  return {
    ...record,
    changes: [
      {
        kind: 'bulk',
        path: '',
        count: record.changes.length,
      },
    ],
    summary: {
      ...record.summary,
      bulk: record.summary.bulk + 1,
    },
  };
}

/**
 * Дописать ревизию. Для `source: 'save'` пустой diff не пишется; маркеры
 * `create`/`migration` могут быть пустыми. Ошибки файловой системы
 * пробрасываются — вызывающий решает, считать ли историю best-effort.
 */
export async function appendHistory(
  userId: string,
  characterId: string,
  diff: HistoryDiffInput,
  options: AppendHistoryOptions = {},
): Promise<void> {
  const source = options.source ?? 'save';
  if (source === 'save' && diff.changes.length === 0) return;

  const file = historyFileFor(userId, characterId);
  const nowMs = options.nowMs ?? Date.now();
  const maxBytes = getHistoryMaxBytes(options.maxBytes);

  let record = toRecord(diff, { ...options, source, nowMs });
  let line = JSON.stringify(record);
  if (Buffer.byteLength(line, 'utf8') > MAX_LINE_BYTES) {
    record = reduceOversizedRecord(record);
    line = JSON.stringify(record);
  }
  const lineBytes = Buffer.byteLength(`${line}\n`, 'utf8');

  await fs.mkdir(path.dirname(file), { recursive: true });

  let currentBytes = 0;
  try {
    currentBytes = (await fs.stat(file)).size;
  } catch {
    /* файла ещё нет */
  }
  if (currentBytes > 0 && currentBytes + lineBytes > maxBytes) {
    await compactHistory(file, maxBytes, nowMs);
  }

  const prefix = currentBytes > 0 && !(await endsWithNewline(file)) ? '\n' : '';
  // Append, а не переписывание: лок не берём — компакция выше уже берёт
  // withDataLock, и вложенный лок дал бы дедлок. Кэш сбрасывает appendText.
  await appendText(file, `${prefix}${line}\n`);
}

/** Маркер создания листа (без полного diff). */
export async function appendCreateMarker(
  userId: string,
  characterId: string,
  options: Omit<AppendHistoryOptions, 'source'> = {},
): Promise<void> {
  await appendHistory(
    userId,
    characterId,
    { changes: [], summary: emptyHistorySummary() },
    { ...options, source: 'create' },
  );
}

/** Маркер миграции листа (без полного diff). */
export async function appendMigrationMarker(
  userId: string,
  characterId: string,
  options: Omit<AppendHistoryOptions, 'source'> = {},
): Promise<void> {
  await appendHistory(
    userId,
    characterId,
    { changes: [], summary: emptyHistorySummary() },
    { ...options, source: 'migration' },
  );
}

function parseHistory(raw: string, bytes: number): HistoryReadResult {
  const revisions: HistoryRevision[] = [];
  let truncated = false;
  let dropped = 0;
  let parseErrors = 0;

  for (const line of raw.split('\n')) {
    const parsed = parseHistoryLine(line);
    if (!parsed) continue;
    if (parsed.kind === 'truncated') {
      truncated = true;
      dropped += parsed.dropped;
    } else if (parsed.kind === 'error') {
      parseErrors += 1;
    } else {
      revisions.push(parsed.revision);
    }
  }

  return {
    revisions,
    truncated,
    dropped,
    bytes,
    oldestAt: revisions[0]?.at ?? null,
    parseErrors,
  };
}

/** Прочитать журнал; битые строки пропускаются, маркер компакции учитывается. */
export async function readHistory(
  userId: string,
  characterId: string,
): Promise<HistoryReadResult> {
  const file = getHistoryFile(userId, characterId);
  if (!file) return emptyReadResult();

  // Журнал ограничен 2 MiB на лист; разбор кэшируется по подписи файла.
  const result = await readThroughCache<HistoryReadResult>(file, (raw, stat) =>
    parseHistory(raw, stat.size),
  );
  return result ?? emptyReadResult();
}

/**
 * ─── LANDMARK: HISTORY PAGE (LAZY) ──────────────────────────────────────────
 * Страница истории читает хвост журнала с конца и группирует только нужные
 * сессии; полный `readHistory` с разбором всех изменений на страницу не
 * вызывается. `totalSessions`/`totalRevisions`/`storage` — из индекса журнала:
 * он строится один раз по подписи файла и хранит только метаданные (без
 * ревизий и без группировки), поэтому повторные страницы и рефреши не читают
 * журнал целиком.
 *
 * Файл, записанный не по порядку времени (ручная правка, склейка), индексу
 * виден как неотсортированный — для него остаётся полный путь: сортировка и
 * границы сессий важнее ленивости.
 */
interface HistoryIndex {
  bytes: number;
  truncated: boolean;
  dropped: number;
  parseErrors: number;
  revisionCount: number;
  sessionCount: number;
  oldestAt: string | null;
  sorted: boolean;
}

interface HistoryIndexCacheEntry {
  signature: string;
  index: HistoryIndex;
  storedAt: number;
}

const HISTORY_INDEX_CACHE_MAX = 512;
const HISTORY_INDEX_TTL_MS = 5 * 60_000;
const historyIndexCache = new Map<string, HistoryIndexCacheEntry>();

function fileSignature(stat: {
  ino: number;
  mtimeMs: number;
  size: number;
}): string {
  return `${stat.ino}:${stat.mtimeMs}:${stat.size}`;
}

function rememberHistoryIndex(
  file: string,
  entry: HistoryIndexCacheEntry,
): void {
  historyIndexCache.delete(file);
  historyIndexCache.set(file, entry);
  while (historyIndexCache.size > HISTORY_INDEX_CACHE_MAX) {
    const oldest = historyIndexCache.keys().next().value;
    if (oldest === undefined) break;
    historyIndexCache.delete(oldest);
  }
}

/**
 * Метаданные журнала: сколько ревизий/сессий и границы, без хранения самих
 * ревизий. `sessionCount` считается по разрывам `at` (та же пауза 30 минут),
 * а `sorted` — признак того, что порядок строк в файле не нарушен.
 */
function buildHistoryIndex(raw: string): HistoryIndex {
  let truncated = false;
  let dropped = 0;
  let parseErrors = 0;
  let revisionCount = 0;
  let oldestAt: string | null = null;
  let previousAt: number | null = null;
  let sorted = true;
  const ats: number[] = [];

  for (const line of raw.split('\n')) {
    const parsed = parseHistoryLine(line);
    if (!parsed) continue;
    if (parsed.kind === 'truncated') {
      truncated = true;
      dropped += parsed.dropped;
      continue;
    }
    if (parsed.kind === 'error') {
      parseErrors += 1;
      continue;
    }
    const revision = parsed.revision;
    const at = Date.parse(revision.at);
    if (oldestAt === null) oldestAt = revision.at;
    if (previousAt !== null && at < previousAt) sorted = false;
    previousAt = at;
    ats.push(at);
    revisionCount += 1;
  }

  ats.sort((left, right) => left - right);
  let sessionCount = ats.length > 0 ? 1 : 0;
  for (let index = 1; index < ats.length; index += 1) {
    if (ats[index] - ats[index - 1] > HISTORY_SESSION_GAP_MS) {
      sessionCount += 1;
    }
  }

  return {
    bytes: Buffer.byteLength(raw, 'utf8'),
    truncated,
    dropped,
    parseErrors,
    revisionCount,
    sessionCount,
    oldestAt,
    sorted,
  };
}

/** Индекс журнала по подписи файла; `null` — файла нет или он не читается. */
async function loadHistoryIndex(
  file: string,
): Promise<{ index: HistoryIndex; ino: number } | null> {
  let before: Awaited<ReturnType<typeof fs.stat>>;
  try {
    before = await fs.stat(file);
  } catch {
    historyIndexCache.delete(file);
    return null;
  }
  const signature = fileSignature(before);
  const cached = historyIndexCache.get(file);
  if (
    cached &&
    cached.signature === signature &&
    Date.now() - cached.storedAt <= HISTORY_INDEX_TTL_MS
  ) {
    rememberHistoryIndex(file, cached);
    return { index: cached.index, ino: before.ino };
  }

  let raw: string;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch {
    historyIndexCache.delete(file);
    return null;
  }
  const index = buildHistoryIndex(raw);
  let after: Awaited<ReturnType<typeof fs.stat>> | null = null;
  try {
    after = await fs.stat(file);
  } catch {
    after = null;
  }
  // Пока читали, файл мог измениться: индекс относится к прочитанному
  // тексту, поэтому кэшируем его только при совпавшей подписи.
  if (after && fileSignature(after) === signature) {
    rememberHistoryIndex(file, {
      signature,
      index,
      storedAt: Date.now(),
    });
  } else {
    historyIndexCache.delete(file);
  }
  return { index, ino: before.ino };
}

/** Файл изменился между индексом и хвостовым чтением — нужен повтор. */
class HistorySnapshotChangedError extends Error {
  constructor() {
    super('history snapshot changed');
  }
}

const HISTORY_TAIL_CHUNK_BYTES = 64 * 1024;

/** Одна строка журнала как ревизия; битые/служебные строки — `null`. */
function parseRevisionLine(line: string): HistoryRevision | null {
  const parsed = parseHistoryLine(line);
  return parsed?.kind === 'revision' ? parsed.revision : null;
}

/**
 * Прочитать валидные ревизии с конца файла (от новых к старым), не дальше
 * снимка `snapshotBytes`. Потребитель может остановиться досрочно (`break`),
 * тогда файл закрывается без чтения остатка.
 */
async function* iterateHistoryRevisionsFromEnd(
  file: string,
  snapshotBytes: number,
  expectedIno: number,
): AsyncGenerator<HistoryRevision> {
  let handle: Awaited<ReturnType<typeof fs.open>>;
  try {
    handle = await fs.open(file, 'r');
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return;
    throw error;
  }
  try {
    const stat = await handle.stat();
    // Файл подменили (компакция/перезапись) или он стал короче снимка —
    // хвост уже не соответствует индексу, пусть вызывающий перечитает.
    if (stat.ino !== expectedIno || stat.size < snapshotBytes) {
      throw new HistorySnapshotChangedError();
    }

    // Читаем кусками с конца; `carry` — начало строки, разрезанное границей
    // куска. Декодируем только целые строки, поэтому UTF-8 не рвётся.
    let position = snapshotBytes;
    let carry = Buffer.alloc(0);
    while (position > 0) {
      const length = Math.min(HISTORY_TAIL_CHUNK_BYTES, position);
      position -= length;
      const chunk = Buffer.allocUnsafe(length);
      let filled = 0;
      while (filled < length) {
        const { bytesRead } = await handle.read(
          chunk,
          filled,
          length - filled,
          position + filled,
        );
        if (bytesRead === 0) break;
        filled += bytesRead;
      }
      const data = chunk.subarray(0, filled);
      const buffer = carry.length > 0 ? Buffer.concat([data, carry]) : data;
      let end = buffer.length;
      while (end > 0) {
        const newline = buffer.lastIndexOf(0x0a, end - 1);
        if (newline === -1) break;
        const line = buffer.subarray(newline + 1, end);
        if (line.length > 0) {
          const revision = parseRevisionLine(line.toString('utf8'));
          if (revision) yield revision;
        }
        end = newline;
      }
      carry = buffer.subarray(0, end);
    }
    if (carry.length > 0) {
      const revision = parseRevisionLine(carry.toString('utf8'));
      if (revision) yield revision;
    }
  } finally {
    await handle.close();
  }
}

function emptyHistoryPage(): HistoryPageResult {
  return {
    sessions: [],
    nextCursor: null,
    totalSessions: 0,
    totalRevisions: 0,
    storage: { bytes: 0, truncated: false, oldestAt: null },
  };
}

export interface HistoryPageQuery {
  limit: number;
  beforeMs: number | null;
  maxChanges: number;
}

export interface HistoryPageResult {
  sessions: HistorySession[];
  nextCursor: string | null;
  totalSessions: number;
  totalRevisions: number;
  storage: HistoryStorageInfo;
}

/** Полный путь: разобрать и сгруппировать весь журнал (неотсортированный файл). */
async function readFullHistoryPage(
  userId: string,
  characterId: string,
  query: HistoryPageQuery,
): Promise<HistoryPageResult> {
  const stored = await readHistory(userId, characterId);
  const sessions = groupHistorySessions(stored.revisions);
  const page = selectHistorySessions(sessions, query);
  return {
    sessions: page.sessions,
    nextCursor: page.nextCursor,
    totalSessions: sessions.length,
    totalRevisions: stored.revisions.length,
    storage: {
      bytes: stored.bytes,
      truncated: stored.truncated,
      oldestAt: stored.oldestAt,
    },
  };
}

/**
 * Страница истории для API: хвост журнала + индекс метаданных. Контракт
 * ответа (`sessions`/`nextCursor`/`totalSessions`/`totalRevisions`/`storage`)
 * и семантика `before`/потолка изменений совпадают с полной группировкой.
 */
export async function readHistoryPage(
  userId: string,
  characterId: string,
  query: HistoryPageQuery,
): Promise<HistoryPageResult> {
  const file = getHistoryFile(userId, characterId);
  if (!file) return emptyHistoryPage();

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const loaded = await loadHistoryIndex(file);
    if (!loaded) return emptyHistoryPage();
    const { index, ino } = loaded;
    if (!index.sorted) return readFullHistoryPage(userId, characterId, query);
    try {
      const page = await collectHistoryPageFromNewest(
        iterateHistoryRevisionsFromEnd(file, index.bytes, ino),
        {
          limit: query.limit,
          beforeMs: query.beforeMs,
          maxChanges: query.maxChanges,
        },
      );
      return {
        sessions: page.sessions,
        nextCursor: page.nextCursor,
        totalSessions: index.sessionCount,
        totalRevisions: index.revisionCount,
        storage: {
          bytes: index.bytes,
          truncated: index.truncated,
          oldestAt: index.oldestAt,
        },
      };
    } catch (error) {
      if (!(error instanceof HistorySnapshotChangedError)) throw error;
    }
  }

  // Файл менялся под руками оба раза — полный путь корректен всегда.
  return readFullHistoryPage(userId, characterId, query);
}

/** Удалить журнал вместе с листом; ошибки не должны ломать удаление. */
export async function deleteCharacterHistory(
  userId: string,
  characterId: string,
): Promise<boolean> {
  const file = getHistoryFile(userId, characterId);
  if (!file) return false;
  historyIndexCache.delete(file);
  try {
    await fs.unlink(file);
    invalidateCachedFile(file);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return false;
    logFailure('character.history.delete.failed', error, { characterId });
    return false;
  }
}
