'use client';

import {
  normalizePlace,
  readHistoryIndex,
  withHistoryIndex,
} from '@/lib/navigation-trail';
import {
  getTrailSnapshot,
  nextHistoryIndex,
  popNavigationPlace,
  pushNavigationPlace,
  replaceNavigationPlace,
} from '@/lib/navigation-trail-store';

/**
 * ─── LANDMARK: NAVIGATION HISTORY SYNC ──────────────────────────────────────
 * Единственное место, где приложение слушает историю браузера. Next сам
 * патчит `history.pushState/replaceState`, чтобы внешние вызовы обновляли
 * `usePathname`/`useSearchParams`; мы оборачиваем эти функции ПОСЛЕ патча
 * Next и добавляем в состояние записи индекс `dcsIdx`, синхронизируя стек
 * мест с браузерной историей.
 *
 * Важно: `pushState` всегда означает новую запись (место), `replaceState` —
 * замену текущей (вкладка, слой, redirect, чистка query), `popstate` — шаг по
 * истории. Это верно и для вызовов Next, и для ручных вызовов из сцен/столов/
 * архива, поэтому не нужно угадывать «Next это или не Next».
 */

let installed = false;
let cleanup: (() => void) | null = null;

type HistoryState = Record<string, unknown> | null;
type PushStateFn = (
  data: unknown,
  unused: string,
  url?: string | URL | null,
) => void;

function resolveHref(win: Window, url?: string | URL | null): string {
  try {
    return new URL(url == null ? win.location.href : url, win.location.href)
      .href;
  } catch {
    return win.location.href;
  }
}

/**
 * Установить синхронизацию. Возвращает функцию отписки; повторный вызов
 * идемпотентен. Устанавливать нужно после того, как Next смонтировал свой
 * патч истории (в root layout это делает `NavigationTrailRecorder` через
 * `setTimeout(0)`).
 */
export function installNavigationHistorySync(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  if (installed) return cleanup ?? (() => undefined);

  const win = window;
  const history = win.history;
  const originalPush = history.pushState;
  const originalReplace = history.replaceState;
  let active = true;

  /**
   * Записать индекс в текущую запись. Обычно индекс уже пришёл в `data`;
   * страховка нужна, если патч Next переписал state или при первичной
   * привязке после F5/холодного входа.
   */
  const ensureIndex = (index: number): void => {
    if (!active) return;
    if (readHistoryIndex(history.state) === index) return;
    try {
      originalReplace.call(history, withHistoryIndex(history.state, index), '');
    } catch {
      // История недоступна (Sandbox/приватный режим): работаем без индекса.
    }
  };

  const applyTransition = (
    kind: 'push' | 'replace',
    data: unknown,
    unused: string,
    url?: string | URL | null,
  ): void => {
    const index = nextHistoryIndex(kind);
    const nextHref = resolveHref(win, url);
    const augmented = withHistoryIndex(data, index) as HistoryState;

    if (kind === 'push') {
      originalPush.call(history, augmented, unused, url);
    } else {
      originalReplace.call(history, augmented, unused, url);
    }
    if (!active) return;

    // Патч Next мог заменить объект состояния (copyNextJsInternalHistoryState);
    // тогда индекс восстанавливаем поверх него.
    if (readHistoryIndex(history.state) !== index) ensureIndex(index);

    if (kind === 'push') pushNavigationPlace(nextHref, index);
    else replaceNavigationPlace(nextHref, index);
  };

  const patchedPush = function pushState(
    data: unknown,
    unused: string,
    url?: string | URL | null,
  ): void {
    applyTransition('push', data, unused, url);
  } as PushStateFn;

  const patchedReplace = function replaceState(
    data: unknown,
    unused: string,
    url?: string | URL | null,
  ): void {
    applyTransition('replace', data, unused, url);
  } as PushStateFn;

  history.pushState = patchedPush as typeof history.pushState;
  history.replaceState = patchedReplace as typeof history.replaceState;

  const onPopState = (event: PopStateEvent): void => {
    if (!active) return;
    const href = win.location.href;
    // Уход на чужой origin: приложение размонтируется, стек не трогаем.
    if (!normalizePlace(href, win.location.origin)) return;
    const raw = readHistoryIndex(event.state ?? history.state);
    popNavigationPlace(href, raw);
    const cursor = getTrailSnapshot().state.cursor;
    if (readHistoryIndex(event.state ?? history.state) !== cursor) {
      ensureIndex(cursor);
    }
  };

  win.addEventListener('popstate', onPopState);

  // Первичная привязка текущей записи к индексу стека. Если до установки
  // обёрток страница успела сделать router.replace (guard, canonicalization),
  // адрес уже другой — сверяем стек с фактическим URL и обновляем запись.
  const initial = getTrailSnapshot();
  const actualHref = normalizePlace(win.location.href, win.location.origin);
  if (actualHref && actualHref !== initial.currentHref) {
    replaceNavigationPlace(
      win.location.href,
      initial.state.cursor >= 0 ? initial.state.cursor : 0,
    );
  }
  const synced = getTrailSnapshot();
  ensureIndex(synced.state.cursor >= 0 ? synced.state.cursor : 0);

  installed = true;
  cleanup = () => {
    active = false;
    win.removeEventListener('popstate', onPopState);
    if (history.pushState === patchedPush) history.pushState = originalPush;
    if (history.replaceState === patchedReplace) {
      history.replaceState = originalReplace;
    }
    installed = false;
    cleanup = null;
  };
  return cleanup;
}
