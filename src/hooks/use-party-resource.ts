'use client';

import {
  usePartyPolling,
  type PartyLiveOptions,
  type PartyPollingStatus,
} from './use-party-polling';

/**
 * ─── LANDMARK: PARTY RESOURCE ──────────────────────────────────────────────
 * Один GET-ресурс стола (ростер, заметки, раздатки, журнал) с состояниями
 * «ещё грузится / ошибка / готово». Панели отличаются только URL и разметкой,
 * поэтому загрузка живёт здесь, а не четырьмя копиями в компонентах.
 *
 * С версии 0.43 опрос идёт через `usePartyPolling`: ETag, пауза в фоне и
 * `AbortController` одинаковы для всех панелей. `setData` нужен после
 * мутации: ответ PUT/POST уже содержит свежий документ, повторный GET лишний.
 *
 * Хук — внутренний примитив экрана стола: панели и страница используют
 * `useTableResource` из `src/components/tables/data`, чтобы контракт был один.
 */

/** Значение или апдейтер: ответ мутации и частичное обновление карточки. */
export type PartyResourceUpdater<T> =
  T | null | ((current: T | null) => T | null);

export interface PartyResource<T> {
  data: T | null;
  /**
   * Полный статус опроса. `not_found` нельзя схлопывать в `failed`: странице
   * стола нужен отдельный экран «стол не найден» вместо ошибки загрузки.
   */
  status: PartyPollingStatus;
  loading: boolean;
  failed: boolean;
  notFound: boolean;
  reload: () => void;
  setData: (updater: PartyResourceUpdater<T>) => void;
}

export function usePartyResource<T>(
  url: string,
  enabled = true,
  refreshMs = 0,
  live?: PartyLiveOptions,
): PartyResource<T> {
  const polling = usePartyPolling<T>(url, {
    enabled,
    intervalMs: refreshMs,
    ...(live ? { live } : {}),
  });

  return {
    data: polling.data,
    status: polling.status,
    loading: enabled && polling.status === 'loading',
    failed:
      polling.status === 'failed' ||
      polling.status === 'forbidden' ||
      polling.status === 'not_found',
    notFound: polling.status === 'not_found',
    reload: polling.reload,
    setData: polling.setData,
  };
}
