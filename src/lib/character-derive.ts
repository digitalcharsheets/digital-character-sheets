import { getGamePlugin } from '@/games/registry';

/**
 * ─── LANDMARK: SERVER DERIVE ───────────────────────────────────────────────
 * Авторитетность сервера для производных значений: документ, попавший в
 * файл, обязан быть согласован сам с собой, независимо от того, какой клиент
 * его прислал.
 *
 * Пересчёт управляется флагом `DCS_SERVER_DERIVE`: по умолчанию включён;
 * `0`/`false` — аварийный тормоз, а не рабочий режим.
 */

/** Имя переменной окружения, включающей пересчёт при записи. */
export const SERVER_DERIVE_FLAG = 'DCS_SERVER_DERIVE';

/**
 * Включён ли пересчёт. По умолчанию включён: согласованность сохранённого
 * листа — норма, а не опция. Выключают явно — `0`/`false` (аварийный тормоз);
 * `1`/`true` — то же, что и умолчание, для читаемости конфигурации.
 */
export function isServerDeriveEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  const value = env[SERVER_DERIVE_FLAG];
  return value !== '0' && value !== 'false';
}

/**
 * Один сценарий `derive`: флаг сервера, редакция, плагин и (для `heal`)
 * порог версии схемы. Чистая функция: только копия документа.
 */
function deriveWithPlugin(
  character: Readonly<Record<string, unknown>>,
  options: {
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly beforeVersion?: number;
  } = {},
): Record<string, unknown> {
  if (!isServerDeriveEnabled(options.env)) return { ...character };

  const systemId =
    typeof character.systemId === 'string' ? character.systemId : undefined;
  const plugin = systemId ? getGamePlugin(systemId) : undefined;
  if (!plugin?.derive) return { ...character };

  // `heal` догоняет только старые документы; свежие не пересчитываются.
  if (
    options.beforeVersion !== undefined &&
    options.beforeVersion >= plugin.manifest.schemaVersion
  ) {
    return { ...character };
  }

  return plugin.derive(character) as Record<string, unknown>;
}

/**
 * Применить `derive` плагина к документу листа.
 *
 * Чистая обёртка: не пишет на диск и не знает, куда документ пойдёт дальше —
 * решение о записи принимает вызывающий код под `withDataLock`.
 *
 * @returns копию с пересчитанными полями либо исходный документ, если у
 *   редакции нет `derive` или пересчёт выключен.
 */
export function applyCharacterDerive(
  character: Readonly<Record<string, unknown>>,
  options: {
    readonly env?: Readonly<Record<string, string | undefined>>;
  } = {},
): Record<string, unknown> {
  return deriveWithPlugin(character, options);
}

/**
 * Пересчитать производные у листа, чья версия схемы ниже текущей.
 *
 * Порог по версии оставляет свежий документ нетронутым: чтение листа не
 * должно менять актуальные данные. Старые версии в рантайме не читаются
 * (их переводит офлайн-скрипт до запуска, preflight не пускает сервер),
 * поэтому пересчёт текущей версии при старте делает `applyCharacterDerive`.
 *
 * @param beforeVersion версия схемы в файле до нормализации (0 — нет поля).
 */
export function healCharacterDerive(
  character: Readonly<Record<string, unknown>>,
  beforeVersion: number,
  options: {
    readonly env?: Readonly<Record<string, string | undefined>>;
  } = {},
): Record<string, unknown> {
  return deriveWithPlugin(character, { ...options, beforeVersion });
}
