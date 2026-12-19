'use client';

import { useCallback } from 'react';

import { booleanFailureToastKey } from '@/components/scene/boolean-feedback';
import type {
  KnifeWindowSize,
  SceneSelection,
} from '@/components/scene/scene-editor-types';
import {
  groupSelectionFlags,
  isMixedSelection,
} from '@/components/scene/scene-group-selection';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import {
  booleanOperation,
  expandSelectionToGroups,
  expandSelectionToTokenGroups,
  groupPrimitives,
  groupTokens,
  invertSceneSelection,
  isKnifeEligible,
  knifePrimitiveIdsCrossedBySegment,
  primitiveIdsOf,
  selectAllSelection,
  selectionCount,
  splitClosedPrimitivesByLine,
  tokenIdsOf,
  ungroupPrimitives,
  ungroupTokens,
  type KnifeMode,
  type ScenePoint,
  type SceneRecord,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE SELECTION ACTIONS ────────────────────────────────────
 * Действия над выделением, общие для второй строки тулбара, шорткатов и
 * инспектора: выбрать всё, инвертировать, снять, удалить (в контроллере),
 * булевы операции, группировка и разрез ножом. Вынесены из `use-scene-editor`,
 * чтобы контроллер не превышал бюджет 800 строк.
 */
export function useSceneSelectionActions({
  scene,
  selection,
  setSelection,
  mutate,
  knifeMode = 'split',
  knifeWindowSize = 1,
}: {
  scene: SceneRecord | null;
  selection: SceneSelection;
  setSelection: (selection: SceneSelection) => void;
  mutate: (next: SceneRecord) => void;
  knifeMode?: KnifeMode;
  knifeWindowSize?: KnifeWindowSize;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();

  const objectCount = scene ? scene.primitives.length + scene.tokens.length : 0;
  const hasObjects = objectCount > 0;
  const canSelectAll = hasObjects && selectionCount(selection) < objectCount;
  const { canGroup, canUngroup } = scene
    ? groupSelectionFlags(scene, selection)
    : { canGroup: false, canUngroup: false };

  const selectAll = useCallback(() => {
    if (!scene) return;
    setSelection(selectAllSelection(scene));
  }, [scene, setSelection]);

  const invertSelection = useCallback(() => {
    if (!scene) return;
    setSelection(invertSceneSelection(scene, selection));
  }, [scene, selection, setSelection]);

  const clearSelection = useCallback(() => {
    setSelection(null);
  }, [setSelection]);

  const applyBoolean = useCallback(
    (kind: 'merge' | 'subtract', baseId?: string) => {
      if (!scene) return;
      const ids = primitiveIdsOf(selection);
      if (ids.length < 2) return;
      // Rich API точного CSG: причина отказа решает текст тоста, а сцена и
      // выделение при ошибке остаются как были (никакого mutate).
      const result = booleanOperation(scene, {
        kind,
        ids,
        ...(kind === 'subtract' && baseId !== undefined ? { baseId } : {}),
      });
      if (!result.ok) {
        toast({
          variant: 'destructive',
          title: t(booleanFailureToastKey(result.reason)),
        });
        return;
      }
      mutate(result.scene);
      setSelection(
        result.createdIds.length === 0
          ? null
          : { kind: 'primitive', ids: result.createdIds },
      );
    },
    [mutate, scene, selection, setSelection, t, toast],
  );

  /**
   * Сгруппировать выбранные фигуры/метки или токены. Группы однородны:
   * смешанный выбор отклоняется с подсказкой и не трогает существующие
   * группы. Выделение остаётся на участниках: после операции расширяем его
   * до групп, потому что перегруппировка может перенести участников из
   * старых групп в новую.
   */
  const groupSelection = useCallback(() => {
    if (!scene) return;
    if (isMixedSelection(selection)) {
      toast({ title: t('scenes.groupMixedHint') });
      return;
    }
    const primitiveIds = primitiveIdsOf(selection);
    if (primitiveIds.length >= 2) {
      const next = groupPrimitives(scene, primitiveIds);
      if (!next || next === scene) return;
      mutate(next);
      setSelection(expandSelectionToGroups(next, selection));
      return;
    }
    const tokenIds = tokenIdsOf(selection);
    if (tokenIds.length < 2) return;
    const next = groupTokens(scene, tokenIds);
    if (!next || next === scene) return;
    mutate(next);
    setSelection(expandSelectionToTokenGroups(next, selection));
  }, [mutate, scene, selection, setSelection, t, toast]);

  /**
   * Разгруппировать выбранное. Ядро снимает `groupId` у всех участников
   * затронутых групп, поэтому выделение расширяем до групп ДО операции:
   * иначе выбранный Ctrl+кликом один участник после разгруппировки оставил
   * бы остальных вне выделения. Смешанный выбор — отказ с подсказкой.
   */
  const ungroupSelection = useCallback(() => {
    if (!scene) return;
    if (isMixedSelection(selection)) {
      toast({ title: t('scenes.groupMixedHint') });
      return;
    }
    const primitiveIds = primitiveIdsOf(selection);
    if (primitiveIds.length > 0) {
      const expanded = expandSelectionToGroups(scene, selection);
      const next = ungroupPrimitives(scene, primitiveIds);
      if (next === scene) return;
      mutate(next);
      setSelection(expanded);
      return;
    }
    const tokenIds = tokenIdsOf(selection);
    if (tokenIds.length === 0) return;
    const expanded = expandSelectionToTokenGroups(scene, selection);
    const next = ungroupTokens(scene, tokenIds);
    if (!next || next === scene) return;
    mutate(next);
    setSelection(expanded);
  }, [mutate, scene, selection, setSelection, t, toast]);

  /**
   * Нож по отрезку `a`—`b` (сырые мировые координаты). Режим и ширина проёма
   * приходят из второй строки тулбара: `split` режет геометрию, `window`
   * вырубает проём в стенах и щель в заливках. Сначала используются
   * подходящие режиму участники выделения, иначе — все пересечённые
   * отрезком. Неподходящие участники выделения (например, метка) игнорируются,
   * а не блокируют разрез. Новые части становятся выделением.
   *
   * `null` — «ничего не задето» (тост `scenes.knifeNothing`); результат с
   * `failure: 'geometry'` — геометрический сбой, операция отменена целиком:
   * сцена и выделение не меняются, тост отдельный (`scenes.knifeGeometryFailed`),
   * чтобы ошибка не выглядела как промах.
   */
  const applyKnife = useCallback(
    (a: ScenePoint, b: ScenePoint) => {
      if (!scene) return;
      const options = { mode: knifeMode, windowSize: knifeWindowSize };
      const selectedIds = new Set(primitiveIdsOf(selection));
      const selectedTargets = scene.primitives
        .filter(
          (primitive) =>
            selectedIds.has(primitive.id) &&
            isKnifeEligible(primitive, knifeMode),
        )
        .map((primitive) => primitive.id);
      const targetIds =
        selectedTargets.length > 0
          ? selectedTargets
          : knifePrimitiveIdsCrossedBySegment(scene, a, b, {
              mode: knifeMode,
            });
      const result = splitClosedPrimitivesByLine(
        scene,
        targetIds,
        a,
        b,
        options,
      );
      if (!result) {
        toast({ title: t('scenes.knifeNothing') });
        return;
      }
      if (result.failure === 'geometry') {
        toast({
          variant: 'destructive',
          title: t('scenes.knifeGeometryFailed'),
        });
        return;
      }
      mutate(result.scene);
      setSelection(
        result.createdIds.length === 0
          ? null
          : { kind: 'primitive', ids: result.createdIds },
      );
    },
    [
      knifeMode,
      knifeWindowSize,
      mutate,
      scene,
      selection,
      setSelection,
      t,
      toast,
    ],
  );

  return {
    selectAll,
    invertSelection,
    clearSelection,
    applyBoolean,
    groupSelection,
    ungroupSelection,
    applyKnife,
    canSelectAll,
    canInvertSelection: hasObjects,
    canGroup,
    canUngroup,
  };
}
