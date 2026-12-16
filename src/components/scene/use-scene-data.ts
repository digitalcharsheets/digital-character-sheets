'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import type { SceneSummaryView } from '@/lib/scene';

import {
  fetchRoster,
  fetchSceneList,
  reorderScenesRequest,
  type SceneListData,
} from './scene-client';
import type { SceneRosterEntry } from './scene-roster';

export type { SceneListData } from './scene-client';

/**
 * ─── LANDMARK: SCENE DATA ─────────────────────────────────────────────────
 * Загрузка списка сцен, порядка и ростера для редактора: сетевые запросы и
 * список/выбранная сцена. Сцена-документ, история и UI остаются у
 * контроллера редактора; хук отвечает только за список и ростер.
 */
export function useSceneData(partyId: string) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [list, setList] = useState<SceneListData | null>(null);
  const [listError, setListError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [roster, setRoster] = useState<SceneRosterEntry[]>([]);
  const memberColors = useMemo(
    () =>
      Object.fromEntries(
        roster.map((entry) => [entry.memberId, entry.memberColor]),
      ),
    [roster],
  );

  const applyList = useCallback(
    (next: SceneListData) => {
      setList(next);
      setSelectedId((current) => {
        if (current && next.scenes.some((item) => item.id === current)) {
          return current;
        }
        let remembered: string | null = null;
        try {
          remembered = window.localStorage.getItem(`dcs:last-scene:${partyId}`);
        } catch {
          remembered = null;
        }
        if (remembered && next.scenes.some((item) => item.id === remembered)) {
          return remembered;
        }
        return next.scenes[0]?.id ?? null;
      });
    },
    [partyId],
  );

  // Мастер возвращается к последней сцене, с которой работал, а не к первой.
  useEffect(() => {
    if (!selectedId) return;
    try {
      window.localStorage.setItem(`dcs:last-scene:${partyId}`, selectedId);
    } catch {
      // Приватный режим без localStorage: просто остаёмся на активной сцене.
    }
  }, [partyId, selectedId]);

  const loadList = useCallback(async () => {
    try {
      applyList(await fetchSceneList(partyId));
      setListError(false);
    } catch {
      setListError(true);
    }
  }, [applyList, partyId]);

  const reorderScenes = useCallback(
    async (ids: string[]) => {
      // Оптимистично переставляем сцены, а ответ сервера приносит свежие
      // `scenesRev`, главы и локации: следующая мутация раскладки не уйдёт
      // с устаревшим `If-Match` после перетаскивания.
      setList((current) => {
        if (!current) return current;
        const byId = new Map(current.scenes.map((item) => [item.id, item]));
        const scenes = ids
          .map((id) => byId.get(id))
          .filter((item): item is SceneSummaryView => item !== undefined);
        return { ...current, scenes };
      });
      try {
        applyList(await reorderScenesRequest(partyId, ids));
      } catch {
        toast({ variant: 'destructive', title: t('scenes.saveError') });
        await loadList();
      }
    },
    [applyList, loadList, partyId, t, toast],
  );

  useEffect(() => {
    const kickoff = window.setTimeout(() => void loadList(), 0);
    return () => window.clearTimeout(kickoff);
  }, [loadList]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const entries = await fetchRoster(partyId);
        if (!cancelled && entries) setRoster(entries);
      } catch {
        // Ростер — подсказка для привязки токенов: без него редактор работает.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [partyId]);

  return {
    list,
    setList,
    listError,
    setListError,
    selectedId,
    setSelectedId,
    roster,
    setRoster,
    memberColors,
    applyList,
    loadList,
    reorderScenes,
  };
}
