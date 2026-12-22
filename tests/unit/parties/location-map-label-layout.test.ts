import { describe, expect, it } from 'vitest';

import {
  buildPortalLinks,
  type CanvasSize,
  type PortalLink,
  type PortalLinkPoint,
} from '@/components/parties/location-map-geometry';
import {
  layoutPortalLabels,
  type PortalLabelBox,
  type PortalLabelSize,
} from '@/components/parties/location-map-label-layout';
import type { ScenePortal } from '@/lib/scene';

/**
 * Раскладка подписей переходов: чипы не накладываются друг на друга, на
 * подписи сцен и на маркеры порталов, не выходят за холст и остаются рядом с
 * исходной сценой; если места нет — подпись скрывается, а не рисуется поверх.
 */

const CANVAS: CanvasSize = { cols: 48, rows: 32 };
const HALL = {
  id: 'hall',
  name: 'Hall of the drowned',
  grid: { cols: 24, rows: 16 },
};
const CORRIDOR = {
  id: 'corridor',
  name: 'Collapsed corridor',
  grid: { cols: 16, rows: 12 },
};
const EAST = { id: 'east', name: 'East chamber', grid: { cols: 16, rows: 12 } };
const SCENES = [HALL, CORRIDOR, EAST];
const PLACEMENTS = [
  { sceneId: 'hall', x: 0, y: 0 },
  { sceneId: 'corridor', x: 24, y: 0 },
  { sceneId: 'east', x: 24, y: 12 },
];

function portal(
  id: string,
  targetSceneId: string,
  x: number,
  y: number,
  label: string,
): ScenePortal {
  return { id, targetSceneId, x, y, label };
}

/** Те же переходы и координаты, что в демо-локации «Flooded crypt». */
const PORTALS: ReadonlyMap<string, readonly ScenePortal[]> = new Map([
  [
    'hall',
    [
      portal('p_hall_corridor', 'corridor', 23, 5.5, 'To the corridor'),
      portal('p_hall_east', 'east', 23, 13.5, 'To the east chamber'),
    ],
  ],
  [
    'corridor',
    [
      portal('p_corridor_hall', 'hall', 0.5, 6, 'Back to the hall'),
      portal('p_corridor_east', 'east', 8.5, 11.5, 'To the east chamber'),
    ],
  ],
  [
    'east',
    [
      portal('p_east_corridor', 'corridor', 8.5, 1, 'Back to the corridor'),
      portal('p_east_hall', 'hall', 0.5, 1.5, 'Back to the hall'),
    ],
  ],
]);

const LABEL_PX_WIDTH: Record<string, number> = {
  p_hall_corridor: 86,
  p_hall_east: 109,
  p_corridor_hall: 83,
  p_corridor_east: 109,
  p_east_corridor: 108,
  p_east_hall: 83,
};
const LABEL_PX_HEIGHT = 18.5;

function demoLinks(): PortalLink[] {
  return buildPortalLinks({
    placements: PLACEMENTS,
    scenes: SCENES,
    portalsByScene: PORTALS,
  });
}

/** Простая горизонтальная стрелка для проверок скрытия и препятствий. */
function flatLink(
  portalId: string,
  label: string,
  from: PortalLinkPoint,
  to: PortalLinkPoint,
): PortalLink {
  const control = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  return {
    portalId,
    sourceSceneId: 'a',
    targetSceneId: 'b',
    label,
    from,
    to,
    control,
    labelAt: control,
    path: `M ${from.x} ${from.y} Q ${control.x} ${control.y} ${to.x} ${to.y}`,
    arrow: [to, { x: to.x - 1, y: to.y + 0.5 }, { x: to.x - 1, y: to.y - 0.5 }],
  };
}

/** Размеры чипов в клетках для карты заданного пиксельного размера. */
function sizesFor(
  links: readonly PortalLink[],
  width: number,
  height: number,
): Map<string, PortalLabelSize> {
  const cellX = width / CANVAS.cols;
  const cellY = height / CANVAS.rows;
  return new Map(
    links.map((link) => [
      link.portalId,
      {
        width: LABEL_PX_WIDTH[link.portalId] / cellX,
        height: LABEL_PX_HEIGHT / cellY,
      },
    ]),
  );
}

