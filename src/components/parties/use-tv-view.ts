'use client';

import { useCallback, useEffect, useState } from 'react';

import type { DisplayViewMode } from '@/lib/parties/shared';

export type TvViewSetting = DisplayViewMode | 'auto';

/**
 * Переопределение вида ТВ из экрана ведения. `auto` = снять переопределение
 * (ТВ снова решает само); `flat`/`skew`/`diorama` = «пушить» вид на ТВ на
 * текущую сессию. Состояние живёт на сервере в памяти (не в данных стола);
 * хук читает его при входе и отдаёт последнее значение после PUT.
 */
export function useTvViewOverride(partyId: string, enabled = true) {
  const [view, setView] = useState<DisplayViewMode | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void fetch(`/api/parties/${encodeURIComponent(partyId)}/display-view`, {
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json().catch(() => null)) as {
          view?: DisplayViewMode | null;
        } | null;
      })
      .then((body) => {
        if (!active) return;
        setView(body?.view ?? null);
      })
      .catch(() => {
        // Нет ответа — оставляем «как на ТВ»; сам ТВ работает независимо.
      });
    return () => {
      active = false;
    };
  }, [partyId, enabled]);

  const pushTvView = useCallback(
    async (next: DisplayViewMode | null): Promise<boolean> => {
      setBusy(true);
      try {
        const response = await fetch(
          `/api/parties/${encodeURIComponent(partyId)}/display-view`,
          {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ view: next }),
          },
        );
        if (!response.ok) return false;
        const body = (await response.json().catch(() => null)) as {
          view?: DisplayViewMode | null;
        } | null;
        setView(body?.view ?? next);
        return true;
      } catch {
        return false;
      } finally {
        setBusy(false);
      }
    },
    [partyId],
  );

  return { tvView: view, tvViewBusy: busy, pushTvView };
}
