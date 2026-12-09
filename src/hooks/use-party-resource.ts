// src/hooks/use-party-resource.ts
'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * ─── LANDMARK: PARTY RESOURCE ──────────────────────────────────────────────
 * Один GET-ресурс стола (ростер, заметки, раздатки, журнал) с состояниями
 * «ещё грузится / ошибка / готово». Панели отличаются только URL и разметкой,
 * поэтому загрузка живёт здесь, а не четырьмя копиями в компонентах.
 *
 * `setData` нужен после мутации: ответ PUT/POST уже содержит свежий документ,
 * и повторный GET был бы лишним запросом. `loading` выводится из состояния,
 * а не ставится синхронно в эффекте: иначе лишний каскадный рендер.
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
  const [data, setData] = useState<T | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [token, setToken] = useState(0);

  useEffect(() => {
    if (!enabled || refreshMs <= 0) return;
    const timer = window.setInterval(
      () => setToken((value) => value + 1),
      refreshMs,
    );
    return () => window.clearInterval(timer);
  }, [enabled, refreshMs]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void fetch(url, { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error(`party_resource_${response.status}`);
        return (await response.json()) as T;
      })
      .then((body) => {
        if (!active) return;
        setData(body);
        setFailed(false);
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setHasLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [url, enabled, token]);

  const reload = useCallback(() => {
    setFailed(false);
    setToken((value) => value + 1);
  }, []);

  return {
    data,
    loading: enabled && !hasLoaded && !failed,
    failed,
    reload,
    setData,
  };
}
