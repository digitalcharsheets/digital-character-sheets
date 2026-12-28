import fs from 'node:fs/promises';

/**
 * ─── LANDMARK: READ CACHE ──────────────────────────────────────────────────
 * Кэш разобранных JSON в памяти процесса. Ключ — путь, валидация — подпись
 * файла `(ino, mtimeMs, size)`, а не только mtime: `writeJsonAtomic` заменяет
 * файл через rename, поэтому каждая запись даёт новый inode, и подпись меняется
 * даже на ФС с грубым mtime.
 *
 * Запись этим же процессом инвалидирует ключ сразу (`writeJsonAtomic`), а
 * внешняя правка подхватывается на следующем чтении по подписи. Кэш хранит
 * только успешно разобранное непустое значение: битый файл, ошибка разбора и
 * отсутствие файла не оседают как успешные данные — вызывающий получает `null`
 * и решает, как fail-closed.
 *
 * Одновременные чтения одного пути объединяются в один полёт: `load`
 * выполняется один раз, остальные ждут тот же результат. Инвалидация
 * отцепляет полёт, чтобы читатель после записи не получил значение прошлой
 * версии и не переписал кэш старой подписью. Память ограничена и числом
 * записей, и байтами исходного JSON: один process обслуживает несколько
 * аккаунтов, и кэш не должен расти до рестарта.
 *
 * Легитимность кэша — один процесс Node на data-dir (см. docs/architecture.md).
 * Несколько процессов на одном каталоге не поддерживаются: write-through
 * инвалидация видит только свои записи (подпись спасает от чужих правок, но
 * не от гонки «прочитал — записал»).
 */

interface CacheEntry {
  signature: string;
  value: unknown;
  /** Когда значение попало в кэш: по TTL запись вытесняется. */
  storedAt: number;
  /** Размер исходного JSON в UTF-8: дешёвая оценка удерживаемой памяти. */
  bytes: number;
}

interface CacheFlight {
  promise: Promise<unknown>;
}

const MAX_CACHE_ENTRIES = 512;
const MAX_CACHE_BYTES = 16 * 1024 * 1024;
const CACHE_TTL_MS = 5 * 60_000;

const cache = new Map<string, CacheEntry>();
const flights = new Map<string, CacheFlight>();
let cachedBytes = 0;

function removeEntry(key: string): void {
  const entry = cache.get(key);
  if (!entry) return;
  cache.delete(key);
  cachedBytes -= entry.bytes;
}

/**
 * Наблюдаемость кэша: размер, потолок и занятые байты. Только числа, без
 * путей и ключей — это диагностика процесса для health и логов.
 */
export function readCacheStats(): {
  entries: number;
  max: number;
  bytes: number;
  maxBytes: number;
} {
  return {
    entries: cache.size,
    max: MAX_CACHE_ENTRIES,
    bytes: cachedBytes,
    maxBytes: MAX_CACHE_BYTES,
  };
}

function remember(key: string, entry: CacheEntry): void {
  removeEntry(key);
  // Повторная вставка переносит ключ в конец — это и есть LRU-порядок.
  cache.set(key, entry);
  cachedBytes += entry.bytes;
  while (cache.size > MAX_CACHE_ENTRIES || cachedBytes > MAX_CACHE_BYTES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    removeEntry(oldest);
  }
}

function signature(stat: {
  ino: number;
  mtimeMs: number;
  size: number;
}): string {
  return `${stat.ino}:${stat.mtimeMs}:${stat.size}`;
}

async function statOrNull(
  filePath: string,
): Promise<{ ino: number; mtimeMs: number; size: number } | null> {
  try {
    return await fs.stat(filePath);
  } catch {
    return null;
  }
}

/**
 * Дешёвая подпись файла без чтения и разбора. Тем же форматом пользуется
 * кэш чтения, поэтому валидаторы и производные кэши видят одну и ту же
 * внешнюю правку.
 */
export async function getFileSignature(
  filePath: string,
): Promise<string | null> {
  const stat = await statOrNull(filePath);
  return stat ? signature(stat) : null;
}

async function readWithCache<T>(
  filePath: string,
  load: (
    raw: string,
    stat: { ino: number; mtimeMs: number; size: number },
  ) => T | null,
  isCurrent: () => boolean,
): Promise<T | null> {
  const before = await statOrNull(filePath);
  if (!before) {
    if (isCurrent()) removeEntry(filePath);
    return null;
  }
  const beforeSignature = signature(before);
  const cached = cache.get(filePath);
  if (cached && cached.signature === beforeSignature) {
    if (Date.now() - cached.storedAt <= CACHE_TTL_MS) {
      // LRU: поднимаем запись в конец, чтобы вытеснялись давно не читанные.
      remember(filePath, cached);
      return cached.value as T;
    }
  }

  let raw: string;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch {
    if (isCurrent()) removeEntry(filePath);
    return null;
  }

  let value: T | null;
  try {
    value = load(raw, before);
  } catch {
    value = null;
  }

  // Пока читали, файл мог измениться. Значение относится к ПРОЧИТАННОМУ
  // тексту, поэтому кэшировать его с новой подписью нельзя: следующее чтение
  // приняло бы устаревшее значение за свежее (отозванная сессия, блокировка).
  // Если подпись не совпала — значение возвращаем, но не кэшируем.
  const after = await statOrNull(filePath);
  const stable = after !== null && signature(after) === beforeSignature;
  if (isCurrent()) {
    if (
      value !== null &&
      stable &&
      Buffer.byteLength(raw, 'utf8') <= MAX_CACHE_BYTES
    ) {
      remember(filePath, {
        signature: beforeSignature,
        value,
        storedAt: Date.now(),
        bytes: Buffer.byteLength(raw, 'utf8'),
      });
    } else {
      removeEntry(filePath);
    }
  }
  return value;
}

/**
 * Прочитать файл через кэш. `load` получает сырой текст и stat; его исключения
 * и возврат `null` считаются «файл невалиден» и не кэшируются до изменения
 * подписи. Одновременные чтения одного пути ждут один и тот же `load`.
 */
export async function readThroughCache<T>(
  filePath: string,
  load: (
    raw: string,
    stat: { ino: number; mtimeMs: number; size: number },
  ) => T | null,
): Promise<T | null> {
  const existing = flights.get(filePath);
  if (existing) return existing.promise as Promise<T | null>;

  const flight: CacheFlight = { promise: Promise.resolve(null) };
  const promise = readWithCache(
    filePath,
    load,
    () => flights.get(filePath) === flight,
  ).finally(() => {
    if (flights.get(filePath) === flight) flights.delete(filePath);
  });
  flight.promise = promise;
  flights.set(filePath, flight);
  return promise;
}

/** Прочитать JSON через кэш; битый/отсутствующий файл — `null`. */
export function readJsonThroughCache<T>(filePath: string): Promise<T | null> {
  return readThroughCache<T>(filePath, (raw) => JSON.parse(raw) as T);
}

/** Инвалидация после записи этим процессом. */
export function invalidateCachedFile(filePath: string): void {
  removeEntry(filePath);
  // В полёте может быть чтение прошлой версии: новые читатели должны начать
  // свой полёт, а старое завершение не имеет права положить запись в кэш.
  flights.delete(filePath);
}

/** Полный сброс (тесты и диагностика). */
export function clearReadCache(): void {
  cache.clear();
  flights.clear();
  cachedBytes = 0;
}
