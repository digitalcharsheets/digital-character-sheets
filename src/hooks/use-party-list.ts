// src/hooks/use-party-list.ts
'use client';

import { useCallback, useEffect, useState } from 'react';

import type { PartyView } from '@/lib/parties/shared';

/**
 * ─── LANDMARK: USE_PARTY_LIST ───────────────────────────────────────────────
 * Список столов текущего пользователя без общего кэша: дашборд и `/tables`
 * живут на одной вкладке и после создания/архивации стола должны увидеть
 * свежие данные сразу, поэтому запрос идёт `no-store`, а `reload` перезапускает
 * его без перезагрузки страницы.
 *
 * `enabled` нужен, пока сессия ещё грузится: запрос без cookie ответил бы 401
 * и дашборд показал бы ошибку вместо пустого списка.
 */
export interface PartyListState {
  parties: PartyView[];
  /** Первый запрос ещё не завершился. */
  isLoading: boolean;
  /** Хотя бы один запрос завершился — список можно трактовать как «пусто». */
  hasLoaded: boolean;
  /** Запрос упал; список пуст, но это не «нет столов». */
  loadFailed: boolean;
  reload: () => void;
}

export function usePartyList(
  enabled: boolean,
  archived = false,
): PartyListState {
  const [parties, setParties] = useState<PartyView[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void fetch(`/api/parties${archived ? '?archived=1' : ''}`, {
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`parties_load_${response.status}`);
        return (await response.json()) as { parties?: PartyView[] };
      })
      .then((body) => {
        if (!active) return;
        setParties(Array.isArray(body.parties) ? body.parties : []);
      })
      .catch(() => {
        if (!active) return;
        setParties([]);
        setLoadFailed(true);
      })
      .finally(() => {
        if (active) setHasLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [enabled, archived, reloadToken]);

  const reload = useCallback(() => {
    setLoadFailed(false);
    setReloadToken((token) => token + 1);
  }, []);

  // Загрузка выводится из состояния, а не из отдельного флага в эффекте:
  // синхронный `setState` внутри эффекта даёт лишний каскадный рендер.
  const isLoading = enabled && !hasLoaded && !loadFailed;

  return { parties, isLoading, hasLoaded, loadFailed, reload };
}
