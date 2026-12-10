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
 * только успешно разобранное значение; битый файл не кэшируется как валидные
 * данные — вызывающий получает `null` и решает, как fail-closed.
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
}

/**
 * Потолок памяти: один процесс обслуживает несколько аккаунтов, и кэш не
 * должен расти до рестарта. LRU по порядку вставки (`Map` сохраняет его),
 * TTL — на случай, если подпись файла не изменилась (внешний редактор с
 * сохранением mtime), и просто чтобы давно не читанное не висело вечно.
 */
const MAX_CACHE_ENTRIES = 512;
const CACHE_TTL_MS = 5 * 60_000;

const cache = new Map<string, CacheEntry>();

/** Наблюдаемость кэша: размер и потолок (health/verbose, этап 6). */
export function readCacheStats(): { entries: number; max: number } {
  return { entries: cache.size, max: MAX_CACHE_ENTRIES };
}

function remember(key: string, entry: CacheEntry): void {
  // Повторная вставка переносит ключ в конец — это и есть LRU-порядок.
  cache.delete(key);
  cache.set(key, entry);
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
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
 * Прочитать файл через кэш. `load` получает сырой текст и stat; его исключения
 * считаются «файл невалиден» и кэшируются как `null` до изменения подписи.
 */
export async function readThroughCache<T>(
  filePath: string,
  load: (
    raw: string,
    stat: { ino: number; mtimeMs: number; size: number },
  ) => T | null,
): Promise<T | null> {
  const before = await statOrNull(filePath);
  if (!before) {
    cache.delete(filePath);
    return null;
  }
  const beforeSignature = signature(before);
  const cached = cache.get(filePath);
  if (cached && cached.signature === beforeSignature) {
    if (Date.now() - cached.storedAt <= CACHE_TTL_MS) {
      remember(filePath, cached);
      return cached.value as T | null;
    }
    // Просроченная запись: перечитываем файл, а не отдаём старое значение.
    cache.delete(filePath);
  }

  let raw: string;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch {
    cache.delete(filePath);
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
  if (after && signature(after) === beforeSignature) {
    remember(filePath, {
      signature: beforeSignature,
      value,
      storedAt: Date.now(),
    });
  } else {
    cache.delete(filePath);
  }
  return value;
}

/** Прочитать JSON через кэш; битый/отсутствующий файл — `null`. */
export function readJsonThroughCache<T>(filePath: string): Promise<T | null> {
  return readThroughCache<T>(filePath, (raw) => JSON.parse(raw) as T);
}

/** Инвалидация после записи этим процессом. */
export function invalidateCachedFile(filePath: string): void {
  cache.delete(filePath);
}

/** Полный сброс (тесты и диагностика). */
export function clearReadCache(): void {
  cache.clear();
}
