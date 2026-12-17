import { describe, expect, it } from 'vitest';

import { SCENE_PALETTE } from '@/lib/scene';

import {
  dValues as allD,
  ARC_CLOSED_FLOOR,
  ARC_OPEN_WALL,
  arcPrimitive,
  DONUT_PATH as DONUT,
  flatMarkup,
  MIXED_PATH as MIXED,
  PATH_A,
  primitiveBlock,
} from '@tests/support/curve-render-shapes';

/**
 * Кривые в плоской карте и скосе: `arc` → ровная SVG-`A` (замкнутая — с
 * хордой и `Z`), v7-`path` → `M/L/C/A`, evenodd-дырки, смешанные контуры
 * (замкнутые заливаются, открытые обводятся) и скос внешней матрицей,
 * который не превращает дуги в ломаные.
 */

const ARC_CLOSED_DOOR = arcPrimitive(
  'sp_ARC0000003',
  { cx: 6, cy: 6, rx: 2, ry: 1, start: 30, end: 150 },
  { closed: true, role: 'door' },
);

describe('arc: SVG A в плоской карте и скосе', () => {
  it('открытая дуга-стена — M + A без Z, stroke-only', () => {
    const wall = primitiveBlock(flatMarkup([ARC_OPEN_WALL]), ARC_OPEN_WALL.id);
    expect(wall).toContain('data-primitive-kind="arc"');
    expect(wall).toContain('d="M 440 320 A 120 80 0 0 1 200 320"');
    expect(wall).toContain('fill="none"');
    expect(wall).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    expect(wall).toContain('stroke-width="9.6"');
    expect(wall).not.toContain('stroke-dasharray');
    expect(wall).not.toContain(' Z"');
  });

  it('замкнутая дуга-заливка — A + хорда L + Z и заливка ролью', () => {
    const floor = primitiveBlock(
      flatMarkup([ARC_CLOSED_FLOOR]),
      ARC_CLOSED_FLOOR.id,
    );
    expect(floor).toContain('d="M 440 320 A 120 80 0 0 1 200 320 L 440 320 Z"');
    expect(floor).toContain('fill-rule="evenodd"');
    expect(floor).toContain(`fill="${SCENE_PALETTE.floor}"`);
    expect(floor).not.toContain('stroke="');
  });

  it('замкнутая дуга-дверь — stroke-only с хордой и пунктиром роли', () => {
    const door = primitiveBlock(
      flatMarkup([ARC_CLOSED_DOOR]),
      ARC_CLOSED_DOOR.id,
    );
    // 30° → 150°: эллипс rx=2, ry=1; хорда замыкает область.
    expect(door).toContain(
      'd="M 309.28 260 A 80 40 0 0 1 170.72 260 L 309.28 260 Z"',
    );
    expect(door).toContain('fill="none"');
    expect(door).toContain(`stroke="${SCENE_PALETTE.doorEdge}"`);
    expect(door).toContain('stroke-width="9.6"');
    expect(door).toContain('stroke-dasharray="7.2 5.6"');
  });

  it('скос — внешняя матрица; локальная A не превращается в ломаную', () => {
    const flatWall = primitiveBlock(
      flatMarkup([ARC_OPEN_WALL]),
      ARC_OPEN_WALL.id,
    );
    const skewMarkup = flatMarkup([ARC_OPEN_WALL], 'skew');
    expect(skewMarkup).toContain('data-view="skew"');
    expect(skewMarkup).toContain('transform="matrix');
    const skewWall = primitiveBlock(skewMarkup, ARC_OPEN_WALL.id);
    const [flatD] = allD(flatWall);
    const [skewD] = allD(skewWall);
    expect(skewD).toBe(flatD);
    // Ровно одна команда A и ни одной L: дуга остаётся дугой под матрицей.
    expect(skewD.match(/A /gu)).toHaveLength(1);
    expect(skewD).not.toContain(' L ');
  });
});

describe('path: evenodd-дырки, смешанные контуры и A-сегменты', () => {
  it('два замкнутых контура — один path с fill-rule="evenodd" (дырка)', () => {
    const donut = primitiveBlock(flatMarkup([DONUT]), DONUT.id);
    expect(donut.match(/<path /gu)).toHaveLength(1);
    expect(donut).toContain('fill-rule="evenodd"');
    expect(donut).toContain(`fill="${SCENE_PALETTE.water}"`);
    expect(donut).not.toContain('stroke="');
    expect(allD(donut)).toEqual([
      'M 40 40 L 360 40 L 360 360 L 40 360 L 40 40 Z M 120 120 L 280 120 L 280 280 L 120 280 L 120 120 Z',
    ]);
  });

  it('смешанный path: замкнутый контур заливается, открытый — линия', () => {
    const mixed = primitiveBlock(flatMarkup([MIXED]), MIXED.id);
    expect(mixed.match(/<path /gu)).toHaveLength(2);
    const ds = allD(mixed);
    // Замкнутый слой: заливка + evenodd, без обводки (не dash).
    expect(ds[0]).toBe('M 40 40 L 200 40 L 200 200 L 40 200 L 40 40 Z');
    expect(mixed).toContain(
      `d="${ds[0]}" fill-rule="evenodd" fill="${SCENE_PALETTE.floor}"`,
    );
    // Открытый слой: только обводка, без Z — заливка его не задевает.
    expect(ds[1]).toBe('M 280 80 L 440 80 L 440 240');
    expect(ds[1]).not.toContain('Z');
    expect(mixed).toContain(
      `d="${ds[1]}" fill="none" stroke="${SCENE_PALETTE.floor}" stroke-width="9.6"`,
    );
  });

  it('A-сегмент path рисуется ровной дугой A в flat и в скосе', () => {
    const flatPath = primitiveBlock(flatMarkup([PATH_A]), PATH_A.id);
    expect(flatPath).toContain('d="M 80 80 A 120 120 0 0 1 320 80 L 80 80 Z"');
    expect(flatPath).toContain('fill-rule="evenodd"');
    const skewMarkup = flatMarkup([PATH_A], 'skew');
    const skewPath = primitiveBlock(skewMarkup, PATH_A.id);
    expect(allD(skewPath)[0]).toBe(allD(flatPath)[0]);
    expect(skewMarkup).toContain('transform="matrix');
  });
});
