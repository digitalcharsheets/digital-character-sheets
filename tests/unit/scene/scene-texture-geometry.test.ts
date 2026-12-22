import { describe, expect, it } from 'vitest';

import {
  validateSceneLayout,
  type LayoutScene,
  type PartyChapterRecord,
  type PartyLocationRecord,
} from '@/lib/parties/layout';
import {
  parseSceneValue,
  type ScenePrimitive,
  type SceneRecord,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  expectPrimitiveOnHalfGrid,
  expectTokenOnHalfGrid,
} from '@tests/support/scene-fixtures';
import {
  TEXTURE_IDS as ID,
  TEXTURE_BACKGROUND,
  TEXTURE_CANVAS,
  TEXTURE_EXPECTED,
  TEXTURE_LAYOUT,
  TEXTURE_LOCATION_ID,
  TEXTURE_LOCATION_NAME,
  TEXTURE_NEIGHBOR_ID,
  TEXTURE_NEIGHBOR_NAME,
  TEXTURE_NEIGHBOR_RECORD,
  TEXTURE_PORTAL_ID,
  TEXTURE_PORTAL_LABEL,
  TEXTURE_PORTAL_POINT,
  TEXTURE_SHOWCASE_ID,
  TEXTURE_SHOWCASE_RECORD,
} from '@tests/support/scene-texture';

/**
 * ─── LANDMARK: TEXTURE GEOMETRY CONTRACT ──────────────────────────────────
 * Состав showcase для фактур: все шесть ролей и все геометрические виды,
 * дырки polygon/path, замкнутые и открытые стены/дуги, matrix-фигуры и
 * полная группа. Отдельно — раскладка 48×32 и портал в локацию: портал
 * обязан быть валиден только на существующую соседнюю сцену той же локации.
 */

const parsed = parseSceneValue(TEXTURE_SHOWCASE_RECORD, new Set(), true);
const neighbor = parseSceneValue(TEXTURE_NEIGHBOR_RECORD, new Set(), true);
const shapes = parsed.primitives.filter(
  (primitive): primitive is SceneShapePrimitive => primitive.kind !== 'label',
);
const primitiveById = new Map(
  parsed.primitives.map((primitive) => [primitive.id, primitive]),
);
const byId = (id: string): ScenePrimitive => {
  const primitive = primitiveById.get(id);
  if (primitive === undefined) throw new Error(`нет примитива ${id}`);
  return primitive;
};
const role = (name: SceneShapePrimitive['role']) =>
  shapes.filter((shape) => shape.role === name);

function layoutInput(
  scenes: SceneRecord[],
  placement: Array<{ sceneId: string; x: number; y: number }>,
): Parameters<typeof validateSceneLayout>[0] {
  const location: PartyLocationRecord = {
    id: TEXTURE_LOCATION_ID,
    chapterId: 'ch_TEX0000001',
    name: TEXTURE_LOCATION_NAME,
    order: 0,
    cols: TEXTURE_CANVAS.cols,
    rows: TEXTURE_CANVAS.rows,
    grid: TEXTURE_LAYOUT.grid,
    background: TEXTURE_BACKGROUND,
    visibleToPlayers: false,
    scenes: placement,
    createdAt: TEXTURE_SHOWCASE_RECORD.createdAt,
    updatedAt: TEXTURE_SHOWCASE_RECORD.updatedAt,
  };
  const chapter: PartyChapterRecord = {
    id: 'ch_TEX0000001',
    name: 'Chapter One',
    order: 0,
    createdAt: TEXTURE_SHOWCASE_RECORD.createdAt,
    updatedAt: TEXTURE_SHOWCASE_RECORD.updatedAt,
  };
  const layoutScene = (scene: SceneRecord): LayoutScene => ({
    id: scene.id,
    grid: scene.grid,
    background: scene.background,
    ...(scene.locationId === undefined ? {} : { locationId: scene.locationId }),
    ...(scene.portals === undefined ? {} : { portals: scene.portals }),
  });
  return {
    chapters: [chapter],
    locations: [location],
    scenes: scenes.map(layoutScene),
  };
}

