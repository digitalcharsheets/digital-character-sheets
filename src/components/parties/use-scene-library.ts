'use client';

import {
  useCallback,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';

import type { SceneListData } from '@/components/scene/scene-client';
import type {
  PartyChapterRecord,
  PartyLocationRecord,
} from '@/lib/parties/shared';

import {
  createChapterRequest,
  createLocationRequest,
  deleteChapterRequest,
  deleteLocationRequest,
  mergeSubsetOrder,
  renameChapterRequest,
  reorderChaptersRequest,
  reorderLocationsRequest,
  updateLocationRequest,
  type LocationCreateInput,
  type LocationUpdateInput,
} from './layout-client';
import { useLayoutQueue } from './use-layout-queue';
import { useScenePlacementActions } from './use-scene-placement-actions';

/**
 * ─── LANDMARK: SCENE LIBRARY CONTROLLER ───────────────────────────────────
 * Состояние библиотеки сцен и обзора локации: выбранная глава, открытая
 * локация, создание/переименование/порядок глав и локаций. Расстановка сцен
 * живёт в `use-scene-placement-actions`, очередь и повтор после
 * `rev_mismatch` — в `use-layout-queue`. Здесь остаётся то, что связывает
 * дерево «глава → локация → сцена» с выбранным разделом и контекстом
 * создания новой сцены.
 */
export type CreateSceneContext =
  | {
      kind: 'chapter';
      chapterId: string;
      chapterName: string;
      locationName?: undefined;
    }
  | {
      kind: 'location';
      locationId: string;
      locationName: string;
      chapterName: string;
    }
  | { kind: 'none'; chapterName?: undefined; locationName?: undefined };

function sortByOrder<
  T extends { order: number; createdAt: string; id: string },
>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    const at = Date.parse(a.createdAt);
    const bt = Date.parse(b.createdAt);
    if (Number.isFinite(at) && Number.isFinite(bt) && at !== bt) return at - bt;
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

export function useSceneLibrary({
  partyId,
  readOnly,
  list,
  setList,
  applyList,
  reorderScenes,
}: {
  partyId: string;
  readOnly: boolean;
  list: SceneListData | null;
  setList: Dispatch<SetStateAction<SceneListData | null>>;
  applyList: (next: SceneListData) => void;
  /** Глобальный порядок сцен из `useSceneData` (сам обновляет `scenesRev`). */
  reorderScenes: (ids: string[]) => Promise<void>;
}) {
  const queue = useLayoutQueue({ partyId, readOnly, list, setList, applyList });
  const placement = useScenePlacementActions({
    partyId,
    queue,
    reorderScenes,
  });
  const {
    listRef,
    commitList,
    enqueue,
    ensureWritable,
    runWithRetry,
    reportError,
    busy,
  } = queue;
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(
    null,
  );
  const [locationId, setLocationId] = useState<string | null>(null);

  // ─── ВЫБОР ГЛАВЫ И ЛОКАЦИИ ───────────────────────────────────────────────

  const chapters = useMemo(() => list?.chapters ?? [], [list?.chapters]);
  const activeChapterId =
    selectedChapterId && chapters.some((item) => item.id === selectedChapterId)
      ? selectedChapterId
      : (chapters[0]?.id ?? null);
  const activeChapter =
    chapters.find((item) => item.id === activeChapterId) ?? null;
  const currentLocation = useMemo(
    () =>
      (list?.locations ?? []).find((item) => item.id === locationId) ?? null,
    [list?.locations, locationId],
  );

  const selectLocation = useCallback(
    (id: string) => {
      setLocationId(id);
      const found = listRef.current?.locations.find((item) => item.id === id);
      if (found) setSelectedChapterId(found.chapterId);
    },
    [listRef],
  );
  const closeLocation = useCallback(() => setLocationId(null), []);

  const createContext: CreateSceneContext = useMemo(() => {
    if (currentLocation) {
      const chapter = chapters.find(
        (item) => item.id === currentLocation.chapterId,
      );
      return {
        kind: 'location',
        locationId: currentLocation.id,
        locationName: currentLocation.name,
        chapterName: chapter?.name ?? '',
      };
    }
    if (activeChapter) {
      return {
        kind: 'chapter',
        chapterId: activeChapter.id,
        chapterName: activeChapter.name,
      };
    }
    return { kind: 'none' };
  }, [activeChapter, chapters, currentLocation]);

  // ─── ГЛАВЫ ───────────────────────────────────────────────────────────────

  const createChapter = useCallback(
    async (name: string): Promise<PartyChapterRecord> => {
      ensureWritable();
      return enqueue(() =>
        runWithRetry(async (fresh) => {
          const result = await createChapterRequest(
            partyId,
            fresh.scenesRev,
            name,
          );
          commitList({
            ...fresh,
            chapters: sortByOrder([...fresh.chapters, result.chapter]),
            scenesRev: result.scenesRev,
          });
          setSelectedChapterId(result.chapter.id);
          return result.chapter;
        }),
      );
    },
    [commitList, ensureWritable, enqueue, partyId, runWithRetry],
  );

  const renameChapter = useCallback(
    async (id: string, name: string): Promise<void> => {
      ensureWritable();
      await enqueue(() =>
        runWithRetry(async (fresh) => {
          const result = await renameChapterRequest(
            partyId,
            fresh.scenesRev,
            id,
            name,
          );
          commitList({
            ...fresh,
            chapters: sortByOrder(
              fresh.chapters.map((chapter) =>
                chapter.id === id ? result.chapter : chapter,
              ),
            ),
            scenesRev: result.scenesRev,
          });
        }),
      );
    },
    [commitList, ensureWritable, enqueue, partyId, runWithRetry],
  );

  const deleteChapter = useCallback(
    async (id: string): Promise<void> => {
      ensureWritable();
      await enqueue(() =>
        runWithRetry(async (fresh) => {
          const result = await deleteChapterRequest(
            partyId,
            fresh.scenesRev,
            id,
          );
          commitList({
            ...fresh,
            chapters: fresh.chapters.filter((chapter) => chapter.id !== id),
            scenesRev: result.scenesRev,
          });
          setSelectedChapterId((current) => (current === id ? null : current));
        }),
      );
    },
    [commitList, ensureWritable, enqueue, partyId, runWithRetry],
  );

  const reorderChapters = useCallback(
    async (ids: string[]): Promise<void> => {
      ensureWritable();
      await enqueue(() =>
        runWithRetry(async (fresh) => {
          const result = await reorderChaptersRequest(
            partyId,
            fresh.scenesRev,
            ids,
          );
          commitList({
            ...fresh,
            chapters: result.chapters,
            scenesRev: result.scenesRev,
          });
        }),
      );
    },
    [commitList, ensureWritable, enqueue, partyId, runWithRetry],
  );

  const moveChapter = useCallback(
    async (id: string, direction: -1 | 1): Promise<void> => {
      ensureWritable();
      await enqueue(() =>
        runWithRetry(async (fresh) => {
          const ordered = sortByOrder(fresh.chapters);
          const index = ordered.findIndex((chapter) => chapter.id === id);
          const target = index + direction;
          if (index < 0 || target < 0 || target >= ordered.length) return;
          const ids = ordered.map((chapter) => chapter.id);
          [ids[index], ids[target]] = [ids[target], ids[index]];
          const result = await reorderChaptersRequest(
            partyId,
            fresh.scenesRev,
            ids,
          );
          commitList({
            ...fresh,
            chapters: result.chapters,
            scenesRev: result.scenesRev,
          });
        }),
      );
    },
    [commitList, ensureWritable, enqueue, partyId, runWithRetry],
  );

  // ─── ЛОКАЦИИ ─────────────────────────────────────────────────────────────

  const createLocation = useCallback(
    async (input: LocationCreateInput): Promise<PartyLocationRecord> => {
      ensureWritable();
      return enqueue(() =>
        runWithRetry(async (fresh) => {
          const result = await createLocationRequest(
            partyId,
            fresh.scenesRev,
            input,
          );
          commitList({
            ...fresh,
            locations: sortByOrder([...fresh.locations, result.location]),
            scenesRev: result.scenesRev,
          });
          return result.location;
        }),
      );
    },
    [commitList, ensureWritable, enqueue, partyId, runWithRetry],
  );

  const updateLocation = useCallback(
    async (
      id: string,
      input: LocationUpdateInput,
    ): Promise<PartyLocationRecord> => {
      ensureWritable();
      return enqueue(() =>
        runWithRetry(async (fresh) => {
          const result = await updateLocationRequest(
            partyId,
            fresh.scenesRev,
            id,
            input,
          );
          // При `applyToScenes` сервер возвращает сцены с новыми сеткой и
          // фоном; их ревизии тоже выросли, иначе редактор получил бы ложный
          // конфликт версий.
          const updated = result.scenes
            ? new Map(result.scenes.map((scene) => [scene.id, scene]))
            : null;
          const scenes = fresh.scenes.map((item) => {
            const saved = updated?.get(item.id);
            if (!saved) return item;
            return {
              ...item,
              name: saved.name,
              grid: saved.grid,
              background: saved.background,
              rev: saved.rev,
              updatedAt: saved.updatedAt,
            };
          });
          commitList({
            ...fresh,
            locations: fresh.locations.map((location) =>
              location.id === id ? result.location : location,
            ),
            scenes,
            scenesRev: result.scenesRev,
          });
          return result.location;
        }),
      );
    },
    [commitList, ensureWritable, enqueue, partyId, runWithRetry],
  );

  const deleteLocation = useCallback(
    async (id: string): Promise<void> => {
      ensureWritable();
      await enqueue(() =>
        runWithRetry(async (fresh) => {
          const restored = fresh.locations.find((item) => item.id === id);
          const result = await deleteLocationRequest(
            partyId,
            fresh.scenesRev,
            id,
          );
          const detached = new Set(result.detachedSceneIds);
          commitList({
            ...fresh,
            locations: fresh.locations.filter((item) => item.id !== id),
            scenes: fresh.scenes.map((item) => {
              if (!restored || !detached.has(item.id)) return item;
              const { locationId: _location, ...rest } = item;
              return { ...rest, chapterId: restored.chapterId };
            }),
            scenesRev: result.scenesRev,
          });
          if (restored) setSelectedChapterId(restored.chapterId);
          setLocationId((current) => (current === id ? null : current));
        }),
      );
    },
    [commitList, ensureWritable, enqueue, partyId, runWithRetry],
  );

  const reorderLocations = useCallback(
    async (chapterId: string, orderedIds: string[]): Promise<void> => {
      ensureWritable();
      await enqueue(() =>
        runWithRetry(async (fresh) => {
          const all = sortByOrder(fresh.locations).map((item) => item.id);
          const subset = sortByOrder(fresh.locations)
            .filter((item) => item.chapterId === chapterId)
            .map((item) => item.id);
          const ids = mergeSubsetOrder(all, subset, orderedIds);
          const result = await reorderLocationsRequest(
            partyId,
            fresh.scenesRev,
            ids,
          );
          commitList({
            ...fresh,
            locations: result.locations,
            scenesRev: result.scenesRev,
          });
        }),
      );
    },
    [commitList, ensureWritable, enqueue, partyId, runWithRetry],
  );

  const moveLocation = useCallback(
    async (chapterId: string, id: string, direction: -1 | 1): Promise<void> => {
      ensureWritable();
      await enqueue(() =>
        runWithRetry(async (fresh) => {
          const ordered = sortByOrder(fresh.locations);
          const chapterIds = ordered
            .filter((item) => item.chapterId === chapterId)
            .map((item) => item.id);
          const index = chapterIds.indexOf(id);
          const target = index + direction;
          if (index < 0 || target < 0 || target >= chapterIds.length) return;
          [chapterIds[index], chapterIds[target]] = [
            chapterIds[target],
            chapterIds[index],
          ];
          const ids = mergeSubsetOrder(
            ordered.map((item) => item.id),
            ordered
              .filter((item) => item.chapterId === chapterId)
              .map((item) => item.id),
            chapterIds,
          );
          const result = await reorderLocationsRequest(
            partyId,
            fresh.scenesRev,
            ids,
          );
          commitList({
            ...fresh,
            locations: result.locations,
            scenesRev: result.scenesRev,
          });
        }),
      );
    },
    [commitList, ensureWritable, enqueue, partyId, runWithRetry],
  );

  return {
    // состояние
    activeChapterId,
    activeChapter,
    chapters,
    currentLocation,
    openLocationId: currentLocation?.id ?? null,
    createContext,
    busy,
    // выбор
    setActiveChapterId: setSelectedChapterId,
    selectLocation,
    closeLocation,
    // ошибки и обновление
    reportError,
    refresh: queue.refresh,
    // главы
    createChapter,
    renameChapter,
    deleteChapter,
    reorderChapters,
    moveChapter,
    // локации
    createLocation,
    updateLocation,
    deleteLocation,
    reorderLocations,
    moveLocation,
    // расстановка сцен
    ...placement,
  };
}

export type SceneLibraryController = ReturnType<typeof useSceneLibrary>;