/** Подписи сцен, как их измеряет `LocationMapPortals` (с отступом top-1/left-1). */
function sceneObstacles(width: number, height: number): PortalLabelBox[] {
  const cellX = width / CANVAS.cols;
  const cellY = height / CANVAS.rows;
  const chipPx: Record<string, number> = {
    hall: 125,
    corridor: 130,
    east: 85,
  };
  return PLACEMENTS.map((placement) => {
    const scene = SCENES.find((item) => item.id === placement.sceneId)!;
    const maxChipPx = scene.grid.cols * cellX * 0.65;
    return {
      x: placement.x + 4 / cellX,
      y: placement.y + 4 / cellY,
      width: Math.min(chipPx[scene.id], maxChipPx) / cellX,
      height: LABEL_PX_HEIGHT / cellY,
    };
  });
}

interface LabelPlacement {
  center: PortalLinkPoint;
  size: PortalLabelSize;
}

/** Непересечение с зазором проверяем по центрам и полуразмерам — без копии `boxesOverlap`. */
function separated(
  first: LabelPlacement,
  second: LabelPlacement,
  gap: number,
): boolean {
  return (
    Math.abs(first.center.x - second.center.x) >=
      (first.size.width + second.size.width) / 2 + gap ||
    Math.abs(first.center.y - second.center.y) >=
      (first.size.height + second.size.height) / 2 + gap
  );
}

/** Подпись сцены как прямоугольник с центром и размером. */
function asPlacement(box: PortalLabelBox): LabelPlacement {
  return {
    center: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    size: { width: box.width, height: box.height },
  };
}

function expectNoOverlaps({
  links,
  sizes,
  obstacles,
  placements,
  markerRadius,
}: {
  links: readonly PortalLink[];
  sizes: ReadonlyMap<string, PortalLabelSize>;
  obstacles: readonly PortalLabelBox[];
  placements: ReadonlyMap<string, PortalLinkPoint>;
  markerRadius: number;
}) {
  const items = [...placements.entries()].map(([portalId, center]) => ({
    portalId,
    center,
    size: sizes.get(portalId)!,
  }));
  const obstacleItems = obstacles.map(asPlacement);
  for (const { portalId, center, size } of items) {
    expect(center.x - size.width / 2).toBeGreaterThanOrEqual(0.2 - 1e-9);
    expect(center.y - size.height / 2).toBeGreaterThanOrEqual(0.2 - 1e-9);
    expect(center.x + size.width / 2).toBeLessThanOrEqual(
      CANVAS.cols - 0.2 + 1e-9,
    );
    expect(center.y + size.height / 2).toBeLessThanOrEqual(
      CANVAS.rows - 0.2 + 1e-9,
    );
    for (const obstacle of obstacleItems) {
      expect(
        separated({ center, size }, obstacle, 0.35),
        `чип ${portalId} перекрывает подпись сцены`,
      ).toBe(true);
    }
    for (const link of links) {
      // Своя проверка зазора от маркера: расстояние до ближайшей точки чипа.
      const dx = Math.max(Math.abs(link.from.x - center.x) - size.width / 2, 0);
      const dy = Math.max(
        Math.abs(link.from.y - center.y) - size.height / 2,
        0,
      );
      expect(
        Math.hypot(dx, dy),
        `чип ${portalId} накрывает маркер ${link.portalId}`,
      ).toBeGreaterThanOrEqual(markerRadius - 1e-9);
    }
  }
  for (let first = 0; first < items.length; first += 1) {
    for (let second = first + 1; second < items.length; second += 1) {
      expect(
        separated(items[first], items[second], 0.35),
        `чипы ${items[first].portalId} и ${items[second].portalId} перекрываются`,
      ).toBe(true);
    }
  }
}

/** Общий прогон для превью разной ширины: без наложений и рядом с порталами. */
function expectPreviewLayout(
  width: number,
  height: number,
  maxDistance: number,
) {
  const links = demoLinks();
  const sizes = sizesFor(links, width, height);
  const obstacles = sceneObstacles(width, height);
  const markerRadius = 12 / Math.min(width / CANVAS.cols, height / CANVAS.rows);
  const layout = layoutPortalLabels({
    links,
    canvas: CANVAS,
    sizes,
    obstacles,
    markerRadius,
  });

  expect(layout.hidden.size).toBe(0);
  expect(layout.placements.size).toBe(links.length);
  expectNoOverlaps({
    links,
    sizes,
    obstacles,
    placements: layout.placements,
    markerRadius,
  });
  for (const link of links) {
    const center = layout.placements.get(link.portalId)!;
    expect(
      Math.hypot(center.x - link.from.x, center.y - link.from.y),
      `чип ${link.portalId} слишком далеко от портала`,
    ).toBeLessThan(maxDistance);
  }
}

