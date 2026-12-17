'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';

/**
 * ─── LANDMARK: LOCATION MAP VIEW ──────────────────────────────────────────
 * Камера композитной карты локации: зум колесом и кнопками (1×…4×) и
 * панорама перетаскиванием фона. Точка под курсором при зуме остаётся на
 * месте, панорама ограничена краями увеличенного холста, а на 1× фон не
 * перехватывает прокрутку страницы.
 */
export const MAP_MIN_ZOOM = 1;
export const MAP_MAX_ZOOM = 4;
export const MAP_ZOOM_STEP = 1.25;

export interface MapViewState {
  zoom: number;
  panX: number;
  panY: number;
}

export const MAP_FIT_VIEW: MapViewState = { zoom: 1, panX: 0, panY: 0 };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clampPan(
  panX: number,
  panY: number,
  zoom: number,
  rect: { width: number; height: number },
): { panX: number; panY: number } {
  const maxX = ((zoom - 1) * rect.width) / 2;
  const maxY = ((zoom - 1) * rect.height) / 2;
  return {
    panX: clamp(panX, -maxX, maxX),
    panY: clamp(panY, -maxY, maxY),
  };
}

interface PanInfo {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
}

export interface LocationMapView {
  view: MapViewState;
  panning: boolean;
  /** Панорама доступна только в увеличенном холсте. */
  canPan: boolean;
  zoomBy: (factor: number) => void;
  fit: () => void;
  startPan: (event: ReactPointerEvent<HTMLDivElement>) => void;
  movePan: (event: ReactPointerEvent<HTMLDivElement>) => void;
  finishPan: (event: ReactPointerEvent<HTMLDivElement>) => void;
}

export function useLocationMapView({
  mapRef,
  interactive,
  resetKey,
}: {
  mapRef: RefObject<HTMLDivElement | null>;
  /** Только интерактивная карта мастера зумится и панорамируется. */
  interactive: boolean;
  /** Смена холста/локации сбрасывает камеру к «вписать». */
  resetKey: string;
}): LocationMapView {
  const [view, setView] = useState<MapViewState>(MAP_FIT_VIEW);
  const [panning, setPanning] = useState(false);
  const panRef = useRef<PanInfo | null>(null);

  useEffect(() => {
    setView(MAP_FIT_VIEW);
    panRef.current = null;
    setPanning(false);
  }, [resetKey]);

  const zoomAt = useCallback(
    (offsetX: number, offsetY: number, factor: number) => {
      const map = mapRef.current;
      if (!map) return;
      const rect = map.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      setView((current) => {
        const zoom = clamp(current.zoom * factor, MAP_MIN_ZOOM, MAP_MAX_ZOOM);
        if (zoom === current.zoom) return current;
        const ratio = zoom / current.zoom;
        // Точка под курсором остаётся на месте: s = pan + zoom * p.
        const pan = clampPan(
          offsetX - ratio * (offsetX - current.panX),
          offsetY - ratio * (offsetY - current.panY),
          zoom,
          rect,
        );
        return { zoom, ...pan };
      });
    },
    [mapRef],
  );

  const zoomBy = useCallback(
    (factor: number) => zoomAt(0, 0, factor),
    [zoomAt],
  );

  const fit = useCallback(() => setView(MAP_FIT_VIEW), []);

  // Колесо слушаем нативно с passive:false: React-обработчик wheel пассивный
  // и не может остановить прокрутку страницы, когда курсор над картой.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !interactive) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = map.getBoundingClientRect();
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      zoomAt(
        event.clientX - rect.left - rect.width / 2,
        event.clientY - rect.top - rect.height / 2,
        factor,
      );
    };
    map.addEventListener('wheel', onWheel, { passive: false });
    return () => map.removeEventListener('wheel', onWheel);
  }, [interactive, mapRef, zoomAt]);

  const startPan = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!interactive || event.button !== 0) return;
      const target = event.target as Element | null;
      if (
        target?.closest(
          '[data-testid="location-map-tile"], button, a, input, [data-map-control]',
        )
      ) {
        return;
      }
      // На 1× панорамировать нечего: фон не перехватывает прокрутку страницы.
      if (view.zoom <= MAP_MIN_ZOOM) return;
      panRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originX: view.panX,
        originY: view.panY,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      setPanning(true);
    },
    [interactive, view],
  );

  const movePan = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const info = panRef.current;
    if (!info || info.pointerId !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setView((current) => {
      if (current.zoom <= MAP_MIN_ZOOM) return current;
      const pan = clampPan(
        info.originX + (event.clientX - info.startX),
        info.originY + (event.clientY - info.startY),
        current.zoom,
        rect,
      );
      return { ...current, ...pan };
    });
  }, []);

  const finishPan = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const info = panRef.current;
    if (!info || info.pointerId !== event.pointerId) return;
    panRef.current = null;
    setPanning(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  return {
    view,
    panning,
    canPan: interactive && view.zoom > MAP_MIN_ZOOM,
    zoomBy,
    fit,
    startPan,
    movePan,
    finishPan,
  };
}
