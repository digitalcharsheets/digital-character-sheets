'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { Maximize2, Minus, Pencil, Play, Plus, X } from 'lucide-react';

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
const VIEWER_SHELL = '#15171d'; // ui-kit: allow — фон read-only просмотра, вне палитры темы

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
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  // Рамка канваса: по её метрикам кнопки зума поджимают панораму, как колесо.
  const frameRef = useRef<HTMLDivElement | null>(null);
  const previousFocus = useRef<Element | null>(null);
  // Свежий `onClose` читается из ref: эффект фокуса/overflow/trap должен
  // жить от монтирования до размонтирования и не перезапускаться, когда
  // родитель перерисовался с новой ссылкой на колбэк.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    previousFocus.current = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !rootRef.current) return;
      const items = Array.from(
        rootRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
      if (items.length === 0) return;
      const current = document.activeElement;
      const index = items.indexOf(current as HTMLElement);
      if (event.shiftKey && (index <= 0 || current === rootRef.current)) {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (!event.shiftKey && index === items.length - 1) {
        event.preventDefault();
        items[0].focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      const target = previousFocus.current;
      if (target instanceof HTMLElement) target.focus();
    };
  }, []);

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
  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={t('scenes.viewerTitle', { name: scene.name })}
      className="fixed inset-0 z-50 flex flex-col"
      data-testid="scene-viewer"
      data-occlusion-mode={occlusionMode}
      data-fit="content"
      style={{ backgroundColor: VIEWER_SHELL }}
    >
      <header className="flex h-14 flex-none items-center gap-3 border-b border-white/10 px-4 text-white">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{scene.name}</p>
          <p className="text-11px text-white/55">{t('scenes.viewerHint')}</p>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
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
          <Button
            ref={closeRef}
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('scenes.viewerClose')}
            onClick={onClose}
            className="text-white hover:bg-white/15 hover:text-white"
            data-testid="scene-viewer-close"
          >
            <X className="h-5 w-5" aria-hidden />
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 items-center justify-center p-4 md:p-6">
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
      </div>

      <footer className="flex h-14 flex-none items-center justify-center gap-3 border-t border-white/10 px-3 text-white">
        {canSwitchViews ? (
          <SceneViewSwitch
            view={mapView}
            onSelectView={selectView}
            occlusionMode={occlusionMode}
            onToggleOcclusion={toggleOcclusion}
          />
        ) : null}
        {mapView === 'flat' ? (
          <>
            <div className="flex items-center overflow-hidden rounded-lg border border-white/15 bg-white/5">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-white hover:bg-white/15 hover:text-white"
                aria-label={t('scenes.zoomOut')}
                onClick={() => zoomBy(1 / 1.25)}
              >
                <Minus className="h-4 w-4" aria-hidden />
              </Button>
              <span className="min-w-14 text-center text-xs font-semibold tabular-nums">
                {Math.round(view.zoom * 100)}%
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-white hover:bg-white/15 hover:text-white"
                aria-label={t('scenes.zoomIn')}
                onClick={() => zoomBy(1.25)}
              >
                <Plus className="h-4 w-4" aria-hidden />
              </Button>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-white hover:bg-white/15 hover:text-white"
              onClick={() => setView(SCENE_VIEW_DEFAULT)}
            >
              <Maximize2 className="mr-1.5 h-4 w-4" aria-hidden />
              {t('scenes.zoomFit')}
            </Button>
          </>
        ) : null}
      </footer>
    </div>,
    document.body,
  );
}