describe('фикстура «Texture showcase»: роли, геометрия, matrix и группа', () => {
  it('покрывает все роли и все геометрические виды', () => {
    expect([...new Set(shapes.map((shape) => shape.role))].sort()).toEqual([
      'decor',
      'door',
      'floor',
      'hazard',
      'wall',
      'water',
    ]);
    expect(
      [...new Set(parsed.primitives.map((primitive) => primitive.kind))].sort(),
    ).toEqual([
      'arc',
      'ellipse',
      'label',
      'path',
      'polygon',
      'polyline',
      'rect',
    ]);
    // Роли: floor — rect + path + matrix-rect; water — rect + matrix-эллипс;
    // hazard — polygon с дыркой + polyline + замкнутая arc; decor — эллипс +
    // rect; wall — rect, открытые polyline и arc; door — polyline.
    expect(
      Object.fromEntries(
        ['floor', 'wall', 'door', 'water', 'hazard', 'decor'].map((name) => [
          name,
          role(name as SceneShapePrimitive['role']).length,
        ]),
      ),
    ).toEqual({ floor: 4, wall: 5, door: 1, water: 2, hazard: 3, decor: 2 });
    expect(
      parsed.primitives
        .filter((primitive) => primitive.kind === 'label')
        .every((primitive) => !('role' in primitive)),
    ).toBe(true);
  });

  it('дырки: полигон с кольцом и path с A/C и вырезом', () => {
    const mosaic = byId(ID.hazardMosaic);
    expect(mosaic).toMatchObject({
      kind: 'polygon',
      role: 'hazard',
      dash: true,
      dashSpacing: 4,
    });
    if (mosaic.kind !== 'polygon') throw new Error('ожидался polygon');
    expect(mosaic.points).toHaveLength(4);
    expect(mosaic.holes).toHaveLength(1);
    expect(mosaic.holes![0]).toEqual([
      { x: 1.5, y: 6.5 },
      { x: 3.5, y: 6.5 },
      { x: 3.5, y: 7.5 },
      { x: 1.5, y: 7.5 },
    ]);

    const path = byId(ID.pathFloor);
    expect(path).toMatchObject({
      kind: 'path',
      role: 'floor',
      fillRule: 'evenodd',
    });
    if (path.kind !== 'path') throw new Error('ожидался path');
    // Внешний контур — C + A + L, внутренний — дырка из L.
    expect(path.contours).toHaveLength(2);
    const [outer, hole] = path.contours;
    expect(outer!.closed).toBe(true);
    expect(outer!.segments.map((segment) => segment.type)).toEqual([
      'C',
      'L',
      'A',
      'L',
      'L',
    ]);
    expect(outer!.segments[2]).toMatchObject({
      type: 'A',
      rx: 1.5,
      ry: 1.5,
      largeArc: false,
      sweep: true,
      x: 14.5,
      y: 7.5,
    });
    expect(hole!.closed).toBe(true);
    expect(hole!.segments.map((segment) => segment.type)).toEqual([
      'L',
      'L',
      'L',
      'L',
    ]);
    expect(hole!.start).toEqual({ x: 11, y: 7 });
    // Дырка целиком внутри внешнего контура: по обеим осям строго между
    // крайними точками внешнего контура.
    expect(hole!.start.x).toBeGreaterThan(outer!.start.x);
    expect(hole!.start.y).toBeGreaterThan(5.5);
    expect(hole!.start.y).toBeLessThan(outer!.start.y);
  });

  it('замкнутые и открытые стены, дуги, дверь и пунктирная трещина', () => {
    const wallKinds = new Set(role('wall').map((shape) => shape.kind));
    expect(wallKinds).toEqual(new Set(['rect', 'arc', 'polyline']));
    expect(byId(ID.wallKeep)).toMatchObject({
      kind: 'rect',
      role: 'wall',
      x: 14.5,
      y: 5.5,
      w: 1,
      h: 2,
    });
    expect(byId(ID.wallGateWest)).toMatchObject({
      kind: 'polyline',
      role: 'wall',
      width: 0.45,
    });
    expect(byId(ID.wallGateEast)).toMatchObject({
      kind: 'polyline',
      role: 'wall',
      width: 0.45,
    });
    expect(byId(ID.doorGate)).toMatchObject({
      kind: 'polyline',
      role: 'door',
      width: 0.3,
    });
    // Дверь стоит ровно в проёме между двумя участками стены.
    const west = byId(ID.wallGateWest);
    const east = byId(ID.wallGateEast);
    const door = byId(ID.doorGate);
    if (
      west.kind !== 'polyline' ||
      east.kind !== 'polyline' ||
      door.kind !== 'polyline'
    ) {
      throw new Error('ожидались polyline');
    }
    expect(west.points.at(-1)).toEqual(door.points[0]);
    expect(door.points.at(-1)).toEqual(east.points[0]);
    expect(west.points[0]!.y).toBe(9);

    // Замкнутая дуга — hazard-полумесяц, открытая — стена в группе.
    expect(byId(ID.hazardCrescent)).toMatchObject({
      kind: 'arc',
      role: 'hazard',
      closed: true,
      start: 30,
      end: 300,
    });
    expect(byId(ID.groupArc)).toMatchObject({
      kind: 'arc',
      role: 'wall',
      closed: false,
      width: 0.35,
    });
    expect(byId(ID.hazardFissure)).toMatchObject({
      kind: 'polyline',
      role: 'hazard',
      dash: true,
      dashSpacing: 2.5,
      width: 0.4,
    });
  });

  it('геометрия и токены лежат на сетке 0.5 в пределах 16×12', () => {
    for (const primitive of parsed.primitives) {
      expectPrimitiveOnHalfGrid(primitive, parsed.grid);
    }
    for (const token of parsed.tokens) {
      expectTokenOnHalfGrid(token, parsed.grid);
    }
    for (const primitive of neighbor.primitives) {
      expectPrimitiveOnHalfGrid(primitive, neighbor.grid);
    }
  });
});

