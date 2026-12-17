import { describe, expect, it } from 'vitest';

import {
  isKnifeEligible,
  makeEllipse,
  makeLabel,
  makePath,
  makePolyline,
  makeRect,
  type ScenePathPrimitive,
  type ScenePrimitive,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';
import {
  arcPrimitive,
  circlePath,
  KNIFE_OPEN_DECOR as OPEN_DECOR,
  KNIFE_OPEN_DECOR_PATH as OPEN_DECOR_PATH,
  KNIFE_OPEN_WALL as OPEN_WALL,
  point,
  KNIFE_OLD_WALL_CLOSED_PATH as WALL_CLOSED_PATH,
  KNIFE_OLD_WALL_ELLIPSE as WALL_ELLIPSE,
  KNIFE_OLD_WALL_RECT as WALL_RECT,
} from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE KNIFE: ELIGIBILITY ───────────────────────────────────
 * `isKnifeEligible(primitive, mode)` — что вообще можно резать ножом:
 *  - Split: любая стена (замкнутая/открытая, включая `arc`/`path`) и любая
 *    замкнутая фигура (rect, эллипс, polygon, closed `arc`, `path` с ≥1
 *    замкнутым контуром; `door`-заливка — тоже замкнутая фигура);
 *  - Window: стены и заливки — замкнутые фигуры с ролью не `wall`/`door`
 *    (`arc`/`path` — при ≥1 замкнутом контуре).
 * Открытые не-стены, открытые `arc`/`path` и метки не режутся; по умолчанию
 * режим — split.
 */

const SQUARE: ScenePrimitive = {
  ...makeRect(GRID, point(2, 2), point(10, 10), 'floor')!,
  id: 'sp_0000000001',
};
const CIRCLE: ScenePrimitive = {
  ...makeEllipse(GRID, point(5, 5), point(11, 11), 'water')!,
  id: 'sp_0000000002',
};
const CLOSED_PATH: ScenePathPrimitive = {
  ...makePath(GRID, [point(3, 12), point(7, 12), point(5, 15)], {
    role: 'water',
    closed: true,
  }),
  id: 'sp_0000000003',
};
const OPEN_PATH: ScenePathPrimitive = {
  ...makePath(GRID, [point(14, 12), point(20, 12)], {
    role: 'wall',
    closed: false,
  }),
  id: 'sp_0000000004',
};
const LINE: ScenePrimitive = makeLabel(GRID, point(16, 14), 'Метка');
describe('isKnifeEligible: что режется в каждом режиме', () => {
  it('split — стены и замкнутые фигуры; window — стены и заливки', () => {
    const cases: Array<[string, ScenePrimitive, boolean, boolean]> = [
      ['замкнутый пол', SQUARE, true, true],
      ['замкнутая вода-эллипс (заливка)', CIRCLE, true, true],
      ['замкнутая вода-кривая (заливка)', CLOSED_PATH, true, true],
      ['замкнутая стена-прямоугольник', WALL_RECT, true, true],
      ['замкнутая стена-эллипс', WALL_ELLIPSE, true, true],
      ['замкнутая стена-кривая', WALL_CLOSED_PATH, true, true],
      ['открытая стена-полилиния', OPEN_WALL, true, true],
      ['открытая стена-кривая', OPEN_PATH, true, true],
      ['открытая не-стена-полилиния', OPEN_DECOR, false, false],
      ['открытая не-стена-кривая', OPEN_DECOR_PATH, false, false],
      ['метка', LINE, false, false],
    ];
    for (const [name, primitive, split, window] of cases) {
      expect(isKnifeEligible(primitive, 'split'), `${name}: split`).toBe(split);
      expect(isKnifeEligible(primitive, 'window'), `${name}: window`).toBe(
        window,
      );
    }
    // Режим по умолчанию — split.
    expect(isKnifeEligible(SQUARE)).toBe(true);
    expect(isKnifeEligible(OPEN_WALL)).toBe(true);
    expect(isKnifeEligible(OPEN_DECOR)).toBe(false);
  });

  it('дуги и path: замкнутые — фигуры, открытые — только стены; door не заливка «Окна»', () => {
    const openArcWall = arcPrimitive(
      'sp_0000000020',
      { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
      { role: 'wall' },
    );
    const openArcDecor = {
      ...openArcWall,
      id: 'sp_0000000021',
      role: 'decor' as const,
    };
    const closedArcFill = arcPrimitive(
      'sp_0000000022',
      { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
      { closed: true, role: 'water' },
    );
    const closedArcWall = {
      ...closedArcFill,
      id: 'sp_0000000023',
      role: 'wall' as const,
    };
    const circleFill = circlePath('sp_0000000024', 8, 8, 3, { role: 'floor' });
    const openPathWall = { ...OPEN_PATH, id: 'sp_0000000025' };
    const openPathDecor = { ...OPEN_DECOR_PATH, id: 'sp_0000000026' };
    const doorClosed: ScenePrimitive = {
      ...makeRect(GRID, point(2, 2), point(6, 6), 'door')!,
      id: 'sp_0000000027',
    };
    const doorOpen = {
      ...makePolyline([point(2, 8), point(6, 8)], 'door'),
      id: 'sp_0000000028',
    };
    const cases: Array<[string, ScenePrimitive, boolean, boolean]> = [
      ['открытая стена-дуга', openArcWall, true, true],
      ['открытая не-стена-дуга', openArcDecor, false, false],
      ['закрытая дуга-заливка', closedArcFill, true, true],
      ['закрытая дуга-стена', closedArcWall, true, true],
      ['замкнутый path-круг (заливка)', circleFill, true, true],
      ['открытая path-стена', openPathWall, true, true],
      ['открытая path-не-стена', openPathDecor, false, false],
      ['дверь-заливка (замкнутая)', doorClosed, true, false],
      ['открытая дверь', doorOpen, false, false],
    ];
    for (const [name, primitive, split, window] of cases) {
      expect(isKnifeEligible(primitive, 'split'), `${name}: split`).toBe(split);
      expect(isKnifeEligible(primitive, 'window'), `${name}: window`).toBe(
        window,
      );
    }
  });
});
