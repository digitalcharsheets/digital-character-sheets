import { describe, expect, it } from 'vitest';

import {
  buildPortalLinks,
  canvasTilePercent,
  fitCanvasRect,
  listLocationPortals,
} from '@/components/parties/location-map-geometry';
import type { ScenePortal } from '@/lib/scene';

/**
 * Фиксированный холст и переходы локации: вписывание карты в 16:10-превью,
 * позиционирование плиток от холста (а не от bbox), список переходов и
 * геометрия стрелок от точки портала к границе целевой плитки.
 */

const CANVAS_48 = { cols: 48, rows: 32 };

function portal(
  id: string,
  targetSceneId: string,
  x: number,
  y: number,
  label?: string,
): ScenePortal {
  return {
    id,
    targetSceneId,
    x,
    y,
    ...(label === undefined ? {} : { label }),
  };
}

describe('фиксированный холст и вписывание', () => {
  it('вписывает 3:2 в 16:10 по высоте и центрирует', () => {
    expect(fitCanvasRect(CANVAS_48, { width: 160, height: 100 })).toEqual({
      x: 5,
      y: 0,
      width: 150,
      height: 100,
    });
    expect(
      fitCanvasRect({ cols: 24, rows: 24 }, { width: 160, height: 100 }),
    ).toEqual({
      x: 30,
      y: 0,
      width: 100,
      height: 100,
    });
    // Широкий нестандартный холст вписывается по ширине.
    const wide = fitCanvasRect(
      { cols: 60, rows: 20 },
      { width: 160, height: 100 },
    );
    expect(wide.x).toBe(0);
    expect(wide.y).toBeCloseTo(23.333, 2);
    expect(wide.width).toBe(160);
    expect(
      fitCanvasRect({ cols: 0, rows: 32 }, { width: 160, height: 100 }),
    ).toEqual({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    });
  });

  it('плитка позиционируется от холста, а не от bbox сцен', () => {
    // Холст 48×32, сцена 24×16 на (24,0) занимает правую половину и верх.
    expect(
      canvasTilePercent({ x: 24, y: 0, cols: 24, rows: 16 }, CANVAS_48),
    ).toEqual({
      left: 50,
      top: 0,
      width: 50,
      height: 50,
    });
    // Сцена на весь холст — ровно 100%.
    expect(
      canvasTilePercent({ x: 0, y: 0, cols: 48, rows: 32 }, CANVAS_48),
    ).toEqual({
      left: 0,
      top: 0,
      width: 100,
      height: 100,
    });
  });
});

describe('переходы локации', () => {
  const scenes = [
    { id: 'hall', name: 'Hall', grid: { cols: 24, rows: 16 } },
    { id: 'corridor', name: 'Corridor', grid: { cols: 16, rows: 12 } },
  ];
  const placements = [
    { sceneId: 'hall', x: 0, y: 0 },
    { sceneId: 'corridor', x: 24, y: 0 },
  ];

  it('список идёт в порядке расстановки сцен и порталов; отсутствующая цель — null', () => {
    const portalsByScene = new Map<string, ScenePortal[]>([
      [
        'hall',
        [
          portal('po_1', 'corridor', 2, 13.5, ' To the corridor '),
          portal('po_2', 'gone', 1, 1),
        ],
      ],
      ['corridor', [portal('po_3', 'hall', 2, 6.5)]],
    ]);
    const entries = listLocationPortals({ placements, scenes, portalsByScene });
    expect(
      entries.map((entry) => [
        entry.portal.id,
        entry.sourceName,
        entry.targetName,
      ]),
    ).toEqual([
      ['po_1', 'Hall', 'Corridor'],
      ['po_2', 'Hall', null],
      ['po_3', 'Corridor', 'Hall'],
    ]);
    expect(entries[0]).toMatchObject({ x: 2, y: 13.5 });
  });

  it('стрелка идёт от точки портала к границе целевой плитки', () => {
    const portalsByScene = new Map<string, ScenePortal[]>([
      ['hall', [portal('po_1', 'corridor', 2, 13.5, 'To the corridor')]],
    ]);
    const links = buildPortalLinks({ placements, scenes, portalsByScene });
    expect(links).toHaveLength(1);
    const [link] = links;
    // Точка портала = placement + portal.x/y.
    expect(link.from).toEqual({ x: 2, y: 13.5 });
    // Цель — corridor (24..40, 0..12): наконечник на её границе, не в центре.
    expect(link.to.x).toBeGreaterThanOrEqual(24);
    expect(link.to.x).toBeLessThanOrEqual(40);
    expect(link.to.y).toBeGreaterThanOrEqual(0);
    expect(link.to.y).toBeLessThanOrEqual(12);
    expect(link.to).not.toEqual({ x: 32, y: 6 });
    expect(link.arrow[0]).toEqual(link.to);
    expect(link.label).toBe('To the corridor');
    expect(link.labelAt).toEqual({
      x: 0.25 * link.from.x + 0.5 * link.control.x + 0.25 * link.to.x,
      y: 0.25 * link.from.y + 0.5 * link.control.y + 0.25 * link.to.y,
    });
  });

  it('взаимные переходы разводятся по разные стороны прямой', () => {
    const portalsByScene = new Map<string, ScenePortal[]>([
      ['hall', [portal('po_1', 'corridor', 22, 8)]],
      ['corridor', [portal('po_2', 'hall', 2, 8)]],
    ]);
    const links = buildPortalLinks({ placements, scenes, portalsByScene });
    expect(links).toHaveLength(2);
    const [forward, backward] = links;
    // Перпендикуляр к направлению у обратной стрелки противоположен, значит
    // контрольные точки лежат по разные стороны от прямой from→to.
    const cross = (a: { x: number; y: number }, b: { x: number; y: number }) =>
      a.x * b.y - a.y * b.x;
    const dir = {
      x: forward.to.x - forward.from.x,
      y: forward.to.y - forward.from.y,
    };
    const sideForward = cross(dir, {
      x: forward.control.x - forward.from.x,
      y: forward.control.y - forward.from.y,
    });
    const sideBackward = cross(dir, {
      x: backward.control.x - backward.from.x,
      y: backward.control.y - backward.from.y,
    });
    expect(sideForward * sideBackward).toBeLessThan(0);
  });

  it('цель без размещения не рисуется стрелкой', () => {
    const portalsByScene = new Map<string, ScenePortal[]>([
      ['hall', [portal('po_1', 'corridor', 2, 2)]],
    ]);
    const links = buildPortalLinks({
      placements: [placements[0]],
      scenes,
      portalsByScene,
    });
    expect(links).toEqual([]);
  });
});
