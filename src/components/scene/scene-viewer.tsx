'use client';

import { useMemo, useRef, useState } from 'react';

import { Pencil, Play } from 'lucide-react';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { SceneCanvas } from '@/components/scene/scene-canvas';
import { canvasMetrics } from '@/components/scene/scene-canvas-math';
import { zoomView } from '@/components/scene/scene-canvas-view';
import {
  SCENE_VIEW_DEFAULT,
  SCENE_ZOOM_MAX,
  SCENE_ZOOM_MIN,
  type SceneView,
} from '@/components/scene/scene-editor-types';
import {
  useScenePreviewViewMode,
  type ScenePreviewViewMode,
} from '@/components/scene/scene-preview-view';
import { SceneSvg } from '@/components/scene/scene-svg';
import { SceneViewSwitch } from '@/components/scene/scene-view-switch';
import { useSceneFitFrame } from '@/components/scene/use-fit-view';
import {
  useOcclusionMode,
  type OcclusionMode,
} from '@/components/scene/use-occlusion-mode';
import {
  ViewerShell,
  ViewerZoomControls,
} from '@/components/scene/viewer-shell';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import {
  dioramaContentBounds,
  fitFrameAspect,
  fitFrameKey,
  flatContentBounds,
  skewContentBounds,
  toRenderModelFromRecord,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneRenderModel,
} from '@/lib/scene';

const VIEW_ROLE: ScenePrimitiveRole = 'floor';

/**
 * ─── LANDMARK: SCENE VIEWER ───────────────────────────────────────────────
 * Полноэкранный read-only просмотр сцены: только карта, зум (кнопки и
 * колесо), панорама перетаскиванием и «вписать». Инструменты и панели
 * свойств сюда не попадают — редактирование живёт в отдельном полноэкранном
 * редакторе; у мастера в шапке есть кнопка перехода в него. Esc/крестик
 * закрывают и возвращают фокус на карточку.
 */
