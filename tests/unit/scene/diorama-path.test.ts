import { describe, expect, it } from 'vitest';

import {
  dioramaPrimitiveContours,
  dioramaPrimitivePoints,
  dioramaViewBox,
  isoProject,
  makeLabel,
  makePath,
  type DioramaWallObject,
  type ScenePrimitive,
  type SceneRenderModel,
} from '@/lib/scene';

import {
  dioramaMarkup,
  groupBlock,
  layerMarkup,
  modelFor,
  point,
  primitiveBlock,
  wallObjectsOf,
} from '@tests/support/curve-render-shapes';
import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';

/**
 * Кривые v7 в диораме: `arc` и контуры `path` уплотняются ядром (L — напрямую,
 * C — по плоскостности, A — по углу); замкнутые — контур на полу или
 * экструзия стены, открытые — плоская линия/ломаная, `wall` — призмы рёбер.
 * Подписи, viewBox, глубина и `groupId` проверяются вместе с этим.
 */

const CLOSED_WALL = {
  ...makePath(GRID, [point(3, 3), point(7, 3), point(5, 7)], {
    role: 'wall',
    closed: true,
    label: 'Curved wall',
  }),
  wallMode: 'line' as const,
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
  return modelFor(primitives);
}

function render(primitives: ScenePrimitive[] = PRIMITIVES): string {
  return dioramaMarkup(primitives);
}

function wallObjects(scene: SceneRenderModel): DioramaWallObject[] {
  return wallObjectsOf(scene);
}

describe('диорама: геометрия кривых', () => {
  it('сэмплы C-кривой — адаптивное уплотнение ядра, проекция в изометрию', () => {
    const closed = dioramaPrimitiveContours(CLOSED_FLOOR);
    expect(closed).toHaveLength(1);
    expect(closed[0].closed).toBe(true);
    // C-сегменты уплотняются по плоскостности: 64 сэмпла на 4 сегмента.
    expect(closed[0].points).toHaveLength(64);
    expect(closed[0].points[0]).toEqual(isoProject(2, 2));
    expect(closed[0].points[63]).not.toEqual(closed[0].points[0]);
    // `dioramaPrimitivePoints` — те же точки по контурам подряд.
    expect(dioramaPrimitivePoints(CLOSED_FLOOR)).toEqual(
      closed.flatMap((contour) => contour.points),
    );
    const door = dioramaPrimitivePoints(OPEN_DOOR);
    // Прямая двухточечная C-кривая плоская: достаточно концов.
    expect(door).toEqual([isoProject(1, 12), isoProject(5, 12)]);
  });

  it('замкнутая wall-кривая экструдируется как контур, открытая — как ломаная', () => {
    const walls = wallObjects(model());
    // Замкнутая C-кривая: LOD-уплотнение даёт 58 сэмплов → 58 призм рёбер и
    // 58 кубов вершин (до LOD было 48 при фиксированной стрелке 0.01 клетки).
    expect(
      walls.filter((wall) => wall.id.startsWith(`${CLOSED_WALL.id}:`)),
    ).toHaveLength(58);
    expect(walls.some((wall) => wall.id === `${CLOSED_WALL.id}:s0`)).toBe(true);
    expect(walls.some((wall) => wall.id === `${CLOSED_WALL.id}:s57`)).toBe(
      true,
    );
    expect(walls.some((wall) => wall.id === `${CLOSED_WALL.id}:s58`)).toBe(
      false,
    );
    // Открытая прямая: 2 сэмпла → 1 ребро и 2 куба.
    expect(
      walls.filter((wall) => wall.id.startsWith(`${OPEN_WALL.id}:`)),
    ).toHaveLength(1);
    expect(walls.some((wall) => wall.id === `${OPEN_WALL.id}:s0`)).toBe(true);
    expect(walls.some((wall) => wall.id === `${OPEN_WALL.id}:s1`)).toBe(false);
    expect(
      walls.find((wall) => wall.id === `${OPEN_WALL.id}:s0`)?.faces.length,
    ).toBeGreaterThan(0);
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

describe('диорама: разметка кривых на полу', () => {
  it('path: замкнутый контур — path с evenodd, открытый — линия', () => {
    const markup = render();
    const floor = layerMarkup(markup, 'floor');
    const floorPath = primitiveBlock(floor, CLOSED_FLOOR.id);
    expect(floorPath).toContain('data-primitive-kind="path"');
    expect(floorPath).toContain('data-primitive-role="floor"');
    expect(floorPath).toContain('<path d="M ');
    expect(floorPath).toContain('fill-rule="evenodd"');
    expect(floorPath).toContain('fill="#3a4250"');
    expect(floorPath).not.toContain('stroke="');
    // Замкнутое кольцо закрывается Z.
    expect(/d="[^"]* Z"/u.test(floorPath)).toBe(true);

    const door = primitiveBlock(floor, OPEN_DOOR.id);
    expect(door).toContain('data-primitive-kind="path"');
    expect(door).toContain('data-primitive-role="door"');
    expect(door).toContain('<path d="M -381.05 260 L -242.49 340"');
    expect(door).toContain('fill="none"');
    expect(door).toContain('stroke-dasharray="7.2 5.6"');
    expect(door).not.toContain(' Z"');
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
    const labels = groupBlock(markup, 'data-layer="labels"');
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
    const floor = layerMarkup(markup, 'floor');
    const line = primitiveBlock(floor, hazard.id);
    expect(line).toContain('<path d="M ');
    expect(line).toContain('stroke-dasharray="7.2 5.6"');
    expect(line).toContain('stroke-width="16"');
    expect(line).toContain('fill="none"');
  });
});
