import fs from 'fs/promises';

/**
 * ─── LANDMARK: CHARACTER COUNT CACHE ───────────────────────────────────────
 * Админке нужен счётчик листов на каждого пользователя, а каталог листов у
 * каждого свой: без кэша один GET /api/admin/users делает `readdir` на
 * каждого пользователя (N+1). Счётчик — производная от каталога, а не данные
 * пользователя, поэтому короткий TTL (30 с) с явной инвалидацией из записи
 * листов и админских операций даёт свежесть при нуле `readdir` на повторных
 * запросах.
 *
 * Ключ — путь каталога: активный каталог и тень удалённого аккаунта в корзине
 * считаются независимо. Инвалидация — по пути: `invalidateCharacterList`
 * сбрасывает счётчик при создании/правке/архиве/удалении листа, админские
 * delete/restore — при перемещении каталога. TTL страхует правки мимо API.
 */
const CHARACTER_COUNT_TTL_MS = 30_000;
const CHARACTER_COUNT_CACHE_MAX = 1024;

interface CharacterCountEntry {
  count: number;
  storedAt: number;
}

const characterCountCache = new Map<string, CharacterCountEntry>();

function remember(dir: string, entry: CharacterCountEntry): void {
  characterCountCache.delete(dir);
  characterCountCache.set(dir, entry);
  while (characterCountCache.size > CHARACTER_COUNT_CACHE_MAX) {
    const oldest = characterCountCache.keys().next().value;
    if (oldest === undefined) break;
    characterCountCache.delete(oldest);
  }
}

/**
 * Число листов в каталоге `characters/` пользователя (без `.meta.json`).
 * Отсутствующий каталог — ноль, а не ошибка: у нового аккаунта листов нет.
 */
export async function countCharacterFiles(dir: string): Promise<number> {
  const cached = characterCountCache.get(dir);
  if (cached && Date.now() - cached.storedAt <= CHARACTER_COUNT_TTL_MS) {
    // LRU: повторное чтение поднимает запись в конец.
    remember(dir, cached);
    return cached.count;
  }

  let count = 0;
  try {
    count = (await fs.readdir(dir)).filter(
      (file) => file.endsWith('.json') && !file.endsWith('.meta.json'),
    ).length;
  } catch {
    count = 0;
  }
  remember(dir, { count, storedAt: Date.now() });
  return count;
}

/** Сбросить счётчик каталога после изменения его содержимого/перемещения. */
export function invalidateCharacterCount(dir: string): void {
  characterCountCache.delete(dir);
}
