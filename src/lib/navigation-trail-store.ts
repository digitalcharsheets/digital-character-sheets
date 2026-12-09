'use client';

import { readTrail, recordPlace, writeTrail } from '@/lib/navigation-trail';

/**
 * ─── LANDMARK: NAVIGATION TRAIL STORE ───────────────────────────────────────
 * Трейл — состояние вкладки, а не React-дерева: его читает шапка (кнопка
 * «назад»), пишет наблюдатель маршрута, а сбрасывают вход и выход, которые
 * живут в auth-контексте. Внешний store вместо провайдера снимает вопрос
 * порядка провайдеров и отдаёт снимок через `useSyncExternalStore`.
 *
 * `sessionStorage` выбран осознанно: трейл переживает F5, но не течёт между
 * вкладками и не живёт до следующего утра. Хранятся только href — без имён
 * персонажей и других данных профиля.
 */

interface TrailSnapshot {
  trail: string[];
  /**
   * `false` только до первого клиентского чтения. Шапка по нему решает, можно
   * ли уже показывать стрелку: сервер трейла не знает.
   */
  ready: boolean;
}

const EMPTY_TRAIL: string[] = [];
const SERVER_SNAPSHOT: TrailSnapshot = { trail: EMPTY_TRAIL, ready: false };

let snapshot: TrailSnapshot = SERVER_SNAPSHOT;
let loaded = false;
const listeners = new Set<() => void>();

function storage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    // Приватный режим или заблокированное хранилище: трейл живёт в памяти.
    return null;
  }
}

function notify(): void {
  for (const listener of listeners) listener();
}

export function subscribeToTrail(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Снимок для `useSyncExternalStore`. Первый клиентский вызов читает
 * sessionStorage; дальше объект меняется только записью или сбросом, поэтому
 * ссылка стабильна между рендерами.
 */
export function getTrailSnapshot(): TrailSnapshot {
  if (!loaded && typeof window !== 'undefined') {
    loaded = true;
    snapshot = { trail: readTrail(storage()), ready: true };
  }
  return snapshot;
}

/** На сервере трейла нет: шапка не рисует стрелку до гидратации. */
export function getServerTrailSnapshot(): TrailSnapshot {
  return SERVER_SNAPSHOT;
}

/** Записать текущее место; повторный вызов с тем же href ничего не делает. */
export function recordNavigation(href: string): void {
  const base = getTrailSnapshot().trail;
  const next = recordPlace(base, href);
  if (next === base) return;
  snapshot = { trail: next, ready: true };
  writeTrail(storage(), next);
  notify();
}

/** Сброс при входе, выходе и смене аккаунта: чужая история не наследуется. */
export function resetNavigationTrail(): void {
  loaded = true;
  const hadTrail = snapshot.trail.length > 0;
  snapshot = { trail: EMPTY_TRAIL, ready: true };
  writeTrail(storage(), EMPTY_TRAIL);
  if (hadTrail) notify();
}
