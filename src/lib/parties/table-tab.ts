/**
 * ─── LANDMARK: TABLE TABS ─────────────────────────────────────────────────
 * Вкладки стола живут в адресе (`?tab=`), поэтому разбор значения — чистая
 * функция: страница, тест и ссылка из журнала должны понимать одно и то же
 * «неизвестная вкладка = обзор». Без этого опечатка в deep link показала бы
 * пустой экран вместо обзора.
 *
 * Тип вкладки — здесь, а не в странице: его читают и ростер, и журнал, когда
 * им нужен адрес возврата.
 */

const TABLE_TABS = [
  'overview',
  'characters',
  'notes',
  'handouts',
  'journal',
  'scenes',
  'members',
  'settings',
] as const;

export type TableTab = (typeof TABLE_TABS)[number];

/** Настройки, от которых зависит видимость вкладки у игрока. */
export interface TableTabSettings {
  playersSeeHandouts: boolean;
  playersSeeJournal: boolean;
}

export const DEFAULT_TABLE_TAB: TableTab = 'overview';

function isTableTab(value: unknown): value is TableTab {
  return (
    typeof value === 'string' &&
    (TABLE_TABS as readonly string[]).includes(value)
  );
}

/** Значение из query; всё незнакомое — обзор, а не пустая вкладка. */
export function parseTableTab(value: unknown): TableTab {
  return isTableTab(value) ? value : DEFAULT_TABLE_TAB;
}

/**
 * Вкладки, доступные роли. Заметки мастера и настройки стола игроку не
 * показываются вовсе: вкладки нет в списке, и прямой deep link откатывается
 * на обзор. «Сцены» игроку доступны, но только в read-only виде и только те,
 * что мастер отметил `visibleToPlayers`; сервер отдаёт отдельный allowlist.
 * Видимость раздаток/журнала задаётся настройками партии и проверяется на
 * странице отдельно (та же настройка закрывает API).
 */
function tableTabsForRole(isGm: boolean): readonly TableTab[] {
  return isGm
    ? TABLE_TABS
    : TABLE_TABS.filter((tab) => tab !== 'notes' && tab !== 'settings');
}

/**
 * Вкладка с учётом роли и настроек партии: недоступная вкладка открывает
 * обзор. Единственный вход для страницы — виджет вкладок не должен показывать
 * игроку заметки мастера или настройки, даже если ссылка пришла с
 * `?tab=notes`, а выключенные раздатки/журнал не открываются по deep link.
 */
export function resolveTableTab(
  value: unknown,
  isGm: boolean,
  settings?: TableTabSettings,
): TableTab {
  const tab = isTableTab(value) ? value : DEFAULT_TABLE_TAB;
  if (!tableTabsForRole(isGm).includes(tab)) return DEFAULT_TABLE_TAB;
  if (!settings || isGm) return tab;
  if (tab === 'handouts' && !settings.playersSeeHandouts) {
    return DEFAULT_TABLE_TAB;
  }
  if (tab === 'journal' && !settings.playersSeeJournal) {
    return DEFAULT_TABLE_TAB;
  }
  return tab;
}
