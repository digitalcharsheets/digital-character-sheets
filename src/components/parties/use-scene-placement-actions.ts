'use client';

import { useCallback } from 'react';

import type { SceneListData } from '@/components/scene/scene-client';
import type { ScenePortal, SceneRecord } from '@/lib/scene';

import {
  applyLocalPlacement,
  applyLocalPlacements,
  applyPlacementResult,
  findPlacementOverlap,
  freePlacementFor,
  isStaleLayoutError,
  LayoutRequestError,
  mergeSubsetOrder,
  patchSceneAppearanceRequest,
  patchScenePortalsRequest,
  placeSceneRequest,
  type LayoutNotice,
  type LayoutTarget,
} from './layout-client';
import {
  autoArrange,
  planPlacementMoves,
  type AutoArrangeMode,
  type AutoArrangeScene,
} from './location-map-geometry';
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
  /**
   * Авто-раскладка сцен локации. `null` — раскладка применена; иначе
   * локализованное уведомление (нехватка места или невозможность перестановки),
   * при котором ничего не отправлялось и текущие позиции не изменились.
   */
  autoArrangeLocation: (
    locationId: string,
    mode: AutoArrangeMode,
  ) => Promise<LayoutNotice | null>;
  /** Сохранить переходы сцены через `PATCH` и перечитать список ревизий. */
  saveScenePortals: (
    sceneId: string,
    portals: ScenePortal[],
  ) => Promise<SceneRecord>;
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
              { code: 'no_free_space' },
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
          // Фиксированный холст: сцена не может выйти за его край, даже если
          // клетка свободна. Сервер повторит проверку кодом scene_out_of_canvas.
          if (
            x + summary.grid.cols > location.cols ||
            y + summary.grid.rows > location.rows
          ) {
            throw new LayoutRequestError(
              409,
              'layout_conflict',
              'The scene does not fit the location canvas.',
              {
                code: 'scene_out_of_canvas',
                sceneId,
                locationId: targetLocationId,
                position: { x, y },
              },
            );
          }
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
                { code: 'no_free_space' },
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

  /**
   * Авто-раскладка: сначала чистая проверка «влезает ли» и план переносов,
   * и только потом оптимистичная запись и PATCH. Если места нет, не меняется
   * ничего и не уходит ни одного запроса — мастер видит сообщение с нужными
   * размерами и может увеличить холст.
   */
  const autoArrangeLocation = useCallback(
    async (
      locationId: string,
      mode: AutoArrangeMode,
    ): Promise<LayoutNotice | null> => {
      ensureWritable();
      return enqueue(async () => {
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
            (item) => item.id === locationId,
          );
          if (!location) {
            throw new LayoutRequestError(
              404,
              'not_found',
              'Location not found.',
            );
          }
          const sceneById = new Map(
            fresh.scenes.map((scene) => [scene.id, scene]),
          );
          const arrangedScenes: AutoArrangeScene[] = [];
          for (const [order, placement] of location.scenes.entries()) {
            const scene = sceneById.get(placement.sceneId);
            if (!scene) {
              throw new LayoutRequestError(
                409,
                'broken_reference',
                'The location references a missing scene.',
              );
            }
            arrangedScenes.push({
              sceneId: placement.sceneId,
              x: placement.x,
              y: placement.y,
              cols: scene.grid.cols,
              rows: scene.grid.rows,
              order,
            });
          }
          const canvas = { cols: location.cols, rows: location.rows };
          const arranged = autoArrange(mode, arrangedScenes, canvas);
          if (!arranged.ok) {
            const suggestLarge = canvas.cols < 72 || canvas.rows < 48;
            return {
              key: suggestLarge
                ? 'scenes.autoLayoutNoFitSuggestLarge'
                : 'scenes.autoLayoutNoFit',
              vars: {
                needCols: arranged.needCols,
                needRows: arranged.needRows,
                canvasCols: canvas.cols,
                canvasRows: canvas.rows,
              },
            };
          }
          const targets = new Map(
            arranged.placements.map((placement) => [
              placement.sceneId,
              { x: placement.x, y: placement.y },
            ]),
          );
          const currentRects = arrangedScenes.map((scene) => ({
            sceneId: scene.sceneId,
            x: scene.x,
            y: scene.y,
            cols: scene.cols,
            rows: scene.rows,
          }));
          const moves = planPlacementMoves(currentRects, targets, canvas);
          if (!moves) {
            return { key: 'scenes.autoLayoutBlocked' };
          }
          if (moves.length === 0) return null;

          // Оптимистично показываем финальную раскладку: промежуточные
          // парковки сервера не должны мелькать на карте.
          const optimistic = applyLocalPlacements(
            fresh,
            locationId,
            arranged.placements,
          );
          commitList(optimistic);
          let scenesRev = fresh.scenesRev;
          try {
            for (const move of moves) {
              const result = await placeSceneRequest(
                partyId,
                scenesRev,
                move.sceneId,
                { kind: 'location', locationId, x: move.x, y: move.y },
              );
              scenesRev = result.scenesRev;
            }
            commitList({ ...optimistic, scenesRev });
            return null;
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
        return { key: 'scenes.layoutErrorRevMismatch' };
      });
    },
    [commitList, ensureWritable, enqueue, listRef, partyId, refresh],
  );

  /**
   * Переходы сцены из обзора локации: `PATCH` сцены двигает `scenesRev`,
   * поэтому после успеха список перечитывается — иначе следующая мутация
   * раскладки ушла бы с устаревшим `If-Match`. При `rev_mismatch` пробуем
   * ещё раз на свежей ревизии, остальные ошибки (порталы/сеть) отдаём в UI.
   */
  const saveScenePortals = useCallback(
    async (sceneId: string, portals: ScenePortal[]): Promise<SceneRecord> => {
      ensureWritable();
      return enqueue(async () => {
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
          if (!summary) {
            throw new LayoutRequestError(404, 'not_found', 'Scene not found.');
          }
          try {
            const saved = await patchScenePortalsRequest(
              partyId,
              sceneId,
              summary.rev,
              portals,
            );
            await refresh();
            return saved;
          } catch (error) {
            if (
              attempt === 0 &&
              error instanceof LayoutRequestError &&
              error.reason === 'rev_mismatch'
            ) {
              await refresh();
              continue;
            }
            if (isStaleLayoutError(error)) {
              await refresh().catch(() => undefined);
            }
            throw error;
          }
        }
        throw new LayoutRequestError(
          409,
          'rev_mismatch',
          'The scene changed in another window.',
        );
      });
    },
    [enqueue, ensureWritable, listRef, partyId, refresh],
  );

  return {
    placeScene,
    placeSceneAt,
    addSceneToLocation,
    moveSceneBetweenLocations,
    matchSceneToLocation,
    reorderSceneSubset,
    autoArrangeLocation,
    saveScenePortals,
  };
}
