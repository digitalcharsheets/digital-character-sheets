'use client';

import { useState } from 'react';

import { useIsomorphicLayoutEffect } from '@/hooks/use-isomorphic-layout-effect';
import {
  displayMotionSnapshot,
  planDisplayTokenMotion,
} from '@/lib/display/motion';
import type { DisplaySceneView, DisplayViewMode } from '@/lib/parties/shared';
import {
  createTokenMotionStore,
  prefersReducedMotion,
  type SceneTokenMotion,
  type TokenMotionStore,
} from '@/lib/scene';

/**
 * ─── LANDMARK: DISPLAY SCENE MOTION ───────────────────────────────────────
 * Держит предыдущий снимок сцены и вида для публичного экрана и превращает
 * каждый новый payload в батч движения или сброс. Слой движения не хранит
 * промежуточные координаты: сравниваются только `id/x/y/size` из payload.
 *
 * Смена сцены/вида, первый кадр и ресинк дают `reset`, поэтому токен не
 * переезжает между разными кадрами. Источник передаётся рендереру один раз:
 * его содержимое обновляется подпиской, а не пропсом, и `React.memo` не
 * пересобирает проекцию на каждом движении.
 */
interface MotionState {
  readonly scene: DisplaySceneView | null;
  readonly view: DisplayViewMode;
  readonly motion: SceneTokenMotion | null;
}

export function useDisplaySceneMotion(
  scene: DisplaySceneView | null,
  view: DisplayViewMode,
  snapshot: boolean,
): TokenMotionStore {
  const [store] = useState<TokenMotionStore>(() => createTokenMotionStore());
  const [state, setState] = useState<MotionState>(() => ({
    scene,
    view,
    motion: null,
  }));

  // Обновление состояния во время рендера безопасно: условие опирается на
  // ссылки сцены и строку вида, а после обновления сравнение ложно. Так
  // рендерер получает батч в том же коммите, что и новые координаты.
  if (scene !== state.scene || view !== state.view) {
    const motion = planDisplayTokenMotion(
      displayMotionSnapshot(state.scene, state.view),
      displayMotionSnapshot(scene, view),
      { snapshot, reducedMotion: prefersReducedMotion() },
    );
    setState({ scene, view, motion });
  }

  useIsomorphicLayoutEffect(() => {
    if (state.motion) store.publish(state.motion);
  }, [store, state.motion]);

  return store;
}
