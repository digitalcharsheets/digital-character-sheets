'use client';

import { useCallback } from 'react';

import {
  deleteSceneRequest,
  fetchSceneRecord,
  type SceneListData,
} from '@/components/scene/scene-client';
import type {
  SceneCreateRequest,
  SceneTemplateChoice,
} from '@/components/scene/scene-template-picker';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import type { TranslationKey } from '@/lib/i18n';
import {
  browserUserTemplateStorage,
  DEFAULT_GRID,
  getSceneTemplate,
  instantiateSceneTemplate,
  instantiateUserTemplate,
  planSceneDuplicate,
  readUserTemplates,
  SCENE_LIMITS,
  SceneDuplicateError,
  SceneTemplateError,
  type SceneDuplicatePlan,
  type SceneRecord,
  type SceneTemplatePayload,
} from '@/lib/scene';

import {
  createSceneForLayoutRequest,
  defaultLocationSceneGrid,
  freePlacementFor,
  layoutErrorNotice,
  patchSceneContentRequest,
  type LayoutNotice,
  type SceneCreateInput,
} from './layout-client';
import type {
  CreateSceneContext,
  SceneLibraryController,
} from './use-scene-library';

/**
 * ─── LANDMARK: SCENE CREATE / DUPLICATE ACTIONS ───────────────────────────
 * Создание сцены из шаблона и дублирование сцены (G5.3) — два шага
 * существующего API без бампа схемы: `POST /scenes` (имя, сетка, фон,
 * фактура) и `PATCH` (фигуры, токены, инициатива). Шаг PATCH идёт с
 * `If-Match` по ревизии только что созданной сцены; если он не удался, пустая
 * сцена удаляется — мастер не получает молчаливый «пустой» дубликат или
 * шаблон. Ошибка раскладки после успешного создания сцену не теряет: она
 * остаётся в библиотеке/без родителя, а причина показывается тостом.
 *
 * Шаблон в локации подчиняется её инвариантам: `cols/rows` берутся из
 * шаблона (и должны влезть в холст), а `unit/size` и фон — от локации;
 * одиночная сцена получает сетку/фон/фактуру шаблона целиком. Дубликат
 * остаётся в той же локации/главе, порталы не переносит (план ядра), а
 * `visibleToPlayers` у копии — `false`.
 *
 * Вынесено из `scene-editor.tsx`, чтобы оркестратор не превышал бюджет
 * строк; покрыто unit-тестами на подменённом fetch.
 */
export interface SceneActionsDeps {
  partyId: string;
  readOnly: boolean;
  list: SceneListData | null;
  createContext: CreateSceneContext;
  library: Pick<
    SceneLibraryController,
    'refresh' | 'placeScene' | 'currentLocation'
  >;
  openSceneEditor: (id: string) => void;
  loadList: () => Promise<void>;
}

function templateErrorNotice(error: unknown): {
  key: TranslationKey;
  limit?: number;
} {
  if (error instanceof SceneTemplateError && error.code === 'invalid-name') {
    return { key: 'scenes.layoutErrorName', limit: SCENE_LIMITS.nameChars };
  }
  return { key: 'scenes.templateInvalid' };
}

function templateChoicePayload(
  choice: SceneTemplateChoice,
  partyId: string,
  name: string,
): SceneTemplatePayload | null {
  if (choice.kind === 'builtin') {
    const template = getSceneTemplate(choice.id);
    return template ? instantiateSceneTemplate(template, { name }) : null;
  }
  if (choice.kind === 'user') {
    const template = readUserTemplates(
      browserUserTemplateStorage(),
      partyId,
    ).find((item) => item.id === choice.id);
    return template ? instantiateUserTemplate(template, { name }) : null;
  }
  return null;
}

