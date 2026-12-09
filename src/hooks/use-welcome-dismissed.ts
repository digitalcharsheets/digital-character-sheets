// src/hooks/use-welcome-dismissed.ts
'use client';

import { useCallback, useSyncExternalStore } from 'react';

/**
 * ─── LANDMARK: WELCOME DISMISSED ────────────────────────────────────────────
 * Флаг «экран первого входа закрыт вручную». Хранится в localStorage и читается
 * через `useSyncExternalStore`, а не эффектом: на сервере localStorage нет,
 * другой снимок дал бы расхождение гидратации, а `setState` внутри эффекта —
 * лишний каскадный рендер.
 *
 * Событие `storage` обновляет флаг в соседних вкладках: иначе после закрытия
 * экрана в одной вкладке вторая продолжала бы его показывать.
 */
const WELCOME_DISMISSED_KEY = 'welcome-dismissed';

let cached: boolean | null = null;
const listeners = new Set<() => void>();

function readStored(): boolean {
  try {
    return localStorage.getItem(WELCOME_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function getSnapshot(): boolean {
  if (cached === null) cached = readStored();
  return cached;
}

function getServerSnapshot(): boolean {
  return false;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = () => {
    cached = null;
    listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useWelcomeDismissed(): [boolean, () => void] {
  const dismissed = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  const dismiss = useCallback(() => {
    cached = true;
    try {
      localStorage.setItem(WELCOME_DISMISSED_KEY, '1');
    } catch {
      /* localStorage недоступен — экран вернётся в следующий раз */
    }
    listeners.forEach((listener) => listener());
  }, []);

  return [dismissed, dismiss];
}
