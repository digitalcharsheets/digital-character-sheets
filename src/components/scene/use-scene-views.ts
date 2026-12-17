'use client';

import { useCallback, useState } from 'react';

import type { SceneView } from './scene-editor-types';
import {
  browserSceneViewStorage,
  readStoredSceneView,
  removeStoredSceneView,
  writeStoredSceneView,
} from './scene-view-storage';

/**
 * ─── LANDMARK: SCENE VIEWS ────────────────────────────────────────────────
 * Камера (pan/zoom) каждой сцены в редакторе: в памяти — для переключения
 * сцен за сессию, в localStorage — чтобы вид пережил перезаход в раздел и
 * перезагрузку. Точный кламп панорамы по контейнеру делает канвас, когда
 * появляются метрики; здесь вид только читается и пишется.
 */
export function useSceneViews(partyId: string) {
  const [views, setViews] = useState<Record<string, SceneView>>({});

  /** Восстановить камеру сцены из localStorage; вызывается до показа сцены. */
  const restoreView = useCallback(
    (sceneId: string) => {
      const stored = readStoredSceneView(
        browserSceneViewStorage(),
        partyId,
        sceneId,
      );
      if (!stored) return;
      setViews((current) => ({ ...current, [sceneId]: stored }));
    },
    [partyId],
  );

  /**
   * Запомнить камеру сцены в памяти и в localStorage. Вызывается на каждый
   * applyView, поэтому при смене сцены старая уже сохранена.
   */
  const saveView = useCallback(
    (sceneId: string, view: SceneView) => {
      setViews((current) => ({ ...current, [sceneId]: view }));
      writeStoredSceneView(browserSceneViewStorage(), partyId, sceneId, view);
    },
    [partyId],
  );

  /** Забыть камеру удалённой сцены: и в памяти, и в localStorage. */
  const forgetView = useCallback(
    (sceneId: string) => {
      removeStoredSceneView(browserSceneViewStorage(), partyId, sceneId);
      setViews((current) => {
        if (!(sceneId in current)) return current;
        const next = { ...current };
        delete next[sceneId];
        return next;
      });
    },
    [partyId],
  );

  return { views, restoreView, saveView, forgetView };
}