export function useSceneSceneActions({
  partyId,
  readOnly,
  list,
  createContext,
  library,
  openSceneEditor,
  loadList,
}: SceneActionsDeps) {
  const { t } = useTranslation();
  const { toast } = useToast();

  const reportLayoutError = useCallback(
    (
      error: unknown,
      titleKey: TranslationKey = 'scenes.saveError',
      context?: {
        canvas?: { cols: number; rows: number };
        locationName?: string;
      },
    ): void => {
      const notice: LayoutNotice = layoutErrorNotice(error, undefined, context);
      toast({
        variant: 'destructive',
        title: t(titleKey),
        description: t(notice.key, notice.vars),
      });
    },
    [t, toast],
  );

  /**
   * Поставить только что созданную сцену в её родителя: глава — напрямую,
   * локация — в свободную клетку по свежему списку (гонку добьёт `placeScene`).
   * Ошибка раскладки сцену не теряет: список перечитывается, причина — тостом.
   */
  const placeCreatedScene = useCallback(
    async (
      created: SceneRecord,
      target:
        | { kind: 'chapter'; chapterId: string }
        | { kind: 'location'; locationId: string }
        | null,
      titleKey: TranslationKey = 'scenes.saveError',
      context?: {
        canvas?: { cols: number; rows: number };
        locationName?: string;
      },
    ): Promise<void> => {
      if (!target) return;
      try {
        if (target.kind === 'chapter') {
          const chapterId = target.chapterId;
          await library.placeScene(created.id, () => ({
            kind: 'chapter',
            chapterId,
          }));
          return;
        }
        const locationId = target.locationId;
        await library.placeScene(created.id, (fresh) => {
          const location = fresh.locations.find(
            (item) => item.id === locationId,
          );
          if (!location) return null;
          const spot = freePlacementFor(fresh, locationId, {
            cols: created.grid.cols,
            rows: created.grid.rows,
          });
          return spot
            ? { kind: 'location', locationId, x: spot.x, y: spot.y }
            : null;
        });
      } catch (error) {
        await loadList();
        reportLayoutError(error, titleKey, context);
      }
    },
    [library, loadList, reportLayoutError],
  );

  /**
   * Создать сцену: «Пустая сцена» (пресет размера, как раньше) или шаблон
   * (встроенный/пользовательский). Возвращает `true`, если сцена создана и
   * открыта в редакторе; диалог по этому флагу закрывается сам.
   */
  const createScene = useCallback(
    async (request: SceneCreateRequest): Promise<boolean> => {
      if (readOnly) return false;
      const locationForCreate =
        createContext.kind === 'location' ? library.currentLocation : null;
      if (createContext.kind === 'location') {
        if (!locationForCreate) {
          toast({
            variant: 'destructive',
            title: t('scenes.layoutErrorNotFound'),
          });
          return false;
        }
        if (locationForCreate.scenes.length >= SCENE_LIMITS.scenesPerLocation) {
          toast({
            variant: 'destructive',
            title: t('scenes.locationScenesLimit', {
              limit: SCENE_LIMITS.scenesPerLocation,
            }),
          });
          return false;
        }
      }
      const locationErrorContext = locationForCreate
        ? {
            canvas: {
              cols: locationForCreate.cols,
              rows: locationForCreate.rows,
            },
            locationName: locationForCreate.name,
          }
        : undefined;

      let payload: SceneTemplatePayload | null = null;
      try {
        if (request.template.kind === 'blank') {
          const grid = locationForCreate
            ? defaultLocationSceneGrid(locationForCreate, request.preset)
            : {
                cols: request.preset.cols,
                rows: request.preset.rows,
                unit: DEFAULT_GRID.unit,
                size: DEFAULT_GRID.size,
              };
          payload = {
            name: request.name,
            grid,
            background: locationForCreate?.background ?? 'stone-dark',
            texture: 'off',
            primitives: [],
            tokens: [],
          };
        } else {
          payload = templateChoicePayload(
            request.template,
            partyId,
            request.name,
          );
          if (!payload) {
            toast({
              variant: 'destructive',
              title: t(
                request.template.kind === 'user'
                  ? 'scenes.templateNotFound'
                  : 'scenes.templateInvalid',
              ),
            });
            return false;
          }
          if (locationForCreate) {
            if (
              payload.grid.cols > locationForCreate.cols ||
              payload.grid.rows > locationForCreate.rows
            ) {
              toast({
                variant: 'destructive',
                title: t('scenes.gridPresetNoFit', {
                  cols: locationForCreate.cols,
                  rows: locationForCreate.rows,
                }),
              });
              return false;
            }
            payload = {
              ...payload,
              grid: {
                cols: payload.grid.cols,
                rows: payload.grid.rows,
                unit: locationForCreate.grid.unit,
                size: locationForCreate.grid.size,
              },
              background: locationForCreate.background,
            };
          }
        }
      } catch (error) {
        const notice = templateErrorNotice(error);
        toast({
          variant: 'destructive',
          title: t(
            notice.key,
            notice.limit === undefined ? undefined : { limit: notice.limit },
          ),
        });
        return false;
      }
      if (!payload) return false;

      const createInput: SceneCreateInput = {
        name: payload.name,
        grid: payload.grid,
        background: payload.background,
        texture: payload.texture,
      };
      let created: SceneRecord;
      try {
        created = await createSceneForLayoutRequest(partyId, createInput);
      } catch (error) {
        await loadList();
        reportLayoutError(error);
        return false;
      }

      if (payload.primitives.length > 0 || payload.tokens.length > 0) {
        try {
          await patchSceneContentRequest(partyId, created.id, created.rev, {
            primitives: payload.primitives,
            tokens: payload.tokens,
          });
        } catch (error) {
          // Пустая сцена после сбоя PATCH не нужна: убираем её, чтобы в
          // библиотеке не остался «шаблон без содержимого».
          try {
            await deleteSceneRequest(partyId, created.id);
          } catch {
            // Удаление — страховка; исходную ошибку PATCH всё равно покажем.
          }
          await loadList();
          reportLayoutError(error, 'scenes.templateApplyError');
          return false;
        }
      }

      await library.refresh();
      await placeCreatedScene(
        created,
        createContext.kind === 'chapter'
          ? { kind: 'chapter', chapterId: createContext.chapterId }
          : createContext.kind === 'location'
            ? { kind: 'location', locationId: createContext.locationId }
            : null,
        'scenes.saveError',
        locationErrorContext,
      );
      openSceneEditor(created.id);
      return true;
    },
    [
      createContext,
      library,
      loadList,
      openSceneEditor,
      partyId,
      placeCreatedScene,
      readOnly,
      reportLayoutError,
      t,
      toast,
    ],
  );

  /**
   * Дублировать сцену: план ядра (новые id, без порталов, ссылки той же
   * таблицы сохраняются) → `POST` с настройками → `PATCH` с содержимым и
   * инициативой → та же локация/глава → открыть копию. В локации сначала
   * проверяем свободное место и лимит 20 сцен; гонку добьёт `placeScene`.
   */
  const duplicateScene = useCallback(
    async (sceneId: string): Promise<boolean> => {
      if (readOnly) return false;
      let source: SceneRecord | null;
      try {
        source = await fetchSceneRecord(partyId, sceneId);
      } catch {
        toast({ variant: 'destructive', title: t('scenes.saveError') });
        return false;
      }
      if (!source) {
        toast({
          variant: 'destructive',
          title: t('scenes.layoutErrorNotFound'),
        });
        return false;
      }
      let plan: SceneDuplicatePlan;
      try {
        plan = planSceneDuplicate(source);
      } catch (error) {
        const invalid =
          error instanceof SceneDuplicateError &&
          error.code === 'invalid-source';
        toast({
          variant: 'destructive',
          title: t(invalid ? 'scenes.duplicateInvalid' : 'scenes.actionLimit'),
        });
        return false;
      }
      const sourceLocationId = source.locationId;
      const sourceChapterId = source.chapterId;
      const targetLocation = sourceLocationId
        ? (list?.locations.find((item) => item.id === sourceLocationId) ?? null)
        : null;
      if (targetLocation) {
        if (targetLocation.scenes.length >= SCENE_LIMITS.scenesPerLocation) {
          toast({
            variant: 'destructive',
            title: t('scenes.locationScenesLimit', {
              limit: SCENE_LIMITS.scenesPerLocation,
            }),
          });
          return false;
        }
        const spot = list
          ? freePlacementFor(list, targetLocation.id, {
              cols: plan.grid.cols,
              rows: plan.grid.rows,
            })
          : null;
        if (!spot) {
          toast({
            variant: 'destructive',
            title: t('scenes.layoutErrorNoSpace'),
          });
          return false;
        }
      }

      let created: SceneRecord;
      try {
        created = await createSceneForLayoutRequest(partyId, {
          name: plan.name,
          grid: plan.grid,
          background: plan.background,
          texture: plan.texture,
        });
      } catch (error) {
        await loadList();
        reportLayoutError(error);
        return false;
      }
      try {
        await patchSceneContentRequest(partyId, created.id, created.rev, {
          primitives: plan.primitives,
          tokens: plan.tokens,
          ...(plan.initiative === undefined
            ? {}
            : { initiative: plan.initiative }),
        });
      } catch (error) {
        try {
          await deleteSceneRequest(partyId, created.id);
        } catch {
          // Удаление — страховка; покажем исходную ошибку PATCH.
        }
        await loadList();
        reportLayoutError(error, 'scenes.duplicateError');
        return false;
      }

      await library.refresh();
      await placeCreatedScene(
        created,
        sourceLocationId !== undefined
          ? { kind: 'location', locationId: sourceLocationId }
          : sourceChapterId !== undefined
            ? { kind: 'chapter', chapterId: sourceChapterId }
            : null,
      );
      toast({
        title: t('scenes.duplicateDone', { name: plan.name }),
      });
      openSceneEditor(created.id);
      return true;
    },
    [
      library,
      list,
      loadList,
      openSceneEditor,
      partyId,
      placeCreatedScene,
      readOnly,
      reportLayoutError,
      t,
      toast,
    ],
  );

  return { createScene, duplicateScene };
}

export type SceneSceneActions = ReturnType<typeof useSceneSceneActions>;