export function SceneViewer({
  scene,
  memberColors,
  renderModel,
  occlusionMode: explicitOcclusionMode,
  onClose,
  onEdit,
  onRun,
  onToggleOcclusion,
}: {
  scene: SceneRecord;
  memberColors?: Record<string, string>;
  /**
   * Готовая модель для read-only просмотра: у игрока это allowlist-вид с
   * цветом PC и HP-кольцами, которых нет в записи сцены. Мастеру не нужна —
   * его карта собирается из записи и `memberColors`.
   */
  renderModel?: SceneRenderModel;
  /** Режим перекрытий устройства; без пропа читается общий localStorage. */
  occlusionMode?: OcclusionMode;
  onClose: () => void;
  /** Мастеру — переход в редактор прямо из просмотра; у игрока его нет. */
  onEdit?: () => void;
  /** Мастеру — «Вести игру» с этой сценой; у игрока кнопки нет. */
  onRun?: () => void;
  /** Мастеру — рентген из просмотра меняет тот же режим, что и редактор. */
  onToggleOcclusion?: () => void;
}) {
  const { t } = useTranslation();
  const { mode: localOcclusionMode, toggle: localToggleOcclusion } =
    useOcclusionMode();
  const occlusionMode = explicitOcclusionMode ?? localOcclusionMode;
  const toggleOcclusion = onToggleOcclusion ?? localToggleOcclusion;
  // Виды и рентген — только у мастера; игроку просмотр всегда плоский.
  const canSwitchViews = Boolean(onEdit);
  const { mode: previewView, selectView } = useScenePreviewViewMode();
  const mapView: ScenePreviewViewMode = canSwitchViews ? previewView : 'flat';
  // Модель для кадра — та же, что соберёт read-only канвас: иначе рамка
  // просмотрщика разошлась бы с viewBox карты. Гибридный кадр расширяется
  // токенами так же, как внутри `SceneSvg`, поэтому аспект рамки следует за
  // фактическим кадром (с минимальным кадром 6×6 и полями).
  const fitModel = useMemo(
    () => renderModel ?? toRenderModelFromRecord(scene, memberColors),
    [memberColors, renderModel, scene],
  );
  // Кадр — по bounds выбранного вида: у скоса и диорамы своя проекция, и
  // рамка просмотра обязана совпадать с viewBox рендерера (иначе карта
  // «плавает» в полях при переключении вида).
  const fitContent = useMemo(() => {
    if (mapView === 'skew') return skewContentBounds(fitModel);
    if (mapView === 'diorama') return dioramaContentBounds(fitModel);
    return flatContentBounds(fitModel);
  }, [fitModel, mapView]);
  const fitFrame = useSceneFitFrame(
    fitFrameKey(scene.id, fitContent.static, mapView),
    fitContent.static,
    fitContent.dynamic,
    { fit: 'content' },
  );
  const fittedAspect = fitFrameAspect({ bounds: fitFrame });
  const frameAspect =
    fittedAspect === null
      ? `${scene.grid.cols} / ${scene.grid.rows}`
      : String(fittedAspect);
  const [view, setView] = useState<SceneView>(SCENE_VIEW_DEFAULT);
  // Рамка канваса: по её метрикам кнопки зума поджимают панораму, как колесо.
  const frameRef = useRef<HTMLDivElement | null>(null);

  const zoomBy = (factor: number) =>
    setView((current) =>
      zoomView(
        current,
        Math.min(
          SCENE_ZOOM_MAX,
          Math.max(SCENE_ZOOM_MIN, current.zoom * factor),
        ),
        canvasMetrics(frameRef.current, scene.grid),
        scene.grid,
      ),
    );
  if (typeof document === 'undefined') return null;
  return (
    <ViewerShell
      testId="scene-viewer"
      ariaLabel={t('scenes.viewerTitle', { name: scene.name })}
      closeTestId="scene-viewer-close"
      closeLabel={t('scenes.viewerClose')}
      onClose={onClose}
      rootData={{
        'data-occlusion-mode': occlusionMode,
        'data-fit': 'content',
      }}
      title={
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{scene.name}</p>
          <p className="text-11px text-white/55">{t('scenes.viewerHint')}</p>
        </div>
      }
      actions={
        <>
          {onRun ? (
            <Button
              type="button"
              size="sm"
              onClick={onRun}
              aria-label={t('scenes.runSceneNamed', { name: scene.name })}
              title={t('scenes.runSceneNamed', { name: scene.name })}
              data-testid="scene-viewer-run"
            >
              <Play className="mr-1.5 h-4 w-4" aria-hidden />
              <span className="hidden md:inline">{t('scenes.runScene')}</span>
            </Button>
          ) : null}
          {onEdit ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onEdit}
              className="border-white/20 bg-white/5 text-white hover:bg-white/15 hover:text-white"
              data-testid="scene-viewer-edit"
            >
              <Pencil className="mr-1.5 h-4 w-4" aria-hidden />
              {t('scenes.openEditor')}
            </Button>
          ) : null}
        </>
      }
      footer={
        <>
          {canSwitchViews ? (
            <SceneViewSwitch
              view={mapView}
              onSelectView={selectView}
              occlusionMode={occlusionMode}
              onToggleOcclusion={toggleOcclusion}
            />
          ) : null}
          {mapView === 'flat' ? (
            <ViewerZoomControls
              zoom={view.zoom}
              onZoomIn={() => zoomBy(1.25)}
              onZoomOut={() => zoomBy(1 / 1.25)}
              onFit={() => setView(SCENE_VIEW_DEFAULT)}
            />
          ) : null}
        </>
      }
    >
      <div
        ref={frameRef}
        data-testid="scene-viewer-frame"
        data-fit="content"
        data-view={mapView}
        className="relative max-h-full w-full overflow-hidden rounded-xl shadow-2xl"
        style={{
          aspectRatio: frameAspect,
          maxWidth: 'min(100%, 1600px)',
          maxHeight: '100%',
        }}
      >
        {mapView === 'skew' ? (
          <SceneSvg
            scene={fitModel}
            view="skew"
            fit="content"
            occlusionMode={occlusionMode}
            className="h-full w-full"
          />
        ) : mapView === 'diorama' ? (
          <DioramaSvg
            scene={fitModel}
            fit="content"
            occlusionMode={occlusionMode}
            className="h-full w-full"
          />
        ) : (
          <SceneCanvas
            scene={scene}
            tool="select"
            role={VIEW_ROLE}
            selection={null}
            view={view}
            readOnly
            wheelZoom
            panOnDrag
            fit="content"
            onChange={() => undefined}
            onSelect={() => undefined}
            onViewChange={setView}
            memberColors={memberColors}
            renderModel={renderModel}
            occlusionMode={occlusionMode}
          />
        )}
      </div>
    </ViewerShell>
  );
}
