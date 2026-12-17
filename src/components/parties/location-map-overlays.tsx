'use client';

import { useMemo } from 'react';

import { MapPin, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { SCENE_PALETTE, type SceneBackground } from '@/lib/scene';
import { cn } from '@/lib/utils';

import type { CanvasSize, PortalLink } from './location-map-geometry';
import { MAP_MAX_ZOOM, MAP_MIN_ZOOM } from './use-location-map-view';

/**
 * ─── LANDMARK: LOCATION MAP OVERLAYS ──────────────────────────────────────
 * Слои поверх плиток композитной карты: сетка-подложка, стрелки переходов с
 * подписями, направляющие магнита, пустое состояние и кнопки зума. Вынесены
 * из `location-map.tsx`, чтобы карта оставалась в бюджете 800 строк, а
 * разметка слоёв не смешивалась с перетаскиванием и камерой.
 *
 * Все слои живут внутри трансформируемого мира карты и позиционируются в
 * клетках холста; кнопки зума — вне мира, в экранных пикселях.
 */

export function LocationMapGrid({
  canvas,
  background,
}: {
  canvas: CanvasSize;
  background: SceneBackground;
}) {
  const paths = useMemo(() => {
    const minor: string[] = [];
    const major: string[] = [];
    for (let x = 1; x < canvas.cols; x += 1) {
      (x % 4 === 0 ? major : minor).push(`M ${x} 0 V ${canvas.rows}`);
    }
    for (let y = 1; y < canvas.rows; y += 1) {
      (y % 4 === 0 ? major : minor).push(`M 0 ${y} H ${canvas.cols}`);
    }
    return { minor: minor.join(' '), major: major.join(' ') };
  }, [canvas.cols, canvas.rows]);
  const isPaper = background === 'paper';
  const color = isPaper
    ? SCENE_PALETTE.gridOnPaper
    : background === 'none'
      ? 'hsl(var(--border))'
      : SCENE_PALETTE.grid;
  return (
    <svg
      aria-hidden
      data-testid="location-map-grid"
      viewBox={`0 0 ${canvas.cols} ${canvas.rows}`}
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 z-0 h-full w-full"
    >
      <path
        d={paths.minor}
        fill="none"
        stroke={color}
        strokeOpacity={isPaper ? 0.16 : 0.1}
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={paths.major}
        fill="none"
        stroke={color}
        strokeOpacity={isPaper ? 0.32 : 0.24}
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/**
 * Стрелки переходов: от точки портала к границе целевой плитки. Наконечник и
 * маркер — SVG в клетках холста, подпись — HTML-плашка, чтобы текст не
 * масштабировался вместе с линиями и оставался читаемым на любом фоне.
 */
export function LocationMapPortals({
  links,
  canvas,
  selectedSceneId,
  targetNames,
}: {
  links: readonly PortalLink[];
  canvas: CanvasSize;
  selectedSceneId: string | null;
  targetNames: ReadonlyMap<string, string>;
}) {
  const { t } = useTranslation();
  if (links.length === 0) return null;
  return (
    <>
      <svg
        aria-hidden
        data-testid="location-map-portals"
        viewBox={`0 0 ${canvas.cols} ${canvas.rows}`}
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 z-30 h-full w-full overflow-visible"
      >
        {links.map((link) => {
          const highlighted = link.sourceSceneId === selectedSceneId;
          const stroke = 'hsl(var(--primary))';
          return (
            <g
              key={link.portalId}
              data-testid="location-portal-link"
              data-portal-id={link.portalId}
              data-source-scene-id={link.sourceSceneId}
              data-target-scene-id={link.targetSceneId}
              data-highlighted={highlighted ? 'true' : undefined}
            >
              <path
                d={link.path}
                fill="none"
                stroke="rgba(0, 0, 0, 0.45)"
                strokeWidth={0.38}
                strokeLinecap="round"
              />
              <path
                d={link.path}
                fill="none"
                stroke={stroke}
                strokeWidth={highlighted ? 0.22 : 0.16}
                strokeLinecap="round"
              />
              <circle
                cx={link.from.x}
                cy={link.from.y}
                r={0.36}
                fill={stroke}
                stroke="rgba(255, 255, 255, 0.9)"
                strokeWidth={0.12}
              />
              <polygon
                points={link.arrow
                  .map((point) => `${point.x},${point.y}`)
                  .join(' ')}
                fill={stroke}
                stroke="rgba(0, 0, 0, 0.35)"
                strokeWidth={0.08}
              />
            </g>
          );
        })}
      </svg>
      {links.map((link) => {
        const text =
          link.label ??
          targetNames.get(link.targetSceneId) ??
          t('scenes.portalUnnamed');
        const highlighted = link.sourceSceneId === selectedSceneId;
        return (
          <span
            key={`label-${link.portalId}`}
            data-testid="location-portal-label"
            data-portal-id={link.portalId}
            title={text}
            className={cn(
              'border-border bg-card/95 text-foreground pointer-events-none absolute z-40 max-w-[12rem] -translate-x-1/2 -translate-y-1/2 truncate rounded border px-1.5 py-0.5 text-[10px] leading-tight font-medium shadow-sm',
              highlighted && 'border-primary',
            )}
            style={{
              left: `${(link.labelAt.x / canvas.cols) * 100}%`,
              top: `${(link.labelAt.y / canvas.rows) * 100}%`,
            }}
          >
            {text}
          </span>
        );
      })}
    </>
  );
}

/** Направляющие магнита: вертикальная и горизонтальная линии по границам стыка. */
export function LocationMapGuides({
  canvas,
  guideX,
  guideY,
}: {
  canvas: CanvasSize;
  guideX: number | null;
  guideY: number | null;
}) {
  if (guideX === null && guideY === null) return null;
  return (
    <>
      {guideX !== null ? (
        <span
          aria-hidden
          data-testid="location-map-guide-x"
          data-cell={guideX}
          className="bg-primary pointer-events-none absolute top-0 bottom-0 z-50 w-0.5 -translate-x-1/2"
          style={{ left: `${(guideX / canvas.cols) * 100}%` }}
        />
      ) : null}
      {guideY !== null ? (
        <span
          aria-hidden
          data-testid="location-map-guide-y"
          data-cell={guideY}
          className="bg-primary pointer-events-none absolute right-0 left-0 z-50 h-0.5 -translate-y-1/2"
          style={{ top: `${(guideY / canvas.rows) * 100}%` }}
        />
      ) : null}
    </>
  );
}

export function LocationMapEmpty() {
  const { t } = useTranslation();
  return (
    <div
      data-testid="location-map-empty"
      className="pointer-events-none absolute inset-0 z-40 flex flex-col items-center justify-center gap-1.5 p-4 text-center"
    >
      <span className="bg-card/90 text-foreground flex h-9 w-9 items-center justify-center rounded-full shadow-sm">
        <MapPin className="h-4 w-4" aria-hidden />
      </span>
      <p className="bg-card/90 text-foreground rounded px-2 py-0.5 text-sm font-medium shadow-sm">
        {t('scenes.locationEmpty')}
      </p>
      <p className="bg-card/90 text-muted-foreground hidden rounded px-2 py-0.5 text-xs shadow-sm sm:block">
        {t('scenes.locationEmptyHint')}
      </p>
    </div>
  );
}

export function LocationMapControls({
  zoom,
  onZoomIn,
  onZoomOut,
  onFit,
}: {
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      data-map-control="true"
      className="border-border bg-card/95 absolute right-2 bottom-2 z-50 flex items-center gap-0.5 rounded-md border p-0.5 shadow-sm"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t('scenes.zoomOut')}
        title={t('scenes.zoomOut')}
        disabled={zoom <= MAP_MIN_ZOOM}
        onClick={onZoomOut}
        data-testid="location-map-zoom-out"
      >
        <ZoomOut className="h-4 w-4" aria-hidden />
      </Button>
      <span
        data-testid="location-map-zoom"
        className="text-muted-foreground w-10 text-center text-[11px] tabular-nums"
      >
        {Math.round(zoom * 100)}%
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t('scenes.zoomIn')}
        title={t('scenes.zoomIn')}
        disabled={zoom >= MAP_MAX_ZOOM}
        onClick={onZoomIn}
        data-testid="location-map-zoom-in"
      >
        <ZoomIn className="h-4 w-4" aria-hidden />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t('scenes.zoomFit')}
        title={t('scenes.zoomFit')}
        disabled={zoom <= MAP_MIN_ZOOM}
        onClick={onFit}
        data-testid="location-map-zoom-fit"
      >
        <Maximize2 className="h-4 w-4" aria-hidden />
      </Button>
    </div>
  );
}
