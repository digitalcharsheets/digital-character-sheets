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
 * панорама перетаскиванием. Точка под курсором при зуме остаётся на месте,
 * панорама ограничена краями увеличенного холста, а на 1× фон не
 * перехватывает прокрутку страницы.
 *
 * В просмотрщике (`panAnywhere`) панораму можно тянуть и с плитки сцены:
 * клик по ней открывает сцену, поэтому панорама начинается только после
 * смещения больше порога, а последующий click подавляется через
 * `consumePanClick`. Иначе плитка остаётся кликабельной на увеличенной карте.
 */
export const MAP_MIN_ZOOM = 1;
export const MAP_MAX_ZOOM = 4;
export const MAP_ZOOM_STEP = 1.25;
/** Смещение указателя, после которого жест считается панорамой, а не кликом. */
const MAP_PAN_CLICK_THRESHOLD = 4;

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
  /**
   * Элемент, на котором захвачен указатель. Захват на цели, а не на корне:
   * иначе pointerup уходит корню, и click после простого нажатия на плитку
   * уже не открывает сцену.
   */
  captureTarget: Element;
  moved: boolean;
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
  /** Погасить click, завершающий панораму: плитка не должна открыть сцену. */
  consumePanClick: () => boolean;
  /** Сбросить гашение click перед новым жестом/клавиатурой. */
  resetPanClick: () => void;
}

export function useLocationMapView({
  mapRef,
  interactive,
  resetKey,
  panAnywhere = false,
}: {
  mapRef: RefObject<HTMLDivElement | null>;
  /** Только интерактивная карта мастера зумится и панорамируется. */
  interactive: boolean;
  /** Смена холста/локации сбрасывает камеру к «вписать». */
  resetKey: string;
  /** Просмотрщик: панорама начинается и на плитке сцены, не только на фоне. */
  panAnywhere?: boolean;
}): LocationMapView {
  const [view, setView] = useState<MapViewState>(MAP_FIT_VIEW);
  const [panning, setPanning] = useState(false);
  const panRef = useRef<PanInfo | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    setView(MAP_FIT_VIEW);
    panRef.current = null;
    suppressClickRef.current = false;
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
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[data-map-control], a, input, textarea, select')) {
        return;
      }
      // Ручка портала ведёт себя как отдельный drag, а не панорама.
      if (target?.closest('[data-testid="location-portal-handle"]')) return;
      if (
        !panAnywhere &&
        target?.closest('[data-testid="location-map-tile"], button')
      ) {
        return;
      }
      if (
        panAnywhere &&
        target?.closest('button:not([data-testid="location-map-tile"])')
      ) {
        return;
      }
      // На 1× панорамировать нечего: карта вписана, а фон не перехватывает
      // прокрутку страницы.
      if (view.zoom <= MAP_MIN_ZOOM) return;
      const map = mapRef.current;
      if (!map) return;
      const captureTarget =
        target && map.contains(target) ? target : event.currentTarget;
      panRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originX: view.panX,
        originY: view.panY,
        captureTarget,
        moved: false,
      };
      captureTarget.setPointerCapture(event.pointerId);
      setPanning(true);
    },
    [interactive, mapRef, panAnywhere, view],
  );

  const movePan = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const info = panRef.current;
    if (!info || info.pointerId !== event.pointerId) return;
    const dx = event.clientX - info.startX;
    const dy = event.clientY - info.startY;
    if (!info.moved) {
      // До порога карта стоит на месте: дрожание при клике по плитке не
      // должно считаться панорамой и гасить открытие сцены.
      if (Math.hypot(dx, dy) <= MAP_PAN_CLICK_THRESHOLD) return;
      info.moved = true;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setView((current) => {
      if (current.zoom <= MAP_MIN_ZOOM) return current;
      const pan = clampPan(
        info.originX + dx,
        info.originY + dy,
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
    if (info.moved) suppressClickRef.current = true;
    if (
      typeof info.captureTarget.hasPointerCapture !== 'function' ||
      info.captureTarget.hasPointerCapture(event.pointerId)
    ) {
      info.captureTarget.releasePointerCapture?.(event.pointerId);
    }
  }, []);

  const consumePanClick = useCallback(() => {
    if (!suppressClickRef.current) return false;
    suppressClickRef.current = false;
    return true;
  }, []);

  const resetPanClick = useCallback(() => {
    suppressClickRef.current = false;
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
    consumePanClick,
    resetPanClick,
  };
}
