/**
 * ─── LANDMARK: UI ROUTES ────────────────────────────────────────────────────
 * Адреса страниц, на которые ссылается больше одного места. Лист персонажа
 * живёт в `/character/<id>`: отдельное пространство имён не перехватывает
 * любые односегментные пути (раньше `[id]` стоял в корне) и оставляет место
 * для вложенных маршрутов и будущего списка.
 *
 * Собирать URL через функцию, а не шаблонной строкой по месту: переезд
 * маршрута должен быть правкой одной константы, а не поиском по всему `src`.
 */

export const CHARACTERS_ROUTE = '/character';
export const SHARE_ROUTE = '/share';
export const TABLES_ROUTE = '/tables';
export const JOIN_ROUTE = '/join';

/** URL листа персонажа по его id. */
export function characterPath(characterId: string): string {
  return `${CHARACTERS_ROUTE}/${encodeURIComponent(characterId)}`;
}

/** Список столов. */
export function tablesPath(): string {
  return TABLES_ROUTE;
}

/** Мастер создания стола. */
export function newTablePath(): string {
  return `${TABLES_ROUTE}/new`;
}

/** Стол мастера/игрока. */
export function tablePath(tableId: string): string {
  return `${TABLES_ROUTE}/${encodeURIComponent(tableId)}`;
}

/** Read-only лист внутри стола: участник + его лист. */
export function tableCharacterPath(
  tableId: string,
  memberId: string,
  characterId: string,
): string {
  return `${tablePath(tableId)}/character/${encodeURIComponent(memberId)}/${encodeURIComponent(characterId)}`;
}

/**
 * Подтверждение вступления по коду. Код нормализуется так же, как на сервере:
 * регистр, пробелы и дефисы не важны, поэтому ссылка не плодит вариантов.
 */
export function joinPath(code: string): string {
  const normalized = code.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  return `${JOIN_ROUTE}/${encodeURIComponent(normalized)}`;
}

/** URL гостевой ссылки по токену; id листа в адрес не попадает. */
export function sharePath(token: string): string {
  return `${SHARE_ROUTE}/${encodeURIComponent(token)}`;
}

/** URL истории изменений листа. */
export function historyPath(characterId: string): string {
  return `${characterPath(characterId)}/history`;
}

/**
 * Родительская страница для холодного входа (прямой URL, новая вкладка, F5):
 * `/new/manual` → `/new`, `/character/<id>/history` → `/character/<id>`.
 * В тёплом сценарии возврат идёт по истории браузера, а не по этой таблице.
 *
 * Возвращает `null`, если родителя нет или он не является страницей: у
 * `/share/<token>`, `/character/<id>` и корневых маршрутов его нет — «назад»
 * не должна вести на 404 или на экран, которого не было. Вкладки админки
 * сюда не входят: это равноправные разделы, и на первом экране любого из них
 * стрелки быть не должно — навигация по разделу уже есть в самих вкладках.
 * Таблица явная, а не «отрезать последний сегмент»: у `/share/token` такого
 * родителя не существует.
 */
export function parentRoute(pathname: string): string | null {
  const segments = pathname.split('/').filter(Boolean);
  const [first, second, third] = segments;

  if (segments.length === 2) {
    if (first === 'new') return '/new';
    if (first === 'tables') return TABLES_ROUTE;
    return null;
  }

  if (segments.length === 3 && first === 'character' && third === 'history') {
    return `${CHARACTERS_ROUTE}/${second}`;
  }

  if (
    segments.length === 3 &&
    first === 'tables' &&
    (third === 'run' || third === 'gm')
  ) {
    return tablePath(second);
  }

  if (segments.length === 5 && first === 'tables' && third === 'character') {
    return tablePath(second);
  }

  return null;
}

/** Текущий путь вкладки (`pathname` + `search`) — для возврата после входа. */
export function currentPathname(): string | null {
  if (typeof window === 'undefined') return null;
  return `${window.location.pathname}${window.location.search}`;
}

/**
 * Куда после входа возвращаться бессмысленно:
 * - `/login` — петля;
 * - `/new` — мастер создания; форма живёт в состоянии страницы и после
 *   перехода на вход пуста, а черновик гостя ждёт в sessionStorage и
 *   показывается на дашборде;
 * - `/demo` — витрина для гостя, после входа уместнее собственный дашборд.
 */
const NON_RESUMABLE_PATHS = ['/login', '/new', '/demo'];

/**
 * Путь, на который имеет смысл вернуть после входа. Возвращает `null`, если
 * путь не внутренний, небезопасный или ведёт на одноразовую страницу
 * (`NON_RESUMABLE_PATHS`).
 */
export function resumableReturnPath(
  value: string | null | undefined,
): string | null {
  const target = safeInternalPath(value, '');
  if (!target) return null;
  const pathname = target.split('?')[0];
  const blocked = NON_RESUMABLE_PATHS.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  return blocked ? null : target;
}

/**
 * Вход с возвратом: `/login?next=<путь>`. Гость, открывший ссылку на лист,
 * после входа попадает обратно на лист, а не на главную. Небезопасный,
 * ведущий на сам `/login` или на одноразовую страницу путь отбрасывается.
 */
export function loginPath(next?: string | null): string {
  const target = resumableReturnPath(next);
  if (!target) return '/login';
  return `/login?next=${encodeURIComponent(target)}`;
}

/**
 * Безопасный внутренний путь для `?from=`: только один ведущий `/`, без
 * `//host` и обратных слэшей (браузер может нормализовать их в `/`).
 */
export function safeInternalPath(
  value: string | null | undefined,
  fallback = '/',
): string {
  if (!value) return fallback;
  if (!value.startsWith('/') || value.startsWith('//')) return fallback;
  if (value.includes('\\')) return fallback;
  return value;
}
