'use client';

import { useCallback } from 'react';

import type { SceneListData } from '@/components/scene/scene-client';

import {
  applyLocalPlacement,
  applyPlacementResult,
  findPlacementOverlap,
  freePlacementFor,
  LayoutRequestError,
  mergeSubsetOrder,
  patchSceneAppearanceRequest,
  placeSceneRequest,
  type LayoutTarget,
} from './layout-client';
import type { LayoutQueue } from './use-layout-queue';

/**
 * ─── LANDMARK: SCENE PLACEMENT ACTIONS ────────────────────────────────────
 * Мутации расстановки: поставить сцену в главу/локацию, переставить внутри
 * локации, перенести между локациями и явно подстроить одиночную сцену под
 * локацию. Очередь, повтор после `rev_mismatch` и свежий снимок списка —
 * в `use-layout-queue`; библиотека добавляет к этому главы и локации.
 *
 * Перемещение внутри локации оптимистично: удержание стрелки не должно
 * откатывать плитку до ответа сервера. Смена родителя, наоборот, пишется
 * после подтверждения — там меняются и сцена, и две локации.
 */
export interface ScenePlacementActions {
  placeScene: (
    sceneId: string,
    targetOrResolver:
      LayoutTarget | ((fresh: SceneListData) => LayoutTarget | null),
  ) => Promise<void>;
  placeSceneAt: (
    sceneId: string,
    locationId: string,
    x: number,
    y: number,
  ) => Promise<void>;
  addSceneToLocation: (sceneId: string, locationId: string) => Promise<void>;
  moveSceneBetweenLocations: (
    sceneId: string,
    locationId: string,
  ) => Promise<void>;
  matchSceneToLocation: (sceneId: string, locationId: string) => Promise<void>;
  reorderSceneSubset: (orderedSubsetIds: string[]) => Promise<void>;
}

