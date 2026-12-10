'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

import { navigationPlace } from '@/lib/navigation-trail';
import { recordNavigation } from '@/lib/navigation-trail-store';

/**
 * ─── LANDMARK: NAVIGATION_TRAIL_RECORDER ────────────────────────────────────
 * Единственное место, где трейл пополняется. Живёт в корневом layout: шапка
 * перемонтируется на каждой странице, а наблюдатель маршрута — нет, поэтому
 * история не теряет шаг между страницами.
 *
 * Query входит в место: `?tab=security` — это отдельный экран, как и вкладки
 * админки (их различает pathname). Hash не входит — якоря внутри страницы
 * шагом навигации не считаются. Внутреннее состояние экрана стола (`tab`,
 * `session`, `welcome`) местом не считается: иначе переключение вкладки
 * добавляло бы шаг и «назад» вела бы на ту же страницу.
 */
export function NavigationTrailRecorder() {
  const pathname = usePathname();
  const search = useSearchParams().toString();

  useEffect(() => {
    recordNavigation(navigationPlace(pathname, search));
  }, [pathname, search]);

  return null;
}
