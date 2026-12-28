import fs from 'fs/promises';

import { createDerivedCache } from '@/lib/storage';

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
const characterCountCache = createDerivedCache<number>({
  max: 1024,
  maxBytes: 1024 * 1024,
  ttlMs: 30_000,
});

/**
 * Число листов в каталоге `characters/` пользователя (без `.meta.json`).
 * Отсутствующий каталог — ноль, а не ошибка: у нового аккаунта листов нет.
 */
export async function countCharacterFiles(dir: string): Promise<number> {
  const cached = characterCountCache.get(dir);
  if (cached !== undefined) return cached;

  let count = 0;
  try {
    count = (await fs.readdir(dir)).filter(
      (file) => file.endsWith('.json') && !file.endsWith('.meta.json'),
    ).length;
  } catch {
    count = 0;
  }
  characterCountCache.set(dir, count);
  return count;
}

/** Сбросить счётчик каталога после изменения его содержимого/перемещения. */
export function invalidateCharacterCount(dir: string): void {
  characterCountCache.delete(dir);
}
