'use client';

import {
  usePartyResource,
  type PartyResource,
} from '@/hooks/use-party-resource';

/**
 * ─── LANDMARK: TABLE RESOURCE ─────────────────────────────────────────────
 * Единственный контракт данных для панелей стола: типизированные
 * `data/loading/error`, стабильный `reload` и общий с `usePartyPolling` опрос
 * с ETag и паузой в фоне.
 *
 * Панели не должны знать про `usePartyPolling` и не должны заводить свой
 * `fetch` вне ресурса: иначе у каждой панели появляются собственные таймер,
 * отмена и обработка 401. Обёртка оставляет `usePartyResource` внутренним
 * примитивом и не даёт ему расползтись по экрану.
 */
export type TableResource<T> = PartyResource<T>;

export function useTableResource<T>(
  url: string,
  enabled = true,
  refreshMs = 0,
): TableResource<T> {
  return usePartyResource<T>(url, enabled, refreshMs);
}
