'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import type { SceneSummaryView } from '@/lib/scene';

import {
  fetchRoster,
  fetchSceneList,
  patchSceneFolder,
  reorderScenesRequest,
  type SceneListData,
} from './scene-client';
import type { SceneRosterEntry } from './scene-roster';

export type { SceneListData } from './scene-client';

/**
 * ─── LANDMARK: SCENE DATA ─────────────────────────────────────────────────
 * Загрузка списка сцен, порядка, папок и ростера для редактора: сетевые
 * запросы и список/выбранная сцена. Сцена-документ, история и UI остаются у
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

  const persistSceneOrder = useCallback(
    async (ids: string[]) => {
      await reorderScenesRequest(partyId, ids);
    },
    [partyId],
  );

  const reorderScenes = useCallback(
    async (ids: string[]) => {
      if (!list) return;
      const byId = new Map(list.scenes.map((item) => [item.id, item]));
      const scenes = ids
        .map((id) => byId.get(id))
        .filter((item): item is SceneSummaryView => item !== undefined);
      setList({ ...list, scenes });
      try {
        await persistSceneOrder(ids);
      } catch {
        toast({ variant: 'destructive', title: t('scenes.saveError') });
        await loadList();
      }
    },
    [list, loadList, persistSceneOrder, t, toast],
  );

  const moveSceneToFolder = useCallback(
    async (id: string, folder: string | undefined, beforeId?: string) => {
      if (!list) return;
      const source = list.scenes.find((scene) => scene.id === id);
      if (!source) return;
      const ids = list.scenes
        .map((scene) => scene.id)
        .filter((sceneId) => sceneId !== id);
      const targetIndex = beforeId ? ids.indexOf(beforeId) : -1;
      if (targetIndex >= 0) ids.splice(targetIndex, 0, id);
      else ids.push(id);
      const byId = new Map(list.scenes.map((scene) => [scene.id, scene]));
      const optimistic = ids
        .map((sceneId) => {
          const item = byId.get(sceneId);
          if (!item) return undefined;
          return sceneId === id ? { ...item, folder } : item;
        })
        .filter((item): item is SceneSummaryView => item !== undefined);
      setList({ ...list, scenes: optimistic });
      let nextRev = source.rev;
      try {
        if ((source.folder?.trim() || undefined) !== folder) {
          const saved = await patchSceneFolder(partyId, id, source.rev, folder);
          if (typeof saved?.rev === 'number') nextRev = saved.rev;
        }
        await persistSceneOrder(ids);
        setList((current) =>
          current
            ? {
                ...current,
                scenes: current.scenes.map((item) =>
                  item.id === id ? { ...item, rev: nextRev } : item,
                ),
              }
            : current,
        );
      } catch {
        toast({ variant: 'destructive', title: t('scenes.saveError') });
        await loadList();
      }
    },
    [list, loadList, partyId, persistSceneOrder, t, toast],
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
    persistSceneOrder,
    reorderScenes,
    moveSceneToFolder,
  };
}
