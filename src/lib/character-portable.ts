/**
 * ─── LANDMARK: PORTABLE CHARACTER ───────────────────────────────────────────
 * Поля листа, которые НЕ переносятся между аккаунтами и не нужны в экспорте:
 *
 *   • `__page`/`__seq` — маркеры протокола записи (клиент→сервер): в файл
 *     листа они не пишутся, но защита импорта/экспорта остаётся;
 *   • `rev` — серверный счётчик содержимого: версия относится к конкретному
 *     файлу на конкретном сервере, при импорте её назначает заново запись;
 *   • `userId` — владелец: при импорте он назначается заново по сессии, так что
 *     в переносимом JSON это только шум (и лишний идентификатор в бэкапе).
 *
 * На диске в `users/<uid>/characters/<id>.json` эти поля остаются: `userId` —
 * для диагностики, `rev` — для порядка событий и проверки конфликта. Чистим
 * их только на границе экспорта/импорта. Поля данных прежних версий к переносу
 * не относятся и отсекаются отдельным фильтром (`export-legacy.ts`).
 *
 * Модуль без `'use client'` и без DOM: используется и серверным `/api/export`,
 * и клиентским разбором импортируемых файлов.
 */
export const NON_PORTABLE_CHARACTER_FIELDS = [
  '__page',
  '__seq',
  'rev',
  'userId',
] as const;

const NON_PORTABLE = new Set<string>(NON_PORTABLE_CHARACTER_FIELDS);

/**
 * Копия листа без служебных полей (верхний уровень). Вложенные объекты не
 * трогаем: перечисленные ключи встречаются только в корне листа.
 */
export function toPortableCharacter<T extends Record<string, unknown>>(
  character: T,
): T {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(character)) {
    if (NON_PORTABLE.has(key)) continue;
    result[key] = value;
  }
  return result as T;
}

/** Нужно ли выбросить ключ при импорте/экспорте. */
export function isNonPortableField(key: string): boolean {
  return NON_PORTABLE.has(key);
}
