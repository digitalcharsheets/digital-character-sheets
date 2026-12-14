/**
 * ─── LANDMARK: EXPORT LEGACY FIELDS ────────────────────────────────────────
 * Поля данных прежних версий, которых не должно быть в файле 5.0 и в
 * переносимом листе. Актуальные данные их не содержат; фильтр на границе
 * экспорта/импорта страхует от непереэкспортированного листа и от плагина,
 * удалённого из сборки (его fallback отдаёт поля листа как есть).
 *
 * `email` здесь же: это поле профиля, а не листа, и в бэкап оно не переносится.
 */
export const LEGACY_EXPORT_FIELDS = [
  'gameSystem',
  'advancedPath',
  'alternatePath',
  'migratedFrom',
  'migratedAt',
  'migratedFromUid',
  'originalFirebaseId',
  'Document ID',
  '_key',
  'email',
] as const;

const LEGACY_EXPORT = new Set<string>(LEGACY_EXPORT_FIELDS);

export function isLegacyExportField(key: string): boolean {
  return LEGACY_EXPORT.has(key);
}

/** Копия листа без legacy-полей верхнего уровня. */
export function stripLegacyExportFields<T extends Record<string, unknown>>(
  value: T,
): T {
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (LEGACY_EXPORT.has(key)) continue;
    result[key] = item;
  }
  return result as T;
}
