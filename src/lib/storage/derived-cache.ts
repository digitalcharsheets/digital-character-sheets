/**
 * ─── LANDMARK: DERIVED CACHE ──────────────────────────────────────────────
 * Производный кэш домена: значения можно пересчитать из файлов и прав, поэтому
 * он не является источником истины. Ключ обязан включать подпись/ревизию
 * входов, а TTL и байтовый потолок ограничивают память при многих аккаунтах и
 * столах. LRU по порядку вставки `Map`; одноимённые одновременные загрузки
 * одного ключа объединяются, ошибка и `null` не кэшируются.
 *
 * Хранится только размер: health и логи могут говорить о байтах, но не о
 * ключах, путях и uid.
 */

export interface DerivedCacheStats {
  entries: number;
  max: number;
  bytes: number;
  maxBytes: number;
}

export interface DerivedCacheOptions<T> {
  /** Потолок числа записей. */
  max: number;
  /** Потолок суммы сериализованных значений. */
  maxBytes: number;
  /** Срок жизни записи с момента вставки/обновления. */
  ttlMs: number;
  /** `false` — значение не запоминать (например, отрицательный результат). */
  cacheable?: (value: T) => boolean;
  /** Необязательный размер; по умолчанию — UTF-8 длина JSON/строки. */
  sizeOf?: (value: T) => number;
}

export interface DerivedCache<T> {
  get(key: string): T | undefined;
  set(key: string, value: T): void;
  delete(key: string): void;
  deletePrefix(prefix: string): void;
  clear(): void;
  stats(): DerivedCacheStats;
  getOrLoad(key: string, load: () => Promise<T | null>): Promise<T | null>;
}

interface Entry<T> {
  value: T;
  storedAt: number;
  bytes: number;
}

function serializedBytes(value: unknown): number {
  if (typeof value === 'string') return Buffer.byteLength(value, 'utf8');
  try {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? 0 : Buffer.byteLength(serialized, 'utf8');
  } catch {
    return 0;
  }
}

export function createDerivedCache<T>(
  options: DerivedCacheOptions<T>,
): DerivedCache<T> {
  const entries = new Map<string, Entry<T>>();
  const flights = new Map<string, Promise<T | null>>();
  let bytes = 0;
  const sizeOf = options.sizeOf ?? serializedBytes;
  const cacheable = options.cacheable ?? (() => true);

  const remove = (key: string): void => {
    const entry = entries.get(key);
    if (!entry) return;
    entries.delete(key);
    bytes -= entry.bytes;
  };

  const remember = (key: string, entry: Entry<T>): void => {
    remove(key);
    entries.set(key, entry);
    bytes += entry.bytes;
    while (entries.size > options.max || bytes > options.maxBytes) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      remove(oldest);
    }
  };

  const cache: DerivedCache<T> = {
    get(key) {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (Date.now() - entry.storedAt > options.ttlMs) {
        remove(key);
        return undefined;
      }
      // LRU: чтение поднимает запись в конец.
      remember(key, entry);
      return entry.value;
    },
    set(key, value) {
      if (!cacheable(value)) return;
      const entryBytes = sizeOf(value);
      if (entryBytes > options.maxBytes) {
        remove(key);
        return;
      }
      remember(key, { value, storedAt: Date.now(), bytes: entryBytes });
    },
    delete(key) {
      remove(key);
    },
    deletePrefix(prefix) {
      for (const key of [...entries.keys()]) {
        if (key.startsWith(prefix)) remove(key);
      }
    },
    clear() {
      entries.clear();
      flights.clear();
      bytes = 0;
    },
    stats() {
      return {
        entries: entries.size,
        max: options.max,
        bytes,
        maxBytes: options.maxBytes,
      };
    },
    getOrLoad(key, load) {
      const cached = cache.get(key);
      if (cached !== undefined) return Promise.resolve(cached);
      const inFlight = flights.get(key);
      if (inFlight) return inFlight;

      const promise = (async () => {
        const value = await load();
        if (value !== null && value !== undefined && cacheable(value)) {
          cache.set(key, value);
        }
        return value;
      })();
      flights.set(key, promise);
      const cleanup = (): void => {
        if (flights.get(key) === promise) flights.delete(key);
      };
      promise.then(cleanup, cleanup);
      return promise;
    },
  };

  return cache;
}
