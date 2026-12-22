'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * ─── LANDMARK: SCENE PREVIEW VIEW ─────────────────────────────────────────
 * Вид карты в предпросмотре сцены (`SceneViewer`): flat / skew / diorama.
 * Это настройка устройства мастера, отдельная от ТВ (`dcs-display-view`):
 * предпросмотр не должен переключать экран игроков и наоборот. Дефолт —
 * `flat`, как и был у просмотра до появления переключателя.
 *
 * До гидратации сохранённый выбор неизвестен, поэтому первый рендер всегда
 * `flat` (SSR и первый кадр совпадают); эффект дочитывает localStorage, как
 * у режима перекрытий. Чистые read/write вынесены для тестов storage.
 */
export type ScenePreviewViewMode = 'flat' | 'skew' | 'diorama';

export const SCENE_PREVIEW_VIEW_STORAGE_KEY = 'dcs-scene-preview-view';
export const SCENE_PREVIEW_VIEW_DEFAULT: ScenePreviewViewMode = 'flat';

export type PreviewViewStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function isScenePreviewViewMode(
  value: unknown,
): value is ScenePreviewViewMode {
  return value === 'flat' || value === 'skew' || value === 'diorama';
}

export function readScenePreviewView(
  storage: PreviewViewStorage | null | undefined,
): ScenePreviewViewMode {
  try {
    const value = storage?.getItem(SCENE_PREVIEW_VIEW_STORAGE_KEY);
    return isScenePreviewViewMode(value) ? value : SCENE_PREVIEW_VIEW_DEFAULT;
  } catch {
    return SCENE_PREVIEW_VIEW_DEFAULT;
  }
}

export function writeScenePreviewView(
  mode: ScenePreviewViewMode,
  storage: PreviewViewStorage | null | undefined,
): void {
  try {
    storage?.setItem(SCENE_PREVIEW_VIEW_STORAGE_KEY, mode);
  } catch {
    // Приватный режим или запрет storage: выбор живёт до перезагрузки.
  }
}

export function useScenePreviewViewMode(): {
  mode: ScenePreviewViewMode;
  selectView: (mode: ScenePreviewViewMode) => void;
} {
  const [mode, setMode] = useState<ScenePreviewViewMode>(
    SCENE_PREVIEW_VIEW_DEFAULT,
  );
  useEffect(() => {
    setMode(readScenePreviewView(window.localStorage));
  }, []);
  const selectView = useCallback((next: ScenePreviewViewMode) => {
    writeScenePreviewView(next, window.localStorage);
    setMode(next);
  }, []);
  return { mode, selectView };
}