describe('раскладка подписей переходов', () => {
  it('на тесном превью 412 расставляет все шесть чипов без наложений', () => {
    expectPreviewLayout(362, 242, 12);
  });

  it('на широком превью держит подписи у исходных сцен', () => {
    expectPreviewLayout(810, 540, 8);
  });

  it('взаимные переходы не сливаются в одну подпись', () => {
    const links = demoLinks().filter(
      (link) =>
        link.portalId === 'p_hall_corridor' ||
        link.portalId === 'p_corridor_hall',
    );
    const sizes = sizesFor(links, 362, 242);
    const layout = layoutPortalLabels({
      links,
      canvas: CANVAS,
      sizes,
      markerRadius: 1.5,
    });
    const forward = layout.placements.get('p_hall_corridor')!;
    const backward = layout.placements.get('p_corridor_hall')!;
    const forwardSize = sizes.get('p_hall_corridor')!;
    const backwardSize = sizes.get('p_corridor_hall')!;
    expect(layout.hidden.size).toBe(0);
    // Переход из зала подписан слева от двери, обратный — справа.
    expect(forward.x).toBeLessThan(backward.x);
    expect(
      separated(
        { center: forward, size: forwardSize },
        { center: backward, size: backwardSize },
        0.35,
      ),
    ).toBe(true);
  });

  it('занятое место сдвигает подпись, а не накладывает её на препятствие', () => {
    const [link] = demoLinks().filter(
      (item) => item.portalId === 'p_hall_corridor',
    );
    const sizes = new Map<string, PortalLabelSize>([
      ['p_hall_corridor', { width: 10, height: 2.5 }],
    ]);
    // Препятствие накрывает всю зону за порталом — там якорь подписи.
    const obstacles: PortalLabelBox[] = [
      { x: 8, y: 3.5, width: 15, height: 4 },
    ];
    const layout = layoutPortalLabels({
      links: [link],
      canvas: CANVAS,
      sizes,
      obstacles,
      markerRadius: 1.5,
    });
    const center = layout.placements.get(link.portalId)!;
    const size = sizes.get(link.portalId)!;
    expect(layout.hidden.size).toBe(0);
    expect(separated({ center, size }, asPlacement(obstacles[0]), 0.35)).toBe(
      true,
    );

    // Та же карта без препятствия ставит подпись на якорь за порталом.
    const free = layoutPortalLabels({
      links: [link],
      canvas: CANVAS,
      sizes,
      markerRadius: 1.5,
    });
    expect(free.placements.get(link.portalId)).not.toEqual(center);
  });

  it('без свободного места скрывает подписи, а не рисует поверх', () => {
    const links: PortalLink[] = [
      flatLink('p_wide', 'Too wide', { x: 1, y: 4 }, { x: 11, y: 4 }),
      flatLink('p_small', 'Small', { x: 1, y: 6 }, { x: 10, y: 6 }),
    ];
    const sizes = new Map<string, PortalLabelSize>([
      ['p_wide', { width: 20, height: 3 }],
      ['p_small', { width: 4, height: 1.5 }],
    ]);
    const layout = layoutPortalLabels({
      links,
      canvas: { cols: 12, rows: 8 },
      sizes,
      markerRadius: 0.5,
    });
    expect(layout.hidden.has('p_wide')).toBe(true);
    expect(layout.placements.has('p_wide')).toBe(false);
    expect(layout.placements.has('p_small')).toBe(true);
    expect(layout.hidden.has('p_small')).toBe(false);
  });

  it('когда всё занято, скрывает все подписи без наложений', () => {
    const links = demoLinks();
    const sizes = sizesFor(links, 362, 242);
    const layout = layoutPortalLabels({
      links,
      canvas: CANVAS,
      sizes,
      obstacles: [{ x: 0, y: 0, width: CANVAS.cols, height: CANVAS.rows }],
      markerRadius: 1.5,
    });
    expect(layout.placements.size).toBe(0);
    expect(layout.hidden.size).toBe(links.length);
  });
});
