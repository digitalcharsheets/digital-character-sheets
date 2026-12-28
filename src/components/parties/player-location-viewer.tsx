'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { SceneCanvas } from '@/components/scene/scene-canvas';
import {
  canvasMetrics,
  cellPointFromClient,
} from '@/components/scene/scene-canvas-math';
import { zoomView } from '@/components/scene/scene-canvas-view';
import {
  SCENE_VIEW_DEFAULT,
  SCENE_ZOOM_MAX,
  SCENE_ZOOM_MIN,
  type SceneView,
} from '@/components/scene/scene-editor-types';
import { useSceneFitFrame } from '@/components/scene/use-fit-view';
import {
  ViewerShell,
  ViewerZoomControls,
} from '@/components/scene/viewer-shell';
import { useTableResource } from '@/components/tables/data/use-table-resource';
import { useTranslation } from '@/context/language-context';
import { PARTY_TOPICS, partyEventsPath } from '@/lib/parties/shared';
import {
  buildLocationCompositeRecord,
  fitFrameAspect,
  fitFrameKey,
  flatContentBounds,
  toRenderModelFromRecord,
  type PlayerLocationView,
} from '@/lib/scene';

const VIEW_ROLE = 'floor' as const;

/**
 * ─── LANDMARK: PLAYER LOCATION VIEWER ────────────────────────────────────
 * Просмотр локации игроком: композитная карта всех её сцен на холсте
 * локации, без токенов, порталов, «В эфире» и обзора. Карта рисуется тем же
 * `SceneCanvas`/`SceneSvg`, что и сцена, поэтому пан/зум/«Вписать» и кадр по
 * контенту совпадают с просмотром сцены. Клик по области сцены открывает её
 * (родитель закрывает локацию и показывает сцену поверх).
 *
 * Кадр и камера — как у `SceneViewer`: панорама и зум локальны для просмотра
 * и не пишутся в стол; Esc/крестик закрывают, фокус возвращается на карточку.
 * Скрытая мастером локация отвечает 404 — просмотр закрывается, а не держит
 * устаревшую карту.
 */
export function PlayerLocationViewer({
  partyId,
  locationId,
  title,
  onClose,
  onOpenScene,
}: {
  partyId: string;
  locationId: string;
  /** Имя из списка: видно до загрузки деталей. */
  title: string;
  onClose: () => void;
  onOpenScene: (sceneId: string) => void;
}) {
  const { t } = useTranslation();
  const frameRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const pointerDown = useRef<{ x: number; y: number } | null>(null);
  const [view, setView] = useState<SceneView>(SCENE_VIEW_DEFAULT);

  const resource = useTableResource<{ location?: PlayerLocationView }>(
    `/api/parties/${partyId}/locations/visible/${encodeURIComponent(
      locationId,
    )}`,
    true,
    4000,
    {
      streamUrl: partyEventsPath(partyId),
      topics: [PARTY_TOPICS.scenes],
    },
  );
  const location = resource.data?.location ?? null;

  // Скрытую локацию сервер отдаёт 404: закрываем просмотр, чтобы не держать
  // устаревшую карту после того, как мастер снял видимость.
  useEffect(() => {
    if (resource.failed && location === null) onCloseRef.current();
  }, [location, resource.failed]);

  const composite = useMemo(
    () =>
      location
        ? buildLocationCompositeRecord(
            {
              id: location.id,
              name: location.name,
              cols: location.cols,
              rows: location.rows,
              grid: location.grid,
              background: location.background,
              scenes: location.scenes,
            },
            { includeTokens: false },
          )
        : null,
    [location],
  );
  const model = useMemo(
    () => (composite ? toRenderModelFromRecord(composite) : null),
    [composite],
  );
  const fitContent = useMemo(
    () => (model ? flatContentBounds(model) : null),
    [model],
  );
  const fitFrame = useSceneFitFrame(
    fitFrameKey(
      composite?.id ?? locationId,
      fitContent?.static ?? null,
      'flat',
    ),
    fitContent?.static ?? null,
    fitContent?.dynamic ?? null,
    { fit: 'content' },
  );
  const fittedAspect = fitFrameAspect({ bounds: fitFrame });
  const frameAspect =
    fittedAspect === null
      ? `${location?.cols ?? 48} / ${location?.rows ?? 32}`
      : String(fittedAspect);

  const zoomBy = (factor: number) =>
    setView((current) =>
      zoomView(
        current,
        Math.min(
          SCENE_ZOOM_MAX,
          Math.max(SCENE_ZOOM_MIN, current.zoom * factor),
        ),
        canvasMetrics(
          frameRef.current,
          composite?.grid ?? { cols: 48, rows: 32, unit: 'ft', size: 5 },
        ),
        composite?.grid ?? { cols: 48, rows: 32, unit: 'ft', size: 5 },
      ),
    );

  const openSceneAt = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!location || !composite) return;
    const down = pointerDown.current;
    pointerDown.current = null;
    if (
      down &&
      Math.hypot(event.clientX - down.x, event.clientY - down.y) > 8
    ) {
      return;
    }
    const canvas = frameRef.current?.querySelector<HTMLElement>(
      '[data-testid="scene-canvas"]',
    );
    if (!canvas) return;
    const metrics = canvasMetrics(canvas, composite.grid);
    const point = cellPointFromClient(event, metrics, view);
    if (!point) return;
    const hit = location.scenes.find(
      (scene) =>
        point.x >= scene.x &&
        point.x <= scene.x + scene.grid.cols &&
        point.y >= scene.y &&
        point.y <= scene.y + scene.grid.rows,
    );
    if (hit) {
      // Фокус на рамке карты: после закрытия сцены он вернётся сюда, а не
      // потеряется вместе с кликнутым местом карты.
      frameRef.current?.focus();
      onOpenScene(hit.id);
    }
  };

  if (typeof document === 'undefined') return null;
  return (
    <ViewerShell
      testId="player-location-viewer"
      ariaLabel={t('scenes.locationViewerTitle', {
        name: location?.name ?? title,
      })}
      closeTestId="player-location-viewer-close"
      closeLabel={t('scenes.viewerClose')}
      onClose={onClose}
      title={
        <div className="min-w-0">
          <p
            className="truncate text-sm font-semibold"
            data-testid="player-location-viewer-title"
          >
            {location?.name ?? title}
          </p>
          <p className="text-11px text-white/55">
            {t('scenes.playerLocationViewerHint')}
          </p>
        </div>
      }
      footer={
        <ViewerZoomControls
          zoom={view.zoom}
          onZoomIn={() => zoomBy(1.25)}
          onZoomOut={() => zoomBy(1 / 1.25)}
          onFit={() => setView(SCENE_VIEW_DEFAULT)}
        />
      }
    >
      {location && composite ? (
        <div
          ref={frameRef}
          tabIndex={-1}
          data-testid="player-location-viewer-frame"
          className="relative max-h-full w-full overflow-hidden rounded-xl shadow-2xl outline-none"
          style={{
            aspectRatio: frameAspect,
            maxWidth: 'min(100%, 1600px)',
            maxHeight: '100%',
          }}
          onPointerDown={(event) => {
            pointerDown.current = { x: event.clientX, y: event.clientY };
          }}
          onClick={openSceneAt}
        >
          <SceneCanvas
            scene={composite}
            renderModel={model ?? undefined}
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
          />
        </div>
      ) : (
        <div
          className="text-sm text-white/70"
          data-testid="player-location-loading"
        >
          {t('scenes.loading')}
        </div>
      )}
    </ViewerShell>
  );
}
