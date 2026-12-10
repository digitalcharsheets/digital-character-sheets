'use client';

import { useSyncExternalStore } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

import { resolveBackHref } from '@/lib/navigation-trail';
import {
  getServerTrailSnapshot,
  getTrailSnapshot,
  subscribeToTrail,
} from '@/lib/navigation-trail-store';

/**
 * ─── LANDMARK: SMART_BACK_HOOK ──────────────────────────────────────────────
 * Куда ведёт стрелка «назад» в шапке. Страница не решает это сама: цель
 * выводится из трейла вкладки, а `override` остаётся для явных случаев вроде
 * `?from=` на `/settings`.
 *
 * Пока трейл не прочитан на клиенте, возвращаем `null`: сервер не знает
 * историю и отдал бы «родителя», а после гидратации стрелка могла бы
 * исчезнуть. Лучше появиться позже, чем мигнуть неверной целью.
 *
 * `allowHome` — редкое исключение для экрана стола: из дашборда стрелка ведёт
 * на главную, хотя обычно её там прячут (логотип уже ведёт домой).
 */
export function useSmartBack(
  override?: string | false,
  options: { allowHome?: boolean } = {},
): string | null {
  const { trail, ready } = useSyncExternalStore(
    subscribeToTrail,
    getTrailSnapshot,
    getServerTrailSnapshot,
  );
  const pathname = usePathname();
  const search = useSearchParams().toString();

  if (!ready) return null;

  return resolveBackHref({
    trail,
    pathname,
    search,
    override,
    allowHome: options.allowHome,
  });
}
