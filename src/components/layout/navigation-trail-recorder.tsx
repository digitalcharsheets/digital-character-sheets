'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

import { toHref } from '@/lib/navigation-trail';
import { recordNavigation } from '@/lib/navigation-trail-store';

/**
 * ─── LANDMARK: NAVIGATION_TRAIL_RECORDER ────────────────────────────────────
 * Единственное место, где трейл пополняется. Живёт в корневом layout: шапка
 * перемонтируется на каждой странице, а наблюдатель маршрута — нет, поэтому
 * история не теряет шаг между страницами.
 *
 * Query входит в место: `?tab=security` — это отдельный экран, как и вкладки
 * админки (их различает pathname). Hash не входит — якоря внутри страницы
 * шагом навигации не считаются.
 */
export function NavigationTrailRecorder() {
  const pathname = usePathname();
  const search = useSearchParams().toString();

  useEffect(() => {
    recordNavigation(toHref(pathname, search));
  }, [pathname, search]);

  return null;
}
