/**
 * ─── LANDMARK: SMART BACK TRAIL ─────────────────────────────────────────────
 * Модель возврата «назад»: не список посещённых страниц, а стек мест,
 * синхронизированный с записями истории браузера. Курсор указывает на
 * текущую запись; `dcsIdx` в `history.state` связывает запись браузера с
 * элементом стека. Поэтому стрелка «назад» и браузерная кнопка «назад»
 * всегда видят одну и ту же предыдущую страницу.
 *
 * Модуль чистый: без React, `window` и `history`. Хранилище и обёртки
 * истории передаются снаружи, поэтому правила проверяются юнит-тестами на
 * голых массивах.
 */

import { parentRoute } from '@/lib/routes';

/** Версия ключа: старый трейл `dcs.nav.trail.v1` не читается. */
const NAVIGATION_STORAGE_KEY = 'dcs.nav.places.v2';
/** Ключ индекса записи в `history.state`; не пересекается с полями Next. */
const HISTORY_INDEX_KEY = 'dcsIdx';
/** Предел стека: защищает sessionStorage от бесконечного роста. */
const MAX_PLACES = 200;

const PLACE_ORIGIN = 'http://dcs.invalid';

/**
 * Маршруты, которые не являются местом возврата: служебные, ошибки и
 * киоск-экран. `/join` и `/docs` сюда намеренно не входят: это обычные
 * страницы, на которые можно вернуться.
 */
const NON_PLACE_PREFIXES = [
  '/login',
  '/reset-password',
  '/verify-email',
  '/maintenance',
  '/error',
  '/display',
] as const;

