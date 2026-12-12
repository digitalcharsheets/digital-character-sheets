'use client';

import { usePartyPolling } from './use-party-polling';

/**
 * ─── LANDMARK: PARTY RESOURCE ──────────────────────────────────────────────
 * Один GET-ресурс стола (ростер, заметки, раздатки, журнал) с состояниями
 * «ещё грузится / ошибка / готово». Панели отличаются только URL и разметкой,
 * поэтому загрузка живёт здесь, а не четырьмя копиями в компонентах.
 *
 * С версии 0.43 опрос идёт через `usePartyPolling`: ETag, пауза в фоне и
 * `AbortController` одинаковы для всех панелей. `setData` нужен после
 * мутации: ответ PUT/POST уже содержит свежий документ, повторный GET лишний.
 */
export interface PartyResource<T> {
  data: T | null;
  loading: boolean;
  failed: boolean;
  reload: () => void;
  setData: (value: T) => void;
}

export function usePartyResource<T>(
  url: string,
  enabled = true,
  refreshMs = 0,
): PartyResource<T> {
  const polling = usePartyPolling<T>(url, {
    enabled,
    intervalMs: refreshMs,
  });
  // Сеттер из `usePartyPolling` стабилен; обёртка только сужает тип до `T`.
  const setData = polling.setData as (value: T) => void;

  return {
    data: polling.data,
    loading: enabled && polling.status === 'loading',
    failed:
      polling.status === 'failed' ||
      polling.status === 'forbidden' ||
      polling.status === 'not_found',
    reload: polling.reload,
    setData,
  };
}
