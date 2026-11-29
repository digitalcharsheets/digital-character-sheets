/**
 * ─── LANDMARK: SHARE PERMISSIONS ───────────────────────────────────────────
 * Необязательные разделы листа, которые владелец может закрыть гостю.
 * Модуль намеренно чистый: его типы и разбор значений нужны и серверу
 * (`shares.ts`, `shared-character.ts`), и клиентскому диалогу, а `shares.ts`
 * тянет `fs`, поэтому импортировать типы оттуда в браузер нельзя.
 *
 * Базовый лист по ссылке виден всегда — отключаются только чувствительные
 * надстройки. Старые записи `shares.json` без `permissions` читаются как
 * «всё разрешено»: новая версия не должна молча сузить уже выданные ссылки.
 */

export const SHARE_PERMISSION_KEYS = [
  'notes',
  'sheetNotes',
  'backstory',
  'quests',
] as const;

export type SharePermissionKey = (typeof SHARE_PERMISSION_KEYS)[number];

/**
 * `notes` — диалог «Заметки» (основное поле и дополнительные вкладки);
 * `sheetNotes` — заметки внутри элементов листа (предметы, ресурсы, статы);
 * `backstory` — предыстория;
 * `quests` — журнал заданий.
 */
export type SharePermissions = Record<SharePermissionKey, boolean>;

/** Значения по умолчанию: совпадают с поведением ссылок до появления прав. */
export const DEFAULT_SHARE_PERMISSIONS: SharePermissions = {
  notes: true,
  sheetNotes: true,
  backstory: true,
  quests: true,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Строгая проверка полного набора: все ключи присутствуют и булевы. */
export function isSharePermissions(value: unknown): value is SharePermissions {
  if (!isRecord(value)) return false;
  const keys = Object.keys(value);
  if (keys.length !== SHARE_PERMISSION_KEYS.length) return false;
  return SHARE_PERMISSION_KEYS.every((key) => typeof value[key] === 'boolean');
}

/**
 * Разбор `permissions` из тела запроса. Неизвестный ключ — опечатка клиента,
 * поэтому это `null` (400), а не молчаливое игнорирование. Отсутствующие
 * ключи получают значение по умолчанию: старый клиент, который присылает
 * только `{ notes: false }`, не должен нечаянно закрыть остальное.
 */
export function parseSharePermissions(value: unknown): SharePermissions | null {
  if (!isRecord(value)) return null;

  for (const key of Object.keys(value)) {
    if (!(SHARE_PERMISSION_KEYS as readonly string[]).includes(key)) {
      return null;
    }
  }

  const result: SharePermissions = { ...DEFAULT_SHARE_PERMISSIONS };
  for (const key of SHARE_PERMISSION_KEYS) {
    const raw = value[key];
    if (raw === undefined) continue;
    if (typeof raw !== 'boolean') return null;
    result[key] = raw;
  }
  return result;
}

/**
 * Разбор `permissions` для PATCH: в отличие от создания здесь важны только
 * присланные ключи. Неприсланные остаются как были, иначе правка одних
 * заметок нечаянно включала бы выключенную предысторию.
 */
export function parseSharePermissionsPatch(
  value: unknown,
): Partial<SharePermissions> | null {
  if (!isRecord(value)) return null;

  const result: Partial<SharePermissions> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!(SHARE_PERMISSION_KEYS as readonly string[]).includes(key)) {
      return null;
    }
    if (typeof raw !== 'boolean') return null;
    result[key as SharePermissionKey] = raw;
  }
  return result;
}

/**
 * Чтение `permissions` с диска. В отличие от запроса здесь нет права
 * отвергнуть запись: битое поле не должно превращать ссылку в нерабочую,
 * поэтому каждый ключ чинится отдельно, а отсутствующий объект означает
 * старую запись — «всё разрешено».
 */
export function normalizeSharePermissions(value: unknown): SharePermissions {
  if (!isRecord(value)) return { ...DEFAULT_SHARE_PERMISSIONS };

  const result: SharePermissions = { ...DEFAULT_SHARE_PERMISSIONS };
  for (const key of SHARE_PERMISSION_KEYS) {
    if (typeof value[key] === 'boolean') result[key] = value[key];
  }
  return result;
}

/** Равенство наборов: диалог показывает «Сохранить» только при изменении. */
export function sharePermissionsEqual(
  left: SharePermissions,
  right: SharePermissions,
): boolean {
  return SHARE_PERMISSION_KEYS.every((key) => left[key] === right[key]);
}
