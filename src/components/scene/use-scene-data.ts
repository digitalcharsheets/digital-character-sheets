'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useTranslation } from '@/context/language-context';
import { usePartyLiveTopics } from '@/hooks/use-party-live';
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

export interface SceneLiveOptions {
  /** Адрес общего потокового входа стола. */
  streamUrl: string;
  /** Тема списка сцен/глав/локаций. */
  scenesTopic: string;
  /** Тема конкретной сцены; нужна сеансу для точечного обновления. */
  sceneTopic?: (sceneId: string) => string;
}

export interface UseSceneDataOptions {
  /** Какую сцену выбрать, если текущая выбранная отсутствует в новом списке. */
  initialScene?: 'remembered' | 'active';
  /** Явная сцена из URL/входа; побеждает остальные правила, если есть в списке. */
  initialSceneId?: string | null;
  /** Помнить последнюю выбранную сцену в localStorage. Ведению это не нужно. */
  remember?: boolean;
  /** Подписка на темы стола; без неё хук остаётся разовым загрузчиком. */
  live?: SceneLiveOptions;
}

/**
 * ─── LANDMARK: SCENE DATA ─────────────────────────────────────────────────
 * Загрузка списка сцен, порядка и ростера для мастерской: сетевые запросы и
 * список/выбранная сцена. Сцена-документ, история и UI остаются у
 * контроллера сеанса; хук отвечает только за список и ростер.
 *
 * Редактор помнит последнюю сцену (`remembered`), ведение открывает активную
 * сцену стола (`active`), а если текущей нет — последнюю открытую мастером;
 * у мастера и у ТВ разные понятия «текущая» и «в эфире».
 */
export function useSceneData(
  partyId: string,
  {
    initialScene = 'remembered',
    initialSceneId = null,
    remember = true,
    live,
  }: UseSceneDataOptions = {},
) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [list, setList] = useState<SceneListData | null>(null);
  const [listError, setListError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [roster, setRoster] = useState<SceneRosterEntry[]>([]);
  // Опции выбора сцены читаются в момент прихода списка. Смена режима не
  // должна пересоздавать `applyList` и заново грузить список/ростер.
  const initialSceneRef = useRef(initialScene);
  const initialSceneIdRef = useRef(initialSceneId);
  const rememberRef = useRef(remember);
  useEffect(() => {
    initialSceneRef.current = initialScene;
    initialSceneIdRef.current = initialSceneId;
    rememberRef.current = remember;
  }, [initialScene, initialSceneId, remember]);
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
        if (
          initialSceneIdRef.current &&
          next.scenes.some((item) => item.id === initialSceneIdRef.current)
        ) {
          return initialSceneIdRef.current;
        }
        if (
          initialSceneRef.current === 'active' &&
          next.activeSceneId &&
          next.scenes.some((item) => item.id === next.activeSceneId)
        ) {
          return next.activeSceneId;
        }
        let remembered: string | null = null;
        if (rememberRef.current) {
          try {
            remembered = window.localStorage.getItem(
              `dcs:last-scene:${partyId}`,
            );
          } catch {
            remembered = null;
          }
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
  // Ведению это нужно как fallback, если в URL сцены нет и активной нет.
  useEffect(() => {
    if (!remember || !selectedId) return;
    try {
      window.localStorage.setItem(`dcs:last-scene:${partyId}`, selectedId);
    } catch {
      // Приватный режим без localStorage: просто остаёмся на активной сцене.
    }
  }, [partyId, remember, selectedId]);

  const loadList = useCallback(async (): Promise<SceneListData | null> => {
    try {
      const next = await fetchSceneList(partyId);
      applyList(next);
      setListError(false);
      return next;
    } catch {
      setListError(true);
      return null;
    }
  }, [applyList, partyId]);

  const liveStreamUrl = live?.streamUrl ?? null;
  const scenesTopic = live?.scenesTopic ?? null;
  const liveTopics = useMemo(
    () => (scenesTopic ? [scenesTopic] : []),
    [scenesTopic],
  );
  usePartyLiveTopics({
    enabled: Boolean(partyId && liveStreamUrl && scenesTopic),
    streamUrl: liveStreamUrl,
    topics: liveTopics,
    onChange: () => {
      void loadList();
    },
    onResume: () => {
      void loadList();
    },
  });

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
