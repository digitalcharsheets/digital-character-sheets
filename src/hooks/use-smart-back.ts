'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';

import {
  findPreviousIndex,
  normalizePlace,
  previousValidIndex,
  resolveBackTarget,
} from '@/lib/navigation-trail';
import {
  getServerTrailSnapshot,
  getTrailSnapshot,
  invalidateCurrentPlace,
  subscribeToTrail,
} from '@/lib/navigation-trail-store';

function windowOrigin(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.location.origin;
}

/**
 * ─── LANDMARK: SMART_BACK_HOOK ──────────────────────────────────────────────
 * Куда ведёт стрелка «назад» в шапке. В тёплом сценарии цель — предыдущее
 * место в истории браузера (так стрелка совпадает с browser Back); на
 * холодном входе — `override` (например, `?from=` на `/settings`) или
 * родительский маршрут.
 *
 * Пока история не прочитана на клиенте, возвращаем `null`: сервер не знает
 * историю, и стрелка не должна мигнуть неверной целью.
 */
export function useSmartBack(override?: string | false): string | null {
  const snapshot = useSyncExternalStore(
    subscribeToTrail,
    getTrailSnapshot,
    getServerTrailSnapshot,
  );

  if (!snapshot.ready || !snapshot.currentHref) return null;

  const target = resolveBackTarget({
    state: snapshot.state,
    currentHref: snapshot.currentHref,
    override,
    origin: windowOrigin(),
  });
  return target?.href ?? null;
}

export interface BackNavigation {
  /** Есть ли предыдущее место в истории приложения. */
  canGoBack: boolean;
  /**
   * Вернуться к цели: если она уже есть среди предыдущих записей — шаг по
   * истории (восстанавливает вкладку/слой), иначе заменить текущую запись,
   * чтобы не появилась стрелка «вперёд».
   */
  navigateBackTo: (href: string) => void;
  /** Шаг к предыдущему валидному месту; при его отсутствии — на дашборд. */
  goToPrevious: () => void;
}

/** Действия «назад» для шапки, контентных кнопок и экранов ошибок. */
export function useBackNavigation(): BackNavigation {
  const router = useRouter();
  const snapshot = useSyncExternalStore(
    subscribeToTrail,
    getTrailSnapshot,
    getServerTrailSnapshot,
  );

  const navigateBackTo = useCallback(
    (href: string) => {
      const current = getTrailSnapshot();
      const target = normalizePlace(href, windowOrigin());
      if (!target) return;
      const index = findPreviousIndex(current.state, target, windowOrigin());
      if (index !== null) {
        const delta = index - current.state.cursor;
        if (delta !== 0) window.history.go(delta);
        return;
      }
      router.replace(target);
    },
    [router],
  );

  const goToPrevious = useCallback(() => {
    const current = getTrailSnapshot();
    const index = previousValidIndex(current.state);
    if (index === null) {
      router.replace('/');
      return;
    }
    const delta = index - current.state.cursor;
    if (delta !== 0) window.history.go(delta);
  }, [router]);

  return {
    canGoBack: snapshot.ready && previousValidIndex(snapshot.state) !== null,
    navigateBackTo,
    goToPrevious,
  };
}

/**
 * Помечает текущую запись как не-место: 404, ошибка рендера и экран
 * недоступности не должны становиться целью «назад». Повторный вызов
 * безопасен; эффект не зацикливается, потому что зависит от адреса/курсора.
 */
export function useInvalidateCurrentPlace(): void {
  const snapshot = useSyncExternalStore(
    subscribeToTrail,
    getTrailSnapshot,
    getServerTrailSnapshot,
  );
  const href = snapshot.currentHref;
  const cursor = snapshot.state.cursor;

  useEffect(() => {
    invalidateCurrentPlace();
  }, [href, cursor]);
}