function isNonPlacePath(pathname: string): boolean {
  return NON_PLACE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Нормализовать адрес в место: `pathname + search`, без hash и origin.
 * Принимает относительный путь или абсолютный URL того же origin (если
 * `origin` передан). Внешние адреса, `//host`, обратные слэши и не-HTTP
 * схемы отбрасываются.
 */
export function normalizePlace(value: string, origin?: string): string | null {
  if (typeof value !== 'string' || value === '') return null;

  let url: URL;
  try {
    if (value.startsWith('/')) {
      if (value.startsWith('//') || value.includes('\\')) return null;
      url = new URL(value, PLACE_ORIGIN);
    } else {
      if (!origin) return null;
      url = new URL(value, origin);
      if (url.origin !== origin) return null;
    }
  } catch {
    return null;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.origin !== PLACE_ORIGIN && url.origin !== origin) return null;
  return `${url.pathname}${url.search}`;
}

function pathnameOf(href: string): string {
  const query = href.indexOf('?');
  return query === -1 ? href : href.slice(0, query);
}

/** Место, достойное быть целью возврата, или `null` для служебного экрана. */
export function placeForHref(href: string, origin?: string): string | null {
  const place = normalizePlace(href, origin);
  if (!place || isNonPlacePath(pathnameOf(place))) return null;
  return place;
}

/** Можно ли записывать этот путь в стек мест. */
function isRecordablePath(pathname: string): boolean {
  return !isNonPlacePath(pathname);
}

export interface NavigationState {
  /** Нормализованные места; `null` — запись истории, не являющаяся местом. */
  readonly places: ReadonlyArray<string | null>;
  /** Индекс текущей записи; `-1` — после сброса до следующей навигации. */
  readonly cursor: number;
}

export const EMPTY_NAVIGATION_STATE: NavigationState = {
  places: [],
  cursor: -1,
};

export interface BackTarget {
  href: string;
  /**
   * `history` — цель уже есть среди предыдущих записей, клик делает шаг по
   * истории; `replace` — холодный родитель/override, текущая запись
   * заменяется, чтобы не появилась стрелка «вперёд».
   */
  kind: 'history' | 'replace';
  /** Индекс цели в стеке для `kind: 'history'`. */
  index?: number;
}

/** Умещается ли индекс в стек. */
function isValidCursor(state: NavigationState, index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < state.places.length;
}

/** Начальное состояние для холодного входа: одна текущая запись. */
export function initialState(
  href: string | null | undefined,
  origin?: string,
): NavigationState {
  const place = href ? placeForHref(href, origin) : null;
  if (!place) return EMPTY_NAVIGATION_STATE;
  return { places: [place], cursor: 0 };
}

/**
 * Новая запись истории. Хвост после курсора отбрасывается: как и в браузере,
 * новый переход из середины истории стирает «вперёд».
 */
export function pushPlaceAt(
  state: NavigationState,
  href: string | null | undefined,
  index: number,
  origin?: string,
): NavigationState {
  const place = href ? placeForHref(href, origin) : null;
  const safeIndex = Math.max(0, index);
  const places = state.places.slice(0, safeIndex);
  while (places.length < safeIndex) places.push(null);
  places[safeIndex] = place;
  return trimState({ places, cursor: safeIndex });
}

/** Замена текущей записи (вкладка, слой, redirect, чистка query). */
export function replacePlaceAt(
  state: NavigationState,
  href: string | null | undefined,
  index: number,
  origin?: string,
): NavigationState {
  const place = href ? placeForHref(href, origin) : null;
  const safeIndex = Math.max(0, index);
  if (state.cursor < 0 || state.places.length === 0) {
    return { places: [place], cursor: 0 };
  }
  const places = [...state.places];
  while (places.length <= safeIndex) places.push(null);
  places[safeIndex] = place;
  return trimState({ places, cursor: safeIndex });
}

/**
 * Переход по истории (browser Back/Forward). Место восстанавливается из
 * фактического URL: запись могла быть служебной (тогда `null`), ошибкой
 * (страница сама инвалидирует её) или обычной страницей.
 */
export function popPlaceAt(
  state: NavigationState,
  href: string | null | undefined,
  index: number | null,
  origin?: string,
): NavigationState {
  const place = href ? placeForHref(href, origin) : null;
  if (index !== null && isValidCursor(state, index)) {
    const places = [...state.places];
    places[index] = place;
    return { places, cursor: index };
  }
  return { places: [place], cursor: 0 };
}

/** Текущую запись нельзя считать местом (404, ошибка, недоступность). */
export function invalidateCurrentPlace(
  state: NavigationState,
): NavigationState {
  if (!isValidCursor(state, state.cursor)) return state;
  if (state.places[state.cursor] === null) return state;
  const places = [...state.places];
  places[state.cursor] = null;
  return { places, cursor: state.cursor };
}

/** Предыдущее валидное место (ближайшее слева от курсора). */
export function previousValidIndex(state: NavigationState): number | null {
  return previousValidIndexFrom(state, state.cursor - 1);
}

function previousValidIndexFrom(
  state: NavigationState,
  from: number,
): number | null {
  for (
    let index = Math.min(from, state.places.length - 1);
    index >= 0;
    index -= 1
  ) {
    if (state.places[index] !== null) return index;
  }
  return null;
}

/**
 * Индекс предыдущего места, равного цели. Сначала ищем точное совпадение
 * (pathname+search), затем — если у цели нет query — ближайшее предыдущее
 * место с тем же pathname: так «Back to table» с read-only листа возвращает
 * вкладку, с которой лист открыли.
 */
export function findPreviousIndex(
  state: NavigationState,
  href: string | null | undefined,
  origin?: string,
): number | null {
  const target = href ? normalizePlace(href, origin) : null;
  if (!target) return null;

  for (let index = state.cursor - 1; index >= 0; index -= 1) {
    if (state.places[index] === target) return index;
  }

  if (!target.includes('?') && state.cursor > 0) {
    const current = state.places[state.cursor];
    // Если текущая страница — тот же pathname (например, /tables?archived=1),
    // «Back to active tables» не должен уводить в archived-вариант по истории:
    // здесь цель — конкретный /tables, а не «та же страница с другим query».
    const samePathnameAsCurrent =
      current !== null && pathnameOf(current) === pathnameOf(target);
    if (!samePathnameAsCurrent) {
      const previous = previousValidIndex(state);
      if (previous !== null) {
        const place = state.places[previous];
        if (place && pathnameOf(place) === pathnameOf(target)) return previous;
      }
    }
  }

  return null;
}

/**
 * ─── LANDMARK: SMART BACK RESOLVER ──────────────────────────────────────────
 * Порядок: явный запрет → главная/служебный экран → предыдущее место из
 * истории → холодный fallback (`override` или `parentRoute`).
 *
 * В тёплом сценарии `override` не используется: стрелка обязана совпадать с
 * browser Back; явная цель (`?from=`) нужна только на холодном входе.
 */
export function resolveBackTarget({
  state,
  currentHref,
  override,
  origin,
}: {
  state: NavigationState;
  currentHref: string | null | undefined;
  /** `false` запрещает кнопку, строка — холодный fallback. */
  override?: string | false;
  origin?: string;
}): BackTarget | null {
  if (override === false) return null;

  const current = currentHref ? normalizePlace(currentHref, origin) : null;
  if (!current) return null;

  const pathname = pathnameOf(current);
  if (pathname === '/' || isNonPlacePath(pathname)) return null;
  if (state.cursor < 0) return null;

  const previous = previousValidIndex(state);
  if (previous !== null) {
    const target = state.places[previous];
    if (!target || target === current) return null;
    return { href: target, kind: 'history', index: previous };
  }

  const explicit = override ? normalizePlace(override, origin) : null;
  const cold =
    explicit && isRecordablePath(pathnameOf(explicit))
      ? explicit
      : parentRoute(pathname);

  if (!cold || cold === current) return null;
  return { href: cold, kind: 'replace' };
}

/** Прочитать `dcsIdx` из `history.state` (или события popstate). */
export function readHistoryIndex(value: unknown): number | null {
  if (typeof value !== 'object' || value === null) return null;
  const index = (value as Record<string, unknown>)[HISTORY_INDEX_KEY];
  return typeof index === 'number' && Number.isInteger(index) ? index : null;
}

/** Добавить `dcsIdx` в состояние истории, сохранив поля Next и сцены. */
export function withHistoryIndex(
  value: unknown,
  index: number,
): Record<string, unknown> {
  const base =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return { ...base, [HISTORY_INDEX_KEY]: index };
}

/**
 * Прочитать стек из sessionStorage. Битое хранилище не должно ронять старт:
 * мусор отбрасываем, ключ чистим только при невалидном JSON или форме.
 */
export function readNavigationState(
  storage: Storage | null,
): NavigationState | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(NAVIGATION_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      storage.removeItem(NAVIGATION_STORAGE_KEY);
      return null;
    }
    const record = parsed as Record<string, unknown>;
    const placesRaw = record.places;
    const cursor = record.cursor;
    if (
      !Array.isArray(placesRaw) ||
      typeof cursor !== 'number' ||
      !Number.isInteger(cursor) ||
      cursor < -1 ||
      cursor >= placesRaw.length
    ) {
      storage.removeItem(NAVIGATION_STORAGE_KEY);
      return null;
    }
    const places = placesRaw.map((item): string | null => {
      if (item === null) return null;
      return typeof item === 'string' ? placeForHref(item) : null;
    });
    if (places.length === 0) return null;
    return trimState({ places, cursor });
  } catch {
    try {
      storage.removeItem(NAVIGATION_STORAGE_KEY);
    } catch {
      // Хранилище недоступно и на запись — работаем без него.
    }
    return null;
  }
}

/** Сохранить стек; пустой стек удаляет ключ. */
export function writeNavigationState(
  storage: Storage | null,
  state: NavigationState,
): void {
  if (!storage) return;
  try {
    if (state.places.length === 0 || state.cursor < 0) {
      storage.removeItem(NAVIGATION_STORAGE_KEY);
      return;
    }
    storage.setItem(
      NAVIGATION_STORAGE_KEY,
      JSON.stringify({ v: 2, places: state.places, cursor: state.cursor }),
    );
  } catch {
    // Квота/приватный режим: стек живёт в памяти до перезагрузки.
  }
}

/** Обрезать слишком длинный стек; старые записи истории уйдут в fallback. */
function trimState(state: NavigationState): NavigationState {
  if (state.places.length <= MAX_PLACES) return state;
  const drop = state.places.length - MAX_PLACES;
  return {
    places: state.places.slice(drop),
    cursor: Math.max(0, state.cursor - drop),
  };
}