export function useScenePlacementActions({
  partyId,
  queue,
  reorderScenes,
}: {
  partyId: string;
  queue: LayoutQueue;
  /** Глобальный порядок сцен из `useSceneData` (сам обновляет `scenesRev`). */
  reorderScenes: (ids: string[]) => Promise<void>;
}): ScenePlacementActions {
  const {
    listRef,
    commitList,
    enqueue,
    ensureWritable,
    runWithRetry,
    refresh,
  } = queue;

  /**
   * Поставить сцену в главу, локацию или без родителя. `resolve` получает
   * свежий список, поэтому свободная клетка пересчитывается и при повторе
   * после `rev_mismatch`.
   */
  const placeScene = useCallback(
    async (
      sceneId: string,
      targetOrResolver:
        LayoutTarget | ((fresh: SceneListData) => LayoutTarget | null),
    ): Promise<void> => {
      ensureWritable();
      await enqueue(() =>
        runWithRetry(async (fresh) => {
          const target =
            typeof targetOrResolver === 'function'
              ? targetOrResolver(fresh)
              : targetOrResolver;
          if (!target) {
            throw new LayoutRequestError(
              409,
              'layout_conflict',
              'The location has no free cell for the scene.',
              { code: 'placement_overlap' },
            );
          }
          if (target.kind === 'location') {
            const location = fresh.locations.find(
              (item) => item.id === target.locationId,
            );
            const summary = fresh.scenes.find((item) => item.id === sceneId);
            if (!location || !summary) {
              throw new LayoutRequestError(
                404,
                'not_found',
                'Location or scene not found.',
              );
            }
            const sceneById = new Map(
              fresh.scenes.map((item) => [item.id, item]),
            );
            const blocker = findPlacementOverlap(location.scenes, sceneById, {
              sceneId,
              x: target.x,
              y: target.y,
              cols: summary.grid.cols,
              rows: summary.grid.rows,
            });
            if (blocker) {
              throw new LayoutRequestError(
                409,
                'layout_conflict',
                'The scenes overlap.',
                {
                  code: 'placement_overlap',
                  blockerSceneId: blocker,
                  position: { x: target.x, y: target.y },
                },
              );
            }
          }
          const result = await placeSceneRequest(
            partyId,
            fresh.scenesRev,
            sceneId,
            target,
          );
          commitList(applyPlacementResult(fresh, result, target));
        }),
      );
    },
    [commitList, ensureWritable, enqueue, partyId, runWithRetry],
  );

  /**
   * Переставить сцену внутри её локации (перетаскивание, стрелки, поля X/Y).
   * Оптимистичная запись делается до ответа сервера, чтобы удержание стрелки
   * не откатывало сцену назад; при ошибке список перечитывается с сервера и
   * сцена возвращается на прежнее место.
   */
  const placeSceneAt = useCallback(
    async (
      sceneId: string,
      targetLocationId: string,
      x: number,
      y: number,
    ): Promise<void> => {
      ensureWritable();
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0) {
        throw new LayoutRequestError(
          400,
          'invalid_payload',
          'Position must be a non-negative integer.',
        );
      }
      await enqueue(async () => {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const fresh = listRef.current;
          if (!fresh) {
            throw new LayoutRequestError(
              0,
              'no_list',
              'The scene list is not loaded yet.',
            );
          }
          const location = fresh.locations.find(
            (item) => item.id === targetLocationId,
          );
          const summary = fresh.scenes.find((item) => item.id === sceneId);
          if (
            !location ||
            !summary ||
            summary.locationId !== targetLocationId
          ) {
            throw new LayoutRequestError(
              404,
              'not_found',
              'Location or scene not found.',
            );
          }
          const current = location.scenes.find(
            (placement) => placement.sceneId === sceneId,
          );
          if (current && current.x === x && current.y === y) return;
          const sceneById = new Map(
            fresh.scenes.map((item) => [item.id, item]),
          );
          const blocker = findPlacementOverlap(location.scenes, sceneById, {
            sceneId,
            x,
            y,
            cols: summary.grid.cols,
            rows: summary.grid.rows,
          });
          if (blocker) {
            throw new LayoutRequestError(
              409,
              'layout_conflict',
              'The scenes overlap.',
              {
                code: 'placement_overlap',
                blockerSceneId: blocker,
                position: { x, y },
              },
            );
          }
          const optimistic = applyLocalPlacement(
            fresh,
            sceneId,
            targetLocationId,
            x,
            y,
          );
          commitList(optimistic);
          try {
            const result = await placeSceneRequest(
              partyId,
              fresh.scenesRev,
              sceneId,
              { kind: 'location', locationId: targetLocationId, x, y },
            );
            commitList({ ...optimistic, scenesRev: result.scenesRev });
            return;
          } catch (error) {
            if (
              attempt === 0 &&
              error instanceof LayoutRequestError &&
              error.reason === 'rev_mismatch'
            ) {
              await refresh();
              continue;
            }
            await refresh().catch(() => undefined);
            throw error;
          }
        }
      });
    },
    [commitList, ensureWritable, enqueue, listRef, partyId, refresh],
  );

  /** Добавить одиночную сцену в локацию в первую свободную клетку. */
  const addSceneToLocation = useCallback(
    async (sceneId: string, targetLocationId: string): Promise<void> => {
      await placeScene(sceneId, (fresh) => {
        const location = fresh.locations.find(
          (item) => item.id === targetLocationId,
        );
        const summary = fresh.scenes.find((item) => item.id === sceneId);
        if (!location || !summary) return null;
        const spot = freePlacementFor(fresh, targetLocationId, {
          cols: summary.grid.cols,
          rows: summary.grid.rows,
        });
        return spot
          ? {
              kind: 'location',
              locationId: targetLocationId,
              x: spot.x,
              y: spot.y,
            }
          : null;
      });
    },
    [placeScene],
  );

  /**
   * Перенести сцену из одной локации в другую. Позиция сбрасывается в 0,0:
   * старая клетка в новой локации смысла не имеет. Занятая клетка 0,0 —
   * конфликт с именем мешающей сцены, а не молчаливое наложение.
   */
  const moveSceneBetweenLocations = useCallback(
    async (sceneId: string, targetLocationId: string): Promise<void> => {
      await placeScene(sceneId, () => ({
        kind: 'location',
        locationId: targetLocationId,
        x: 0,
        y: 0,
      }));
    },
    [placeScene],
  );

  /**
   * Явно подстроить одиночную сцену под локацию: тот же размер клетки и фон,
   * затем свободная клетка. Одиночная сцена ни с чем не связана, поэтому
   * `PATCH` её внешнего вида безопасен; сцену из другой локации так
   * преобразовывать нельзя — сначала её нужно сделать одиночной.
   */
  const matchSceneToLocation = useCallback(
    async (sceneId: string, targetLocationId: string): Promise<void> => {
      ensureWritable();
      await enqueue(async () => {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const fresh = listRef.current;
          if (!fresh) {
            throw new LayoutRequestError(
              0,
              'no_list',
              'The scene list is not loaded yet.',
            );
          }
          const summary = fresh.scenes.find((item) => item.id === sceneId);
          const location = fresh.locations.find(
            (item) => item.id === targetLocationId,
          );
          if (!summary || !location) {
            throw new LayoutRequestError(
              404,
              'not_found',
              'Location or scene not found.',
            );
          }
          if (summary.locationId !== undefined) {
            throw new LayoutRequestError(
              409,
              'invalid_payload',
              'Only a standalone scene can be matched to a location.',
            );
          }
          const needsPatch =
            summary.grid.unit !== location.grid.unit ||
            summary.grid.size !== location.grid.size ||
            summary.background !== location.background;
          try {
            if (needsPatch) {
              await patchSceneAppearanceRequest(partyId, sceneId, summary.rev, {
                grid: {
                  cols: summary.grid.cols,
                  rows: summary.grid.rows,
                  unit: location.grid.unit,
                  size: location.grid.size,
                },
                background: location.background,
              });
            }
            // `PATCH` сцены двигает `scenesRev`: без перечитывания
            // расстановка ушла бы с устаревшим `If-Match`.
            const ready = needsPatch ? await refresh() : fresh;
            const targetLocation = ready.locations.find(
              (item) => item.id === targetLocationId,
            );
            const targetScene = ready.scenes.find(
              (item) => item.id === sceneId,
            );
            if (!targetLocation || !targetScene) {
              throw new LayoutRequestError(
                404,
                'not_found',
                'Location or scene not found.',
              );
            }
            const spot = freePlacementFor(ready, targetLocationId, {
              cols: targetScene.grid.cols,
              rows: targetScene.grid.rows,
            });
            if (!spot) {
              throw new LayoutRequestError(
                409,
                'layout_conflict',
                'The location has no free cell for the scene.',
                { code: 'placement_overlap' },
              );
            }
            const target: LayoutTarget = {
              kind: 'location',
              locationId: targetLocationId,
              x: spot.x,
              y: spot.y,
            };
            const result = await placeSceneRequest(
              partyId,
              ready.scenesRev,
              sceneId,
              target,
            );
            commitList(applyPlacementResult(ready, result, target));
            return;
          } catch (error) {
            if (
              attempt === 0 &&
              error instanceof LayoutRequestError &&
              error.reason === 'rev_mismatch'
            ) {
              await refresh();
              continue;
            }
            throw error;
          }
        }
      });
    },
    [commitList, ensureWritable, enqueue, listRef, partyId, refresh],
  );

  /**
   * Переставить одиночные сцены внутри раздела. Сервер ждёт глобальный
   * `sceneOrder`, поэтому новая последовательность раздела раскладывается по
   * местам, которые эти сцены занимали в общем порядке.
   */
  const reorderSceneSubset = useCallback(
    async (orderedSubsetIds: string[]): Promise<void> => {
      ensureWritable();
      const fresh = listRef.current;
      if (!fresh) return;
      const subset = new Set(orderedSubsetIds);
      const currentSubset = fresh.scenes
        .filter((scene) => subset.has(scene.id))
        .map((scene) => scene.id);
      const full = mergeSubsetOrder(
        fresh.scenes.map((scene) => scene.id),
        currentSubset,
        orderedSubsetIds,
      );
      await reorderScenes(full);
    },
    [ensureWritable, listRef, reorderScenes],
  );

  return {
    placeScene,
    placeSceneAt,
    addSceneToLocation,
    moveSceneBetweenLocations,
    matchSceneToLocation,
    reorderSceneSubset,
  };
}
