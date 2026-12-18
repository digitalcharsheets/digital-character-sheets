import { describe, expect, it } from 'vitest';

import { dioramaPrimitiveContours, isoProject } from '@/lib/scene';

import {
  ARC_CLOSED_FLOOR,
  ARC_CLOSED_WALL,
  ARC_IN_PATH,
  ARC_OPEN_WALL,
  ARC_OPEN_WATER,
  dioramaMarkup,
  DONUT_FLOOR,
  layerMarkup,
  modelFor,
  MULTI_WALL,
  primitiveBlock,
  wallObjectsOf,
} from '@tests/support/curve-render-shapes';

/**
 * Диорама для новых кривых v7: `arc` (открытая — ломаная/линия, замкнутая —
 * хорда + экструзия или полигон) и `path` с несколькими контурами/дырками/
 * A-сегментом. Контуры `path` уплотняются ядром по углу и стрелке, поэтому
 * дуга на полу — окружность, а стены — призмы рёбер.
 */

describe('диорама: arc', () => {
  it('открытая дуга — 24 сэмпла по углу (LOD 0.35 px), замкнутая — кольцо', () => {
    const open = dioramaPrimitiveContours(ARC_OPEN_WALL);
    expect(open).toHaveLength(1);
    expect(open[0].closed).toBe(false);
    // Было 21 при фиксированной стрелке 0.01 клетки; LOD-допуск 0.35 px с
    // поправкой на изометрию даёт 23 звена (24 сэмпла) — силуэт ≤ 0.35 px.
    expect(open[0].points).toHaveLength(24);
    expect(open[0].points[0].x).toBeCloseTo(isoProject(11, 8).x, 9);
    expect(open[0].points[23].x).toBeCloseTo(isoProject(5, 8).x, 9);
    const closed = dioramaPrimitiveContours(ARC_CLOSED_FLOOR);
    expect(closed[0].closed).toBe(true);
    expect(closed[0].points).toHaveLength(24);
  });

  it('arc-стена: открытая — 23 ребра, замкнутая — 24 ребра с хордой', () => {
    const open = wallObjectsOf(modelFor([ARC_OPEN_WALL]));
    const openEdges = open.filter((wall) =>
      wall.id.startsWith(`${ARC_OPEN_WALL.id}:`),
    );
    // 24 сэмпла открытой дуги → 23 ребра (хорды нет) + 24 куба.
    expect(openEdges).toHaveLength(23);
    expect(
      openEdges.some((wall) => wall.id === `${ARC_OPEN_WALL.id}:s22`),
    ).toBe(true);
    expect(
      openEdges.some((wall) => wall.id === `${ARC_OPEN_WALL.id}:s23`),
    ).toBe(false);

    const closed = wallObjectsOf(modelFor([ARC_CLOSED_WALL]));
    const closedEdges = closed.filter((wall) =>
      wall.id.startsWith(`${ARC_CLOSED_WALL.id}:`),
    );
    // Замкнутая дуга: 24 ребра, последнее — хорда из конца дуги в начало.
    expect(closedEdges).toHaveLength(24);
    expect(
      closedEdges.some((wall) => wall.id === `${ARC_CLOSED_WALL.id}:s23`),
    ).toBe(true);
  });

  it('открытая не-wall дуга — линия, замкнутая — полигон с заливкой', () => {
    const markup = dioramaMarkup([ARC_OPEN_WATER, ARC_CLOSED_FLOOR]);
    const floor = layerMarkup(markup, 'floor');
    const open = primitiveBlock(floor, ARC_OPEN_WATER.id);
    expect(open).toContain('<polyline points="');
    expect(open).toContain('fill="none"');
    expect(open).toContain('stroke="#2f5a65"');

    const closed = primitiveBlock(floor, ARC_CLOSED_FLOOR.id);
    expect(closed).toContain('<polygon points="');
    expect(closed).toContain('fill="#3a4250"');
    expect(closed).not.toContain('stroke="');
  });
});

describe('диорама: path с несколькими контурами и A-сегментом', () => {
  it('path-стена: контуры получают префиксы s / c<N>s, открытый — ломаная', () => {
    const walls = wallObjectsOf(modelFor([MULTI_WALL]));
    const own = walls.filter((wall) => wall.id.startsWith(`${MULTI_WALL.id}:`));
    // Внешний квадрат (4 ребра), дырка (4) и открытая L (1).
    expect(own).toHaveLength(9);
    expect(own.some((wall) => wall.id === `${MULTI_WALL.id}:s0`)).toBe(true);
    expect(own.some((wall) => wall.id === `${MULTI_WALL.id}:c1s0`)).toBe(true);
    expect(own.some((wall) => wall.id === `${MULTI_WALL.id}:c2s0`)).toBe(true);
    // Открытый контур даёт ровно одно ребро — без замыкающей хорды.
    expect(own.some((wall) => wall.id === `${MULTI_WALL.id}:c2s1`)).toBe(false);
    // Кубы вершин: 4 внешних + 4 дырки + 2 открытых = 10 (кубы общие).
    const cubes = wallObjectsOf(modelFor([MULTI_WALL])).filter((wall) =>
      wall.id.startsWith('cube:'),
    );
    expect(cubes).toHaveLength(10);
  });

  it('path с дыркой: два кольца в одном d, evenodd', () => {
    const markup = dioramaMarkup([DONUT_FLOOR]);
    const floor = layerMarkup(markup, 'floor');
    const donut = primitiveBlock(floor, DONUT_FLOOR.id);
    const d = / d="([^"]*)"/u.exec(donut)?.[1] ?? '';
    expect(d.match(/M /gu)).toHaveLength(2);
    expect(d.match(/Z/gu)).toHaveLength(2);
    expect(donut).toContain('fill-rule="evenodd"');
    expect(donut).toContain('fill="#2f5a65"');
  });

  it('path с A-сегментом: дуга уплотняется по углу, а не хордой', () => {
    const markup = dioramaMarkup([ARC_IN_PATH]);
    const floor = layerMarkup(markup, 'floor');
    const shape = primitiveBlock(floor, ARC_IN_PATH.id);
    expect(shape).toContain('<path d="M ');
    expect(shape).toContain('fill-rule="evenodd"');
    expect(shape).toContain('fill="#6b4a2a"');
    expect(shape).toContain('stroke-dasharray="7.2 5.6"');

    // Сэмплы дуги (2;2)→(8;2) радиусом 3 лежат на окружности центра (5;2).
    const [contour] = dioramaPrimitiveContours(ARC_IN_PATH);
    expect(contour.closed).toBe(true);
    // LOD-уплотнение дуги: 24 сэмпла (23 звена) вместо прежних 21.
    expect(contour.points).toHaveLength(24);
    for (const sample of contour.points) {
      // Обратная изометрия: x=(wx−wy)·cos30·40, y=(wx+wy)·0.5·40.
      const sum = sample.y / (0.5 * 40);
      const diff = sample.x / (Math.cos(Math.PI / 6) * 40);
      const worldX = (sum + diff) / 2;
      const worldY = (sum - diff) / 2;
      expect(Math.hypot(worldX - 5, worldY - 2)).toBeCloseTo(3, 9);
    }
  });
});