describe('фикстура «Texture gallery»: раскладка 48×32 и портал в локации', () => {
  const placement = [
    {
      sceneId: TEXTURE_SHOWCASE_ID,
      x: TEXTURE_LAYOUT.scenes.showcase.x,
      y: TEXTURE_LAYOUT.scenes.showcase.y,
    },
    {
      sceneId: TEXTURE_NEIGHBOR_ID,
      x: TEXTURE_LAYOUT.scenes.neighbor.x,
      y: TEXTURE_LAYOUT.scenes.neighbor.y,
    },
  ];

  it('обе сцены 16×12 стоят в холсте 48×32 и проходят validateSceneLayout', () => {
    expect(TEXTURE_CANVAS).toEqual({ cols: 48, rows: 32 });
    expect(TEXTURE_LAYOUT.scenes.showcase).toMatchObject({ x: 0, y: 0 });
    expect(TEXTURE_LAYOUT.scenes.neighbor).toMatchObject({ x: 16, y: 0 });
    expect(TEXTURE_LAYOUT.grid).toEqual({ unit: 'm', size: 1 });
    expect(TEXTURE_LAYOUT.background).toBe('paper');
    expect(TEXTURE_EXPECTED.locationName).toBe(TEXTURE_LOCATION_NAME);
    expect(TEXTURE_EXPECTED.neighborSceneName).toBe(TEXTURE_NEIGHBOR_NAME);
    expect(
      validateSceneLayout(layoutInput([parsed, neighbor], placement)),
    ).toBeNull();
  });

  it('портал валиден только внутри локации и на существующую соседнюю сцену', () => {
    // Порталы у сцены без локации запрещены уже на строгом разборе.
    expect(() =>
      parseSceneValue(
        { ...TEXTURE_SHOWCASE_RECORD, locationId: undefined },
        new Set(),
        true,
      ),
    ).toThrow();

    // Цель вне локации/неизвестна — валидатор обязан её поймать, иначе
    // «нулевой» результат выше ничего бы не доказывал.
    const unknownTarget = parseSceneValue(
      {
        ...TEXTURE_SHOWCASE_RECORD,
        portals: [
          {
            id: TEXTURE_PORTAL_ID,
            targetSceneId: 'sc_TEX0000099',
            ...TEXTURE_PORTAL_POINT,
            label: TEXTURE_PORTAL_LABEL,
          },
        ],
      },
      new Set(),
      true,
    );
    expect(
      validateSceneLayout(layoutInput([unknownTarget, neighbor], placement))
        ?.code,
    ).toBe('portal_target_unknown');

    // Цель существует, но в другой локации (сосед без locationId): портал
    // обязан упереться в несовпадение локации, а не пройти молча.
    const stranger = parseSceneValue(
      { ...TEXTURE_NEIGHBOR_RECORD, locationId: undefined },
      new Set(),
      true,
    );
    expect(
      validateSceneLayout(layoutInput([parsed, stranger], [placement[0]!]))
        ?.code,
    ).toBe('portal_target_mismatch');
  });
});
