'use client';

import { useCallback } from 'react';

import { clampZoom } from '@/components/scene/scene-canvas-math';
import {
  SCENE_VIEW_DEFAULT,
  type SceneView,
} from '@/components/scene/scene-editor-types';

/**
 * Камера редактора: шаг масштаба кнопками, пресеты второй строки «Руки» и
 * сброс к вписыванию. Живёт отдельно от контроллера, чтобы он не превышал
 * бюджет строк. Пресет центрирует карту (`pan = 0`): это всегда допустимое
 * положение `clampPan`, а унаследованный от прошлого масштаба сдвиг сбивал бы
 * ожидаемый кадр.
 */
export function useSceneCamera({
  view,
  applyView,
}: {
  view: SceneView;
  applyView: (next: SceneView) => void;
}) {
  const zoomBy = useCallback(
    (factor: number) => {
      applyView({ ...view, zoom: clampZoom(view.zoom * factor) });
    },
    [applyView, view],
  );

  const zoomTo = useCallback(
    (percent: number) => {
      applyView({ ...SCENE_VIEW_DEFAULT, zoom: clampZoom(percent / 100) });
    },
    [applyView],
  );

  const resetView = useCallback(
    () => applyView(SCENE_VIEW_DEFAULT),
    [applyView],
  );

  return { zoomBy, zoomTo, resetView };
}
