import { describe, expect, it } from 'vitest';

import {
  clampPortalLocalPoint,
  mapClientPointToCanvas,
  snapPortalPoint,
} from '@/components/parties/location-map-geometry';

/**
 * Геометрия перетаскивания порталов: курсор переводится в клетки холста с
 * учётом зума и панорамы, затем в локальные координаты исходной сцены и
 * зажимается/округляется до шага 0.5. Здесь только чистая математика;
 * drag-события и сохранение проверяются в `location-map-interactions`.
 */

const CANVAS_48 = { cols: 48, rows: 32 };
const MAP_RECT = { left: 10, top: 20, width: 960, height: 640 };

/** Прямое преобразование: клетки холста → клиентские координаты карты. */
function clientFromCell(
  cell: { x: number; y: number },
  view: { zoom: number; panX: number; panY: number },
): { clientX: number; clientY: number } {
  const pixelX = (cell.x / CANVAS_48.cols) * MAP_RECT.width;
  const pixelY = (cell.y / CANVAS_48.rows) * MAP_RECT.height;
  const centerX = MAP_RECT.width / 2;
  const centerY = MAP_RECT.height / 2;
  const screenX = centerX + view.panX + view.zoom * (pixelX - centerX);
  const screenY = centerY + view.panY + view.zoom * (pixelY - centerY);
  return {
    clientX: MAP_RECT.left + screenX,
    clientY: MAP_RECT.top + screenY,
  };
}

function localFromCell(
  cell: { x: number; y: number },
  view: { zoom: number; panX: number; panY: number },
  placement: { x: number; y: number },
  grid: { cols: number; rows: number },
): { x: number; y: number } {
  const point = mapClientPointToCanvas(
    clientFromCell(cell, view),
    MAP_RECT,
    view,
    CANVAS_48,
  );
  const clamped = clampPortalLocalPoint(
    point.x - placement.x,
    point.y - placement.y,
    grid,
  );
  return snapPortalPoint(clamped.x, clamped.y);
}

describe('mapClientPointToCanvas: курсор → клетки холста', () => {
  const fit = { zoom: 1, panX: 0, panY: 0 };

  it('без зума и панорамы углы и центр карты дают углы и центр холста', () => {
    expect(
      mapClientPointToCanvas(
        { clientX: MAP_RECT.left, clientY: MAP_RECT.top },
        MAP_RECT,
        fit,
        CANVAS_48,
      ),
    ).toEqual({ x: 0, y: 0 });
    expect(
      mapClientPointToCanvas(
        {
          clientX: MAP_RECT.left + MAP_RECT.width,
          clientY: MAP_RECT.top + MAP_RECT.height,
        },
        MAP_RECT,
        fit,
        CANVAS_48,
      ),
    ).toEqual({ x: 48, y: 32 });
    const center = mapClientPointToCanvas(
      {
        clientX: MAP_RECT.left + MAP_RECT.width / 2,
        clientY: MAP_RECT.top + MAP_RECT.height / 2,
      },
      MAP_RECT,
      fit,
      CANVAS_48,
    );
    expect(center.x).toBeCloseTo(24, 9);
    expect(center.y).toBeCloseTo(16, 9);
  });

  it('учитывает zoom и pan: обратное преобразование совпадает с прямым', () => {
    // Мир масштабируется вокруг центра карты; pan сдвигает его в пикселях.
    const view = { zoom: 2, panX: 100, panY: -50 };
    const cell = { x: 10, y: 4 };
    // Клетка (10,4) → пиксели (200,80) → экран (20,-210) → клиент (30,-190).
    expect(clientFromCell(cell, view)).toEqual({ clientX: 30, clientY: -190 });
    const point = mapClientPointToCanvas(
      { clientX: 30, clientY: -190 },
      MAP_RECT,
      view,
      CANVAS_48,
    );
    expect(point.x).toBeCloseTo(10, 9);
    expect(point.y).toBeCloseTo(4, 9);
  });

  it('дробный зум и панорама дают дробные клетки без округления', () => {
    const view = { zoom: 1.25, panX: 37.5, panY: -12 };
    const point = mapClientPointToCanvas(
      clientFromCell({ x: 21.75, y: 13.25 }, view),
      MAP_RECT,
      view,
      CANVAS_48,
    );
    expect(point.x).toBeCloseTo(21.75, 9);
    expect(point.y).toBeCloseTo(13.25, 9);
  });

  it('вырожденный прямоугольник или зум возвращает начало координат', () => {
    const fit = { zoom: 1, panX: 0, panY: 0 };
    expect(
      mapClientPointToCanvas(
        { clientX: 50, clientY: 50 },
        { ...MAP_RECT, width: 0 },
        fit,
        CANVAS_48,
      ),
    ).toEqual({ x: 0, y: 0 });
    expect(
      mapClientPointToCanvas(
        { clientX: 50, clientY: 50 },
        MAP_RECT,
        { zoom: 0, panX: 0, panY: 0 },
        CANVAS_48,
      ),
    ).toEqual({ x: 0, y: 0 });
  });
});

