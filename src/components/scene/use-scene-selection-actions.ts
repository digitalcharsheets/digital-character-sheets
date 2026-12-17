'use client';

import { useCallback } from 'react';

import type { SceneSelection } from '@/components/scene/scene-editor-types';
import { groupSelectionFlags } from '@/components/scene/scene-group-selection';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import {
  closedPrimitiveIdsCrossedBySegment,
  expandSelectionToGroups,
  groupPrimitives,
  invertSceneSelection,
  isClosedPrimitive,
  mergePrimitives,
  primitiveIdsOf,
  selectAllSelection,
  selectionCount,
  splitClosedPrimitivesByLine,
  subtractFromPrimitives,
  ungroupPrimitives,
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
}: {
  scene: SceneRecord | null;
  selection: SceneSelection;
  setSelection: (selection: SceneSelection) => void;
  mutate: (next: SceneRecord) => void;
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
      const result =
        kind === 'merge'
          ? mergePrimitives(scene, ids)
          : subtractFromPrimitives(scene, baseId, ids);
      if (!result) {
        toast({ variant: 'destructive', title: t('scenes.booleanFailed') });
        return;
      }
      const before = new Set(scene.primitives.map((primitive) => primitive.id));
      const created = result.primitives
        .filter((primitive) => !before.has(primitive.id))
        .map((primitive) => primitive.id);
      mutate(result);
      setSelection(
        created.length === 0 ? null : { kind: 'primitive', ids: created },
      );
    },
    [mutate, scene, selection, setSelection, t, toast],
  );

  /**
   * Сгруппировать выбранные фигуры/метки. Выделение остаётся на участниках:
   * после операции расширяем его до групп, потому что перегруппировка может
   * перенести участников из старых групп в новую.
   */
  const groupSelection = useCallback(() => {
    if (!scene) return;
    if (primitiveIdsOf(selection).length < 2) return;
    const next = groupPrimitives(scene, primitiveIdsOf(selection));
    if (!next || next === scene) return;
    mutate(next);
    setSelection(expandSelectionToGroups(next, selection));
  }, [mutate, scene, selection, setSelection]);

  /**
   * Разгруппировать выбранное. Ядро снимает `groupId` у всех участников
   * затронутых групп, поэтому выделение расширяем до групп ДО операции:
   * иначе выбранный Ctrl+кликом один участник после разгруппировки оставил
   * бы остальных вне выделения.
   */
  const ungroupSelection = useCallback(() => {
    if (!scene) return;
    const ids = primitiveIdsOf(selection);
    if (ids.length === 0) return;
    const expanded = expandSelectionToGroups(scene, selection);
    const next = ungroupPrimitives(scene, ids);
    if (next === scene) return;
    mutate(next);
    setSelection(expanded);
  }, [mutate, scene, selection, setSelection]);

  /**
   * Разрез ножом по отрезку `a`—`b` (сырые мировые координаты). Если среди
   * выбранных есть замкнутые фигуры, режутся только они; иначе — все
   * замкнутые фигуры, которые пересёк отрезок. Обе части остаются, новые
   * части становятся выделением. Если резать нечего — подсказка тостом.
   */
  const applyKnife = useCallback(
    (a: ScenePoint, b: ScenePoint) => {
      if (!scene) return;
      const selectedIds = new Set(primitiveIdsOf(selection));
      const hasSelectedClosed = scene.primitives.some(
        (primitive) =>
          selectedIds.has(primitive.id) && isClosedPrimitive(primitive),
      );
      const targetIds = hasSelectedClosed
        ? primitiveIdsOf(selection)
        : closedPrimitiveIdsCrossedBySegment(scene, a, b);
      const result = splitClosedPrimitivesByLine(scene, targetIds, a, b);
      if (!result) {
        toast({ title: t('scenes.knifeNothing') });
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
