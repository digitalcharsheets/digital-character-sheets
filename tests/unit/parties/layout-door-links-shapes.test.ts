import { describe, expect, it } from 'vitest';

import {
  planAdjacentDoorLinks,
  type DoorLinkScene,
} from '@/lib/parties/layout-door-links';
import {
  booleanOperation,
  makeEllipse,
  makePolygon,
  makePolyline,
  makeRect,
  type SceneGrid,
  type ScenePortal,
  type ScenePrimitive,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Формы дверей авто-связи: двери распознаются по `role: 'door'` независимо
 * от геометрии (rect/ellipse/polygon/polyline/arc/path и CSG-path после
 * булевой операции), а точка портала — центр габарита, зажатый в сетку.
 * Остальные правила (соседство, лимит, допуск) — в `layout-door-links.test.ts`.
 */

const A = 'sc_AAAAAAAAAA';
const B = 'sc_BBBBBBBBBB';
const GRID: SceneGrid = { cols: 8, rows: 6, unit: 'ft', size: 5 };

function scene(
  id: string,
  x: number,
  primitives: readonly ScenePrimitive[],
  portals?: ScenePortal[],
): DoorLinkScene {
  return {
    id,
    grid: GRID,
    placement: { x, y: 0 },
    primitives,
    ...(portals === undefined ? {} : { portals }),
  };
}

function required<T>(value: T | null, what: string): T {
  if (!value) throw new Error(`${what}: фикстура не создана`);
  return value;
}

function linkPoints(
  source: ScenePrimitive[],
  target: ScenePrimitive[],
): Array<[number, number, number, number]> {
  const plan = planAdjacentDoorLinks([
    scene(A, 0, source),
    scene(B, 8, target),
  ]);
  expect(plan.skipped).toEqual([]);
  return plan.links.map((link) => [
    link.portal.x,
    link.portal.y,
    link.reversePortal.x,
    link.reversePortal.y,
  ]);
}

/** Эллипс-дверь у правого края и линия-дверь у левого: центры (7,3) и (0,3). */
function ellipseAndLine(): {
  ellipse: SceneShapePrimitive;
  line: SceneShapePrimitive;
} {
  const ellipse = required(
    makeEllipse(GRID, { x: 6, y: 2 }, { x: 8, y: 4 }, 'door'),
    'ellipse',
  );
  const line = makePolyline(
    [
      { x: 0, y: 2 },
      { x: 0, y: 4 },
    ],
    'door',
  );
  return { ellipse, line };
}

describe('planAdjacentDoorLinks: формы дверей', () => {
  it('ellipse и polyline: портал в центре габарита, дуга/линия у края', () => {
    const { ellipse, line } = ellipseAndLine();
    expect(linkPoints([ellipse], [line])).toEqual([[7, 3, 0, 3]]);
  });

  it('polygon и path: заливка и контур считаются по габаритам', () => {
    const polygon = makePolygon(
      [
        { x: 7, y: 2 },
        { x: 8, y: 2 },
        { x: 8, y: 4 },
        { x: 7, y: 4 },
      ],
      'door',
    );
    const path: SceneShapePrimitive = {
      id: 'sp_AAAAAAAA34',
      kind: 'path',
      role: 'door',
      opacity: 1,
      fillRule: 'evenodd',
      contours: [
        {
          closed: true,
          start: { x: 0, y: 2 },
          segments: [
            { type: 'L', x: 1, y: 2 },
            { type: 'L', x: 1, y: 4 },
            { type: 'L', x: 0, y: 4 },
          ],
        },
      ],
    };
    expect(linkPoints([polygon], [path])).toEqual([[7.5, 3, 0.5, 3]]);
  });

  it('arc у правого края: 270° → 450° проходит через x=8 сверху вниз', () => {
    const arc: SceneShapePrimitive = {
      id: 'sp_AAAAAAAA35',
      kind: 'arc',
      role: 'door',
      opacity: 1,
      cx: 7,
      cy: 3,
      rx: 1,
      ry: 1,
      start: 270,
      end: 450,
      closed: false,
    };
    const line = makePolyline(
      [
        { x: 0, y: 2 },
        { x: 0, y: 4 },
      ],
      'door',
    );
    expect(linkPoints([arc], [line])).toEqual([[7.5, 3, 0, 3]]);
  });

  it('CSG-path: результат объединения эллипса и прямоугольника — дверь', () => {
    const ellipse = required(
      makeEllipse(GRID, { x: 6, y: 2 }, { x: 8, y: 4 }, 'door'),
      'ellipse',
    );
    const square = required(
      makeRect(GRID, { x: 7, y: 2.5 }, { x: 8, y: 4 }, 'door'),
      'rect',
    );
    const merged = booleanOperation(
      makeTestScene({ grid: GRID, primitives: [ellipse, square] }),
      { kind: 'merge', ids: [ellipse.id, square.id] },
    );
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    const csgDoor = merged.scene.primitives[0];
    expect(csgDoor).toMatchObject({ kind: 'path', role: 'door' });
    const line = makePolyline(
      [
        { x: 0, y: 2 },
        { x: 0, y: 4 },
      ],
      'door',
    );
    expect(linkPoints([csgDoor], [line])).toEqual([[7, 3, 0, 3]]);
  });

  it('не-дверь у границы не связывается: роль важнее формы', () => {
    const wall = required(
      makeRect(GRID, { x: 7, y: 2 }, { x: 8, y: 4 }, 'wall'),
      'wall',
    );
    const line = makePolyline(
      [
        { x: 0, y: 2 },
        { x: 0, y: 4 },
      ],
      'door',
    );
    const plan = planAdjacentDoorLinks([
      scene(A, 0, [wall]),
      scene(B, 8, [line]),
    ]);
    expect(plan.links).toEqual([]);
    expect(plan.skipped).toEqual([
      { sourceSceneId: A, targetSceneId: B, reason: 'no-door' },
    ]);
  });

  it('доделывание обратной стороны: якорь прямого портала — центр габарита двери', () => {
    const { ellipse, line } = ellipseAndLine();
    const existing: ScenePortal = {
      id: 'po_FWDAAAAA02',
      targetSceneId: B,
      x: 7,
      y: 3,
    };
    const plan = planAdjacentDoorLinks([
      scene(A, 0, [ellipse], [existing]),
      scene(B, 8, [line]),
    ]);
    expect(plan.skipped).toEqual([]);
    expect(plan.links).toHaveLength(1);
    expect(plan.links[0].mode).toBe('complete');
    expect(plan.links[0].portal).toEqual(existing);
    expect(plan.links[0].reversePortal).toMatchObject({
      targetSceneId: A,
      x: 0,
      y: 3,
    });
    // Сдвиг якоря даже на 0.5 — уже не совпадение с центром габарита.
    const shifted = planAdjacentDoorLinks([
      scene(A, 0, [ellipse], [{ ...existing, x: 7.5 }]),
      scene(B, 8, [line]),
    ]);
    expect(shifted.links).toEqual([]);
    expect(shifted.skipped).toEqual([
      { sourceSceneId: A, targetSceneId: B, reason: 'already-linked' },
    ]);
  });
});