describe('clampPortalLocalPoint: границы сетки исходной сцены', () => {
  const grid = { cols: 16, rows: 10 };

  it('зажимает в 0…cols / 0…rows и не трогает точки внутри', () => {
    expect(clampPortalLocalPoint(-3, 12, grid)).toEqual({ x: 0, y: 10 });
    expect(clampPortalLocalPoint(16.2, 9.9, grid)).toEqual({
      x: 16,
      y: 9.9,
    });
    expect(clampPortalLocalPoint(0, 0, grid)).toEqual({ x: 0, y: 0 });
    expect(clampPortalLocalPoint(16, 10, grid)).toEqual({ x: 16, y: 10 });
    expect(clampPortalLocalPoint(2.5, 6.5, grid)).toEqual({ x: 2.5, y: 6.5 });
  });
});

describe('snapPortalPoint: шаг 0.5 клетки', () => {
  it('округляет к ближайшей половине клетки', () => {
    expect(snapPortalPoint(1.24, 2.26)).toEqual({ x: 1, y: 2.5 });
    expect(snapPortalPoint(1.25, 2.74)).toEqual({ x: 1.5, y: 2.5 });
    expect(snapPortalPoint(15.76, 0.26)).toEqual({ x: 16, y: 0.5 });
    expect(snapPortalPoint(4, 5.5)).toEqual({ x: 4, y: 5.5 });
  });

  it('не возвращает отрицательный ноль', () => {
    expect(Object.is(snapPortalPoint(-0.2, -0.1).x, 0)).toBe(true);
    expect(Object.is(snapPortalPoint(-0.2, -0.1).y, 0)).toBe(true);
  });
});

describe('drag портала: курсор → локальная точка сцены', () => {
  // East chamber 12×8 стоит в (16,0) холста 48×32.
  const placement = { x: 16, y: 0 };
  const grid = { cols: 12, rows: 8 };

  it('вписывает курсор в локальные координаты и округляет до 0.5', () => {
    const view = { zoom: 1, panX: 0, panY: 0 };
    // Canvas (21.2, 6.3) → local (5.2, 6.3) → snap (5, 6.5).
    expect(localFromCell({ x: 21.2, y: 6.3 }, view, placement, grid)).toEqual({
      x: 5,
      y: 6.5,
    });
  });

  it('учитывает зум и панораму при перетаскивании', () => {
    const view = { zoom: 2, panX: -80, panY: 60 };
    // Canvas (19.5, 4.3) → local (3.5, 4.3) → snap (3.5, 4.5).
    expect(localFromCell({ x: 19.5, y: 4.3 }, view, placement, grid)).toEqual({
      x: 3.5,
      y: 4.5,
    });
  });

  it('зажимает точку в границы исходной сцены, а не холста', () => {
    const view = { zoom: 1, panX: 0, panY: 0 };
    // Курсор левее сцены и ниже её низа: local (-2, 12) → (0, 8).
    expect(localFromCell({ x: 14, y: 12 }, view, placement, grid)).toEqual({
      x: 0,
      y: 8,
    });
    // Курсор правее и выше: local (24, -5) → (12, 0).
    expect(localFromCell({ x: 40, y: -5 }, view, placement, grid)).toEqual({
      x: 12,
      y: 0,
    });
  });
});
