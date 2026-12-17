import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import {
  dioramaObjects,
  dioramaPrimitivePoints,
  dioramaViewBox,
  isoProject,
  makeLabel,
  makePath,
  pathToPolyline,
  toRenderModelFromRecord,
  type DioramaWallObject,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRenderModel,
} from '@/lib/scene';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene,
} from '@tests/support/scene-fixtures';

/**
 * Кривая в диораме: замкнутая — контур на полу либо экструзия стены (как
 * polygon), открытая — плоская линия по сэмплам (как polyline), wall —
 * экструзия ломаной по сэмплам. Подписи, viewBox, глубина и `groupId`
 * проверяются вместе с этим.
 */

const point = (x: number, y: number): ScenePoint => ({ x, y });

const CLOSED_WALL = {
  ...makePath(GRID, [point(3, 3), point(7, 3), point(5, 7)], {
    role: 'wall',
    closed: true,
    label: 'Curved wall',
  }),
  id: 'sp_0000000001',
};
const OPEN_WALL = {
  ...makePath(GRID, [point(10, 10), point(16, 10)], {
    role: 'wall',
    closed: false,
    width: 0.5,
  }),
  id: 'sp_0000000002',
};
const CLOSED_FLOOR = {
  ...makePath(GRID, [point(2, 2), point(6, 2), point(6, 6), point(2, 6)], {
    role: 'floor',
    closed: true,
  }),
  id: 'sp_0000000003',
};
const OPEN_DOOR = {
  ...makePath(GRID, [point(1, 12), point(5, 12)], {
    role: 'door',
    closed: false,
  }),
  id: 'sp_0000000004',
};
const LABEL = {
  ...makeLabel(GRID, point(12, 14), 'Room 7'),
  id: 'sp_0000000005',
};

const PRIMITIVES: ScenePrimitive[] = [
  CLOSED_WALL,
  OPEN_WALL,
  CLOSED_FLOOR,
  OPEN_DOOR,
  LABEL,
];

function model(primitives: ScenePrimitive[] = PRIMITIVES): SceneRenderModel {
  return toRenderModelFromRecord(makeTestScene({ primitives }));
}

function render(primitives: ScenePrimitive[] = PRIMITIVES): string {
  return renderToStaticMarkup(
    createElement(DioramaSvg, { scene: model(primitives) }),
  );
}

function wallObjects(scene: SceneRenderModel): DioramaWallObject[] {
  return dioramaObjects(scene).filter(
    (object): object is DioramaWallObject => object.kind === 'wall',
  );
}

/** Слой разметки по `data-layer`: от его начала до следующего слоя. */
function layer(markup: string, name: string): string {
  const start = markup.indexOf(`data-layer="${name}"`);
  expect(start).toBeGreaterThan(-1);
  const end = markup.indexOf('data-layer="', start + 1);
  return markup.slice(start, end === -1 ? undefined : end);
}

function block(markup: string, marker: string): string {
  const start = markup.indexOf(marker);
  if (start < 0) throw new Error(`фрагмент ${marker} не найден`);
  const end = markup.indexOf('</g>', start);
  if (end < 0) throw new Error(`закрытие ${marker} не найдено`);
  return markup.slice(start, end + 4);
}

describe('диорама: геометрия path', () => {
  it('сэмплы кривой — те же, что у pathToPolyline, и проецируются в изометрию', () => {
    const closed = dioramaPrimitivePoints(CLOSED_FLOOR);
    expect(closed).toEqual(
      pathToPolyline(CLOSED_FLOOR).map((sample) =>
        isoProject(sample.x, sample.y),
      ),
    );
    expect(closed).toHaveLength(32);
    const open = dioramaPrimitivePoints(OPEN_DOOR);
    expect(open).toHaveLength(9);
    expect(open[0]).toEqual(isoProject(1, 12));
    expect(open[8]).toEqual(isoProject(5, 12));
  });

  it('замкнутая wall-кривая экструдируется как контур, открытая — как ломаная', () => {
    const walls = wallObjects(model());
    const byId = (id: string) => walls.find((wall) => wall.id === id);
    // Замкнутая: 24 сэмпла → 24 призмы рёбер и 24 куба вершин.
    expect(
      walls.filter((wall) => wall.id.startsWith(`${CLOSED_WALL.id}:`)),
    ).toHaveLength(24);
    expect(walls.some((wall) => wall.id === `${CLOSED_WALL.id}:s0`)).toBe(true);
    expect(walls.some((wall) => wall.id === `${CLOSED_WALL.id}:s23`)).toBe(
      true,
    );
    expect(walls.some((wall) => wall.id === `${CLOSED_WALL.id}:s24`)).toBe(
      false,
    );
    // Открытая из двух точек: 9 сэмплов → 8 рёбер и 9 кубов.
    expect(
      walls.filter((wall) => wall.id.startsWith(`${OPEN_WALL.id}:`)),
    ).toHaveLength(8);
    expect(walls.some((wall) => wall.id === `${OPEN_WALL.id}:s8`)).toBe(false);
    expect(byId(`${OPEN_WALL.id}:s0`)?.faces.length).toBeGreaterThan(0);
    // Пол и дверь стен не дают.
    expect(walls.some((wall) => wall.id.startsWith(CLOSED_FLOOR.id))).toBe(
      false,
    );
    expect(walls.some((wall) => wall.id.startsWith(OPEN_DOOR.id))).toBe(false);
  });

  it('толщина открытой wall-кривой берётся из width', () => {
    const wide = wallObjects(model());
    const hasCorner = (walls: DioramaWallObject[], x: number, y: number) =>
      walls.some((wall) =>
        wall.faces.some((face) =>
          face.points.some(
            (corner) =>
              Math.abs(corner.x - isoProject(x, y, 1).x) < 1e-9 &&
              Math.abs(corner.y - isoProject(x, y, 1).y) < 1e-9,
          ),
        ),
      );
    // width 0.5 → половина 0.25: куб в (10;10) имеет угол (9.75;9.75;1).
    expect(hasCorner(wide, 9.75, 9.75)).toBe(true);
    expect(hasCorner(wide, 9.88, 9.88)).toBe(false);
    // Без width у открытой кривой — дефолт 0.24 (половина 0.12).
    const narrow = wallObjects(
      model(
        PRIMITIVES.map((primitive) =>
          primitive.id === OPEN_WALL.id
            ? { ...OPEN_WALL, width: 0.24 }
            : primitive,
        ),
      ),
    );
    expect(hasCorner(narrow, 9.88, 9.88)).toBe(true);
    expect(hasCorner(narrow, 9.75, 9.75)).toBe(false);
  });
});

