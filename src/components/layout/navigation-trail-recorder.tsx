'use client';

import { useEffect } from 'react';

import { installNavigationHistorySync } from '@/lib/navigation-history-sync';

/**
 * ─── LANDMARK: NAVIGATION_TRAIL_RECORDER ────────────────────────────────────
 * Точка установки синхронизации истории. Живёт в корневом layout: страницы
 * перемонтируются, а слушатель push/replace/pop — нет.
 *
 * `setTimeout(0)` нужен, чтобы установка прошла ПОСЛЕ того, как Next смонтирует
 * свой патч `history.pushState/replaceState` (он ставится в эффекте AppRouter).
 * Иначе Next перезаписал бы наши обёртки и переходы остались бы без индексов.
 */
export function NavigationTrailRecorder() {
  useEffect(() => {
    let cancelled = false;
    let cleanup: (() => void) | null = null;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      cleanup = installNavigationHistorySync();
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      cleanup?.();
    };
  }, []);

  return null;
}
