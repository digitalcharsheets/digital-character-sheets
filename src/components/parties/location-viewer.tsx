'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { Map as MapIcon } from 'lucide-react';

import { SceneCanvas } from '@/components/scene/scene-canvas';
import {
  canvasMetrics,
  cellPointFromClient,
  clientFromCellPoint,
} from '@/components/scene/scene-canvas-math';
import { zoomView } from '@/components/scene/scene-canvas-view';
import { fetchSceneRecord } from '@/components/scene/scene-client';
import {
  SCENE_VIEW_DEFAULT,
  SCENE_ZOOM_MAX,
  SCENE_ZOOM_MIN,
  type SceneView,
} from '@/components/scene/scene-editor-types';
import { ScenePortalMarkers } from '@/components/scene/scene-portal-markers';
import { useSceneFitFrame } from '@/components/scene/use-fit-view';
import {
  ViewerShell,
  ViewerZoomControls,
} from '@/components/scene/viewer-shell';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import type { PartyLocationRecord } from '@/lib/parties/shared';
import {
  buildLocationCompositeRecord,
  fitFrameAspect,
  fitFrameKey,
  flatContentBounds,
  toRenderModelFromRecord,
  type CompositeLocationScene,
  type ScenePortal,
  type SceneRecord,
  type SceneSummaryView,
} from '@/lib/scene';

/**
 * ─── LANDMARK: LOCATION VIEWER ────────────────────────────────────────────
 * Полноэкранный read-only просмотр локации мастера на общем каркасе
 * `ViewerShell` (тот же шелл, шапка, футер зума и «Вписать», что у
 * `SceneViewer`): композитная карта всех сцен локации на холсте локации
 * рисуется тем же `SceneCanvas`/`SceneSvg`, что и сцена. Токены (включая
 * скрытые), HP и маркеры переходов — только у мастера; статус эфира один, в
 * шапке; клик по области сцены открывает `SceneViewer` поверх, «Открыть
 * обзор» уводит в редактор локации.
 *
 * Записи сцен (примитивы, токены, порталы) читаются по id размещённых сцен:
 * `LocationViewer` открывается из библиотеки/обзора, где есть только сводки.
 * Пока они грузятся, показываем загрузку, чтобы карта не «мигала» пустым
 * холстом. Кадр — по контенту композита, как у сцены; pan/zoom локальны.
 */
const VIEW_ROLE = 'floor' as const;

