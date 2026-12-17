'use client';

import { useCallback } from 'react';

import type { SceneSelection } from '@/components/scene/scene-editor-types';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import {
  invertSceneSelection,
  mergePrimitives,
  primitiveIdsOf,
  selectAllSelection,
  selectionCount,
  subtractFromPrimitives,
  type SceneRecord,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE SELECTION ACTIONS ────────────────────────────────────
 * Действия над выделением, общие для второй строки тулбара, шорткатов и
 * инспектора: выбрать всё, инвертировать, снять, удалить (в контроллере) и
 * булевы операции. Вынесены из `use-scene-editor`, чтобы контроллер не
 * превышал бюджет 800 строк.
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

  return {
    selectAll,
    invertSelection,
    clearSelection,
    applyBoolean,
    canSelectAll,
    canInvertSelection: hasObjects,
  };
}
