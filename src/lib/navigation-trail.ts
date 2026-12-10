/**
 * ─── LANDMARK: SMART BACK TRAIL ─────────────────────────────────────────────
 * Стрелка «назад» в шапке — не «уровень вверх», а «вернуться туда, откуда
 * пришёл». Решение принимается по трейлу посещений, а не страницей: логотип
 * в шапке уже ведёт на `/`, поэтому кнопка нужна только тогда, когда её цель
 * отличается от `/` и от текущего места.
 *
 * Модуль чистый: без React и без `window`. Хранилище передаётся снаружи,
 * поэтому правила проверяются юнит-тестами на голых массивах.
 */

import { parentRoute } from '@/lib/routes';

const TRAIL_STORAGE_KEY = 'dcs.nav.trail.v1';

/** Двадцати шагов достаточно: для показа нужен только предыдущий. */
const TRAIL_LIMIT = 20;

/**
 * Служебные маршруты не попадают в трейл и не показывают стрелку: после входа
 * возврат на `/login` бессмысленен, а ошибка или обслуживание — не место,
 * куда стоит вести «назад» из следующего экрана.
 */
const SERVICE_PREFIXES = [
  '/login',
  '/reset-password',
  '/verify-email',
  '/maintenance',
  '/error',
] as const;

function isServicePath(pathname: string): boolean {
  return SERVICE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** `pathname` + `search` в одном ключе; hash в место не входит. */
export function toHref(pathname: string, search = ''): string {
  if (!search || search === '?') return pathname;
  return `${pathname}${search.startsWith('?') ? search : `?${search}`}`;
}

/**
 * Параметры экрана стола — состояние вкладки, а не отдельное место: по ним
 * «назад» не должна вести на ту же страницу с другой вкладкой. Поэтому в
 * трейл и в сравнение текущего места они не попадают, хотя URL их хранит
 * (F5 и deep link). `welcome` — тоже состояние экрана, а не адрес.
 */
const TABLE_STATE_PARAMS = ['tab', 'session', 'welcome'] as const;

function isTableScreen(pathname: string): boolean {
  const segments = pathname.split('/').filter(Boolean);
  return (
    segments.length === 2 && segments[0] === 'tables' && segments[1] !== 'new'
  );
}

/** Query без параметров-состояния экрана стола; на прочих страницах — как есть. */
function navigationSearch(pathname: string, search = ''): string {
  if (!isTableScreen(pathname)) return search;
  const raw = search.startsWith('?') ? search.slice(1) : search;
  if (!raw) return '';
  const params = new URLSearchParams(raw);
  for (const key of TABLE_STATE_PARAMS) params.delete(key);
  const rest = params.toString();
  return rest ? `?${rest}` : '';
}

/** Место для трейла и сравнения: адрес страницы без её внутреннего состояния. */
export function navigationPlace(pathname: string, search = ''): string {
  return toHref(pathname, navigationSearch(pathname, search));
}

function pathnameOf(href: string): string {
  const query = href.indexOf('?');
  return query === -1 ? href : href.slice(0, query);
}

/**
 * Один шаг навигации:
 *   • тот же экран — трейл не меняется (повторный рендер, дребезг query);
 *   • возврат ровно на предыдущий пункт — это шаг назад, а не новый визит:
 *     иначе после «назад» кнопка вела бы вперёд;
 *   • всё остальное — новый шаг, хвост ограничен TRAIL_LIMIT.
 */
export function recordPlace(trail: string[], href: string): string[] {
  if (isServicePath(pathnameOf(href))) return trail;

  const last = trail.at(-1);
  if (last === href) return trail;
  if (trail.at(-2) === href) return trail.slice(0, -1);
  return [...trail, href].slice(-TRAIL_LIMIT);
}

/**
 * Разбор сохранённого трейла. Битое хранилище не должно ронять старт: мусор
 * отбрасываем, ключ чистим только при невалидном JSON или не-массиве.
 */
export function readTrail(storage: Storage | null): string[] {
  if (!storage) return [];
  const raw = storage.getItem(TRAIL_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      storage.removeItem(TRAIL_STORAGE_KEY);
      return [];
    }
    return parsed
      .filter(
        (item): item is string =>
          typeof item === 'string' && item.startsWith('/'),
      )
      .slice(-TRAIL_LIMIT);
  } catch {
    storage.removeItem(TRAIL_STORAGE_KEY);
    return [];
  }
}

/** Пустой трейл не храним: ключ не должен переживать выход из аккаунта. */
export function writeTrail(storage: Storage | null, trail: string[]): void {
  if (!storage) return;
  if (trail.length === 0) {
    storage.removeItem(TRAIL_STORAGE_KEY);
    return;
  }
  storage.setItem(TRAIL_STORAGE_KEY, JSON.stringify(trail));
}

/**
 * ─── LANDMARK: SMART BACK RESOLVER ──────────────────────────────────────────
 * Порядок: явная цель страницы → предыдущее место в трейле → родительский
 * маршрут (холодный вход: прямой URL, новая вкладка, F5). Родитель берётся
 * только там, где он существует: `/share/<token>` и `/character/<id>` в него
 * не входят, иначе кнопка вела бы на 404.
 */
export function resolveBackHref({
  trail,
  pathname,
  search = '',
  override,
  allowHome = false,
}: {
  trail: string[];
  pathname: string;
  search?: string;
  /** `false` запрещает кнопку, строка перебивает трейл (например, `?from=`). */
  override?: string | false;
  /**
   * Разрешить целью главную. Обычно стрелка молчит, когда предыдущее место —
   * `/`: цель дублирует логотип. Экрану стола, куда приходят из дашборда, эта
   * цель нужна явно: «назад» в понимании пользователя — вернуться к списку
   * игр, а не искать логотип.
   */
  allowHome?: boolean;
}): string | null {
  if (override === false) return null;

  // Сравниваем места без внутреннего состояния экрана: иначе `?tab=journal`
  // выглядел бы другой страницей, и «назад» вела бы на этот же стол.
  const current = navigationPlace(pathname, search);
  if (override) return override === current ? null : override;

  if (pathname === '/' || isServicePath(pathname)) return null;

  const previous = findPreviousPlace(trail, current);

  // Предыдущее место известно — решаем только по нему. Если это главная,
  // стрелка дублировала бы логотип: молчим, а не проваливаемся к родителю.
  const target =
    previous === undefined
      ? parentRoute(pathname)
      : previous === '/'
        ? allowHome
          ? '/'
          : null
        : previous;

  if (!target || target === current) return null;
  return target;
}

/**
 * Предыдущее место. Если текущая страница уже есть в трейле, берём пункт
 * перед её последним вхождением: в этот момент мы либо стоим на ней, либо
 * только что вернулись на неё, и брать хвост трейла (страницу, с которой
 * ушли) нельзя — стрелка указывала бы вперёд. Если страницы в трейле ещё нет
 * (первый рендер после перехода), предыдущее — последний записанный пункт.
 */
function findPreviousPlace(
  trail: string[],
  current: string,
): string | undefined {
  const index = trail.lastIndexOf(current);
  if (index >= 0) return index > 0 ? trail[index - 1] : undefined;
  return trail.at(-1);
}