describe('диорама: разметка path', () => {
  it('не-wall кривые лежат на полу: замкнутая — polygon, открытая — polyline', () => {
    const markup = render();
    const floor = layer(markup, 'floor');
    const floorClosed = block(floor, `data-primitive-id="${CLOSED_FLOOR.id}"`);
    expect(floorClosed).toContain('data-primitive-kind="path"');
    expect(floorClosed).toContain('data-primitive-role="floor"');
    expect(floorClosed).toContain('<polygon points="');

    const door = block(floor, `data-primitive-id="${OPEN_DOOR.id}"`);
    expect(door).toContain('data-primitive-kind="path"');
    expect(door).toContain('data-primitive-role="door"');
    expect(door).toContain('<polyline points="');
    expect(door).toContain('stroke-dasharray="7.2 5.6"');
    expect(door).toContain('fill="none"');
  });

  it('wall-кривые не дублируются на полу, а рисуются объёмными стенами', () => {
    const markup = render();
    expect(markup).not.toContain(`data-primitive-id="${CLOSED_WALL.id}"`);
    expect(markup).not.toContain(`data-primitive-id="${OPEN_WALL.id}"`);
    expect(markup).toContain(`data-wall-id="${CLOSED_WALL.id}:s0"`);
    expect(markup).toContain(`data-wall-id="${OPEN_WALL.id}:s0"`);
    expect(markup).toContain('data-wall-face="top"');
  });

  it('подписи кривой и метки остаются в верхнем слое', () => {
    const markup = render();
    const labels = block(markup, 'data-layer="labels"');
    expect(labels).toContain('data-label-kind="zone"');
    expect(labels).toContain('>Curved wall</text>');
    expect(labels).toContain('data-label-kind="label"');
    expect(labels).toContain('>Room 7</text>');
  });

  it('viewBox охватывает проекцию кривых и остаётся конечным', () => {
    const [x, y, width, height] = dioramaViewBox(model())
      .split(' ')
      .map(Number);
    expect([x, y, width, height].every(Number.isFinite)).toBe(true);
    const corners = [
      isoProject(3, 3),
      isoProject(7, 3),
      isoProject(5, 7),
      isoProject(10, 10),
      isoProject(16, 10),
      isoProject(1, 12),
      isoProject(5, 12),
    ];
    for (const corner of corners) {
      expect(corner.x).toBeGreaterThanOrEqual(x);
      expect(corner.x).toBeLessThanOrEqual(x + width);
      expect(corner.y).toBeGreaterThanOrEqual(y);
      expect(corner.y).toBeLessThanOrEqual(y + height);
    }
  });

  it('groupId не влияет на разметку диорамы', () => {
    const grouped = PRIMITIVES.map((primitive) =>
      primitive.id === CLOSED_WALL.id || primitive.id === LABEL.id
        ? { ...primitive, groupId: 'grp_0123456789' }
        : primitive,
    ) as ScenePrimitive[];
    expect(render(grouped)).toBe(render(PRIMITIVES));
  });

  it('открытая не-wall кривая с dash рисуется пунктиром по роли', () => {
    const hazard = {
      ...makePath(GRID, [point(8, 12), point(13, 13), point(18, 12)], {
        role: 'hazard',
        closed: false,
        width: 0.4,
      }),
      id: 'sp_0000000006',
    };
    const markup = render([hazard]);
    const floor = layer(markup, 'floor');
    const line = block(floor, `data-primitive-id="${hazard.id}"`);
    expect(line).toContain('<polyline points="');
    expect(line).toContain('stroke-dasharray="7.2 5.6"');
    expect(line).toContain('stroke-width="16"');
  });
});
