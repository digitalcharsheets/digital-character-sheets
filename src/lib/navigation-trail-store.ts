'use client';

import {
  EMPTY_NAVIGATION_STATE,
  initialState,
  invalidateCurrentPlace as invalidatePlace,
  normalizePlace,
  placeForHref,
  popPlaceAt,
  pushPlaceAt,
  readHistoryIndex,
  readNavigationState,
  replacePlaceAt,
  writeNavigationState,
  type NavigationState,
} from '@/lib/navigation-trail';

/**
 * ─── LANDMARK: NAVIGATION TRAIL STORE ───────────────────────────────────────
 * Стек мест, синхронизированный с историей браузера. Записи `history`
 * получают индекс `dcsIdx`; курсор указывает на текущую. Обёртки истории
 * (`navigation-history-sync.ts`) сообщают store о push/replace/pop, а store
 * отдаёт снимок шапке через `useSyncExternalStore`.
 *
 * `sessionStorage` нужен только для F5: браузер хранит `dcsIdx` в
 * `history.state`, стек — здесь. Оба источника сверяются при старте; при
 * расхождении выбирается безопасный fallback «одна текущая запись».
 *
 * Хранятся только href — без имён персонажей и других данных профиля.
 */

export interface TrailSnapshot {
  state: NavigationState;
  /** Нормализованный `pathname + search` текущей записи. */
  currentHref: string | null;
  /** `false` до первого клиентского чтения: сервер историю не знает. */
  ready: boolean;
}

const EMPTY_SNAPSHOT: TrailSnapshot = {
  state: EMPTY_NAVIGATION_STATE,
  currentHref: null,
  ready: false,
};

let snapshot: TrailSnapshot = EMPTY_SNAPSHOT;
let loaded = false;
const listeners = new Set<() => void>();

function storage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    // Приватный режим или заблокированное хранилище: стек живёт в памяти.
    return null;
  }
}

function origin(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.location.origin;
}

function currentHrefFromWindow(): string | null {
  if (typeof window === 'undefined') return null;
  return normalizePlace(window.location.href, origin());
}

let notificationQueued = false;

/**
 * `history.pushState/replaceState` Next вызывает из `useInsertionEffect`
 * (`HistoryUpdater`). Синхронный вызов подписчиков `useSyncExternalStore`
 * планировал бы обновление React внутри insertion effect, и React пишет
 * «useInsertionEffect must not schedule updates». Снимок обновляем сразу,
 * а уведомление — микрозадачей, уже вне commit-фазы.
 */
function notify(): void {
  if (notificationQueued) return;
  notificationQueued = true;
  queueMicrotask(() => {
    notificationQueued = false;
    for (const listener of listeners) listener();
  });
}

export function subscribeToTrail(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function initSnapshot(): TrailSnapshot {
  const currentHref = currentHrefFromWindow();
  const stored = readNavigationState(storage());
  const historyState =
    typeof window === 'undefined' ? null : window.history.state;
  const index = readHistoryIndex(historyState);

  if (stored && index !== null && index >= 0 && index < stored.places.length) {
    // После F5 и Back/Forward запись браузера помнит свой индекс. Место
    // сверяем с фактическим URL: ошибка/служебный экран могли быть отмечены
    // как не-место, а редирект — изменить адрес без нового шага.
    const places = [...stored.places];
    places[index] = currentHref ? placeForHref(currentHref, origin()) : null;
    return { state: { places, cursor: index }, currentHref, ready: true };
  }

  return {
    state: initialState(currentHref, origin()),
    currentHref,
    ready: true,
  };
}

/**
 * Снимок для `useSyncExternalStore`. Первый клиентский вызов читает
 * sessionStorage и `history.state`; дальше объект меняется только записью,
 * сбросом или переходом по истории.
 */
export function getTrailSnapshot(): TrailSnapshot {
  if (!loaded && typeof window !== 'undefined') {
    loaded = true;
    try {
      // Старый трейл несовместим с новой моделью; ключ удаляем один раз.
      storage()?.removeItem('dcs.nav.trail.v1');
    } catch {
      // Хранилище недоступно — работаем в памяти.
    }
    snapshot = initSnapshot();
    // Первичный снимок тоже сохраняем: иначе до первого push/replace стек
    // существовал бы только в памяти, и внешние проверки/следующий reload до
    // первого перехода видели бы пустое хранилище.
    writeNavigationState(storage(), snapshot.state);
  }
  return snapshot;
}

/** На сервере истории нет: шапка не рисует стрелку до гидратации. */
export function getServerTrailSnapshot(): TrailSnapshot {
  return EMPTY_SNAPSHOT;
}

function update(state: NavigationState, currentHref: string | null): void {
  loaded = true;
  snapshot = { state, currentHref, ready: true };
  writeNavigationState(storage(), state);
  notify();
}

/** Индекс, который получит следующая запись истории. */
export function nextHistoryIndex(kind: 'push' | 'replace'): number {
  const cursor = getTrailSnapshot().state.cursor;
  if (kind === 'replace') return cursor < 0 ? 0 : cursor;
  return cursor < 0 ? 0 : cursor + 1;
}

/** Новая запись истории (pushState). */
export function pushNavigationPlace(href: string, index: number): void {
  const current = getTrailSnapshot();
  const state = pushPlaceAt(current.state, href, index, origin());
  update(state, normalizePlace(href, origin()));
}

/** Замена текущей записи (replaceState, вкладки, слой, redirect). */
export function replaceNavigationPlace(href: string, index: number): void {
  const current = getTrailSnapshot();
  const state = replacePlaceAt(current.state, href, index, origin());
  update(state, normalizePlace(href, origin()));
}

/** Переход по истории браузера (popstate). */
export function popNavigationPlace(href: string, index: number | null): void {
  const current = getTrailSnapshot();
  const state = popPlaceAt(current.state, href, index, origin());
  update(state, normalizePlace(href, origin()));
}

/** Текущий экран — ошибка/недоступность: он не должен становиться целью. */
export function invalidateCurrentPlace(): void {
  const current = getTrailSnapshot();
  const state = invalidatePlace(current.state);
  if (state === current.state) return;
  update(state, current.currentHref);
}

/** Сброс при входе, выходе и смене аккаунта: чужая история не наследуется. */
export function resetNavigationTrail(): void {
  loaded = true;
  snapshot = {
    state: EMPTY_NAVIGATION_STATE,
    currentHref: currentHrefFromWindow(),
    ready: true,
  };
  writeNavigationState(storage(), EMPTY_NAVIGATION_STATE);
  notify();
}