export function LocationViewer({
  partyId,
  location,
  scenes,
  activeSceneId,
  onOpenScene,
  onOpenOverview,
  onClose,
}: {
  partyId: string;
  location: PartyLocationRecord;
  /** Все сцены стола: по ним собираются подписи и статус эфира. */
  scenes: readonly SceneSummaryView[];
  activeSceneId: string | null;
  onOpenScene?: (sceneId: string) => void;
  onOpenOverview: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const frameRef = useRef<HTMLDivElement | null>(null);
  const pointerDown = useRef<{ x: number; y: number } | null>(null);
  const [view, setView] = useState<SceneView>(SCENE_VIEW_DEFAULT);
  const [records, setRecords] = useState<SceneRecord[] | null>(null);
  const [portalPositions, setPortalPositions] = useState<
    ReadonlyMap<string, { left: number; top: number }>
  >(new Map());

  // Состав сцен — строкой, чтобы эффект не перезапускался на каждый новый
  // объект `location` при опросе/перерисовке родителя.
  const placementKey = location.scenes
    .map((placement) => `${placement.sceneId}@${placement.x},${placement.y}`)
    .join('|');

  useEffect(() => {
    let cancelled = false;
    const ids = placementKey
      ? placementKey.split('|').map((item) => item.split('@')[0])
      : [];
    void (async () => {
      const loaded = await Promise.all(
        ids.map((id) => fetchSceneRecord(partyId, id).catch(() => null)),
      );
      if (cancelled) return;
      setRecords(
        loaded.filter((record): record is SceneRecord => record !== null),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [partyId, placementKey]);

  const compositeScenes = useMemo<CompositeLocationScene[]>(() => {
    if (!records) return [];
    const byId = new Map(records.map((record) => [record.id, record]));
    const result: CompositeLocationScene[] = [];
    for (const placement of location.scenes) {
      const record = byId.get(placement.sceneId);
      if (!record) continue;
      result.push({
        id: record.id,
        name: record.name,
        x: placement.x,
        y: placement.y,
        grid: record.grid,
        background: record.background,
        texture: record.texture,
        primitives: record.primitives,
        tokens: record.tokens,
      });
    }
    return result;
  }, [location.scenes, records]);

  const composite = useMemo(
    () =>
      records
        ? buildLocationCompositeRecord(
            {
              id: location.id,
              name: location.name,
              cols: location.cols,
              rows: location.rows,
              grid: location.grid,
              background: location.background,
              scenes: compositeScenes,
            },
            { includeTokens: true },
          )
        : null,
    [compositeScenes, location, records],
  );

  // Переходы: координаты портала локальны сцене, на композите сдвигаем на её
  // позицию в холсте локации. Цели берём из загруженных записей.
  const portals = useMemo<ScenePortal[]>(() => {
    if (!records) return [];
    const byId = new Map(records.map((record) => [record.id, record]));
    const result: ScenePortal[] = [];
    for (const placement of location.scenes) {
      const record = byId.get(placement.sceneId);
      if (!record?.portals) continue;
      for (const portal of record.portals) {
        result.push({
          ...portal,
          x: placement.x + portal.x,
          y: placement.y + portal.y,
        });
      }
    }
    return result;
  }, [location.scenes, records]);
  const targetNames = useMemo(
    () => Object.fromEntries(scenes.map((scene) => [scene.id, scene.name])),
    [scenes],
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
      composite?.id ?? location.id,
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
      ? `${location.cols} / ${location.rows}`
      : String(fittedAspect);

  // Позиции маркеров переходов поверх канваса: пересчитываются при смене
  // камеры, размера окна и загрузке записей (метрики канваса + pan/zoom).
  useEffect(() => {
    const sync = () => {
      const canvas = frameRef.current?.querySelector<HTMLElement>(
        '[data-testid="scene-canvas"]',
      );
      if (!canvas || !composite || portals.length === 0) {
        setPortalPositions(new Map());
        return;
      }
      const metrics = canvasMetrics(canvas, composite.grid);
      const raw = portals.map((portal) => ({
        id: portal.id,
        ...clientFromCellPoint({ x: portal.x, y: portal.y }, metrics, view),
      }));
      // Встречные переходы двух соседних сцен стоят в одной точке границы:
      // разводим близкие подписи по вертикали, чтобы pill'ы не наезжали.
      const clusters: (typeof raw)[] = [];
      for (const item of raw) {
        const cluster = clusters.find(
          (group) =>
            Math.abs(group[0].left - item.left) < 100 &&
            Math.abs(group[0].top - item.top) < 44,
        );
        if (cluster) cluster.push(item);
        else clusters.push([item]);
      }
      const next = new Map<string, { left: number; top: number }>();
      for (const cluster of clusters) {
        cluster.sort((left, right) => left.id.localeCompare(right.id));
        cluster.forEach((item, index) => {
          next.set(item.id, {
            left: item.left,
            top: item.top + (index - (cluster.length - 1) / 2) * 28,
          });
        });
      }
      setPortalPositions(next);
    };
    sync();
    const canvas = frameRef.current?.querySelector<HTMLElement>(
      '[data-testid="scene-canvas"]',
    );
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync);
    if (canvas) observer?.observe(canvas);
    window.addEventListener('resize', sync);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', sync);
    };
  }, [composite, portals, view]);

  const zoomBy = (factor: number) => {
    if (!composite) return;
    setView((current) =>
      zoomView(
        current,
        Math.min(
          SCENE_ZOOM_MAX,
          Math.max(SCENE_ZOOM_MIN, current.zoom * factor),
        ),
        canvasMetrics(frameRef.current, composite.grid),
        composite.grid,
      ),
    );
  };

  const openSceneAt = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!composite) return;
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
    const hit = location.scenes.find((placement) => {
      const scene = compositeScenes.find(
        (item) => item.id === placement.sceneId,
      );
      if (!scene) return false;
      return (
        point.x >= placement.x &&
        point.x <= placement.x + scene.grid.cols &&
        point.y >= placement.y &&
        point.y <= placement.y + scene.grid.rows
      );
    });
    if (hit) {
      frameRef.current?.focus();
      onOpenScene?.(hit.sceneId);
    }
  };

  const activeScene = activeSceneId
    ? (scenes.find((scene) => scene.id === activeSceneId) ?? null)
    : null;

  return (
    <ViewerShell
      testId="location-viewer"
      ariaLabel={t('scenes.locationViewerTitle', { name: location.name })}
      closeTestId="location-viewer-close"
      closeLabel={t('scenes.locationViewerClose')}
      onClose={onClose}
      skipWhenSceneViewer
      title={
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <p
              className="truncate text-sm font-semibold"
              data-testid="location-viewer-title"
            >
              {location.name}
            </p>
            <span
              data-testid="location-viewer-on-tv"
              className="text-11px inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border border-white/20 bg-white/5 px-2.5 py-0.5 font-medium text-white"
            >
              <span
                aria-hidden
                className={
                  activeScene
                    ? 'bg-success h-2 w-2 shrink-0 rounded-full'
                    : 'h-2 w-2 shrink-0 rounded-full border border-white/40'
                }
              />
              <span className="truncate">
                {activeScene
                  ? t('scenes.onAirNamed', { name: activeScene.name })
                  : t('scenes.notOnAir')}
              </span>
            </span>
          </div>
          <p
            className="text-11px leading-tight text-white/55"
            data-testid="location-viewer-meta"
          >
            {t('scenes.locationMeta', {
              scenes: location.scenes.length,
              cols: location.cols,
              rows: location.rows,
            })}{' '}
            · {t('scenes.locationViewerHint')}
          </p>
        </div>
      }
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onOpenOverview}
          className="border-white/20 bg-white/5 text-white hover:bg-white/15 hover:text-white"
          data-testid="location-viewer-overview"
        >
          <MapIcon className="mr-1.5 h-4 w-4" aria-hidden />
          {t('scenes.locationViewerOverview')}
        </Button>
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
      {composite ? (
        <div
          ref={frameRef}
          tabIndex={-1}
          data-testid="location-viewer-frame"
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
          <ScenePortalMarkers
            portals={portals}
            targetNames={targetNames}
            positionOf={(portal) =>
              portalPositions.get(portal.id) ?? { left: 0, top: 0 }
            }
          />
        </div>
      ) : (
        <div
          className="text-sm text-white/70"
          data-testid="location-viewer-loading"
        >
          {t('scenes.loading')}
        </div>
      )}
    </ViewerShell>
  );
}
