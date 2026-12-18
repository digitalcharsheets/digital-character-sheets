import { describe, expect, it } from 'vitest';

import {
  copySceneSelection,
  parseSceneValue,
  pasteSceneClipboard,
  SCENE_CLIPBOARD_KIND,
  SCENE_CLIPBOARD_VERSION,
  type SceneClipboardPayload,
  type SceneGrid,
  type ScenePrimitive,
  type SceneRecord,
} from '@/lib/scene';

import {
  clipboardScene,
  fillerLabels,
  fillerTokens,
  polygonOfPoints,
  SMALL_GRID,
} from '@tests/support/scene-clipboard-fixtures';

/**
 * Буфер сцены: клэмп в сетку целевой сцены (включая матричные фигуры, дуги и
 * токены), сдвиг, лимиты 300/64/600 и атомарный отказ. Сцена-источник имеет
 * сетку 24×24, цель — 16×12: часть объектов заведомо выходит за край.
 */

const SOURCE_GRID: SceneGrid = { cols: 24, rows: 24, unit: 'ft', size: 5 };

function expectValid(
  scene: SceneRecord,
  members: ReadonlySet<string> = new Set(),
) {
  expect(() =>
    parseSceneValue(scene, members as Set<string>, true),
  ).not.toThrow();
}

function clampSource(): SceneRecord {
  return clipboardScene({
    grid: SOURCE_GRID,
    primitives: [
      {
        id: 'sp_0000000001',
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 18,
        y: 14,
        w: 4,
        h: 4,
      },
      {
        id: 'sp_0000000002',
        kind: 'label',
        x: 20,
        y: 20,
        text: 'Угол',
        opacity: 1,
      },
      {
        id: 'sp_0000000003',
        kind: 'polygon',
        role: 'hazard',
        opacity: 1,
        points: [
          { x: 20, y: 18 },
          { x: 22, y: 18 },
          { x: 21, y: 20 },
        ],
      },
      {
        id: 'sp_0000000004',
        kind: 'arc',
        role: 'wall',
        opacity: 1,
        cx: 20,
        cy: 10,
        rx: 2,
        ry: 1,
        start: 0,
        end: 180,
        closed: false,
        width: 0.4,
      },
      {
        id: 'sp_0000000005',
        kind: 'rect',
        role: 'decor',
        opacity: 1,
        x: 1,
        y: 1,
        w: 2,
        h: 2,
        matrix: [1, 0, 0, 1, 14, 14],
      },
    ],
    tokens: [
      {
        id: 'tk_0000000001',
        kind: 'enemy',
        label: 'Большой',
        x: 20,
        y: 20,
        size: 2,
        visible: true,
        showHp: true,
      },
      {
        id: 'tk_0000000002',
        kind: 'npc',
        label: 'Малый',
        x: 20,
        y: 20,
        size: 1,
        visible: true,
        showHp: false,
      },
    ],
  });
}

function emptyTarget(overrides: Partial<SceneRecord> = {}): SceneRecord {
  return clipboardScene({
    grid: SMALL_GRID,
    primitives: [],
    tokens: [],
    ...overrides,
  });
}

describe('клэмп в сетку целевой сцены', () => {
  it('поджимает прямоугольник, метку, полигон, дугу, матричную фигуру и токены', () => {
    const source = clampSource();
    expectValid(source);
    const target = emptyTarget();
    const payload = copySceneSelection(source, {
      kind: 'mixed',
      primitiveIds: source.primitives.map((p) => p.id),
      tokenIds: source.tokens.map((t) => t.id),
    });
    const result = pasteSceneClipboard(target, payload, { sameTable: false });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const copies = result.scene.primitives;
    expect(copies).toHaveLength(5);
    // Прямоугольник 4×4 у правого нижнего угла сжат в половину клетки.
    expect(copies[0]).toMatchObject({
      kind: 'rect',
      x: 15.5,
      y: 11.5,
      w: 0.5,
      h: 0.5,
    });
    // Метка и вершины полигона прижаты к правому/нижнему краю сетки 16×12.
    expect(copies[1]).toMatchObject({ kind: 'label', x: 16, y: 12 });
    expect(copies[2]).toMatchObject({
      kind: 'polygon',
      points: [
        { x: 16, y: 12 },
        { x: 16, y: 12 },
        { x: 16, y: 12 },
      ],
    });
    // Дуга: полный эллипс вписан в 16×12, углы/радиусы остались дугой.
    const arc = copies[3];
    expect(arc.kind).toBe('arc');
    if (arc.kind === 'arc') {
      expect(arc.closed).toBe(false);
      expect(arc.cx - arc.rx).toBeGreaterThanOrEqual(0);
      expect(arc.cx + arc.rx).toBeLessThanOrEqual(16);
      expect(arc.cy - arc.ry).toBeGreaterThanOrEqual(0);
      expect(arc.cy + arc.ry).toBeLessThanOrEqual(12);
    }
    // Матричная фигура: мировой образ (локальный 1..3 + e/f) сдвинут в сетку.
    const matrixCopy = copies[4];
    expect(matrixCopy.kind).toBe('rect');
    if (matrixCopy.kind === 'rect') {
      expect(matrixCopy.matrix).toBeDefined();
      const [a, b, c, d, e, f] = matrixCopy.matrix ?? [1, 0, 0, 1, 0, 0];
      expect(a).toBe(1);
      expect(d).toBe(1);
      expect(b).toBe(0);
      expect(c).toBe(0);
      expect(matrixCopy.x + e).toBeGreaterThanOrEqual(-1e-4);
      expect(matrixCopy.x + matrixCopy.w + e).toBeLessThanOrEqual(16 + 1e-4);
      expect(matrixCopy.y + f).toBeGreaterThanOrEqual(-1e-4);
      expect(matrixCopy.y + matrixCopy.h + f).toBeLessThanOrEqual(12 + 1e-4);
    }
    // Токены: 2×2 прижат к (14,10), 1×1 — к (15,11).
    expect(result.scene.tokens[0]).toMatchObject({ size: 2, x: 14, y: 10 });
    expect(result.scene.tokens[1]).toMatchObject({ size: 1, x: 15, y: 11 });
    expectValid(result.scene);
  });

  it('offset сдвигает копии до клэмпа; отрицательный — прижимает к нулю', () => {
    const source = clipboardScene({
      grid: SMALL_GRID,
      primitives: [
        {
          id: 'sp_0000000001',
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 10,
          y: 8,
          w: 2,
          h: 2,
        },
      ],
      tokens: [
        {
          id: 'tk_0000000001',
          kind: 'enemy',
          label: 'Враг',
          x: 10,
          y: 8,
          size: 1,
          visible: true,
          showHp: false,
        },
      ],
    });
    const target = emptyTarget();
    const payload = copySceneSelection(source, {
      kind: 'mixed',
      primitiveIds: ['sp_0000000001'],
      tokenIds: ['tk_0000000001'],
    });
    const shifted = pasteSceneClipboard(target, payload, {
      sameTable: false,
      offset: { x: 4, y: 3 },
    });
    expect(shifted.ok).toBe(true);
    if (!shifted.ok) return;
    expect(shifted.scene.primitives[0]).toMatchObject({
      x: 14,
      y: 11,
      w: 2,
      h: 1,
    });
    expect(shifted.scene.tokens[0]).toMatchObject({ x: 14, y: 11 });
    expectValid(shifted.scene);

    const nearCorner = clipboardScene({
      grid: SMALL_GRID,
      primitives: [
        {
          id: 'sp_0000000001',
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 1,
          y: 1,
          w: 2,
          h: 2,
          label: 'Угол',
        },
      ],
      tokens: [],
    });
    const clamped = pasteSceneClipboard(
      target,
      copySceneSelection(nearCorner, {
        kind: 'primitive',
        ids: ['sp_0000000001'],
      }),
      { sameTable: false, offset: { x: -5, y: -5 } },
    );
    expect(clamped.ok).toBe(true);
    if (!clamped.ok) return;
    expect(clamped.scene.primitives[0]).toMatchObject({ x: 0, y: 0 });
    expectValid(clamped.scene);

    const badOffset = pasteSceneClipboard(target, payload, {
      sameTable: false,
      offset: { x: Number.NaN, y: 0 },
    });
    expect(badOffset.ok).toBe(false);
    if (!badOffset.ok) {
      expect(badOffset.reason).toBe('invalid-payload');
      expect(badOffset.scene).toBe(target);
    }
  });
});

describe('лимиты вставки', () => {
  it('300 примитивов: вставка сверх лимита отклоняется целиком', () => {
    const target = emptyTarget({ primitives: fillerLabels(300, SMALL_GRID) });
    expectValid(target);
    const payload = copySceneSelection(
      clipboardScene({
        grid: SMALL_GRID,
        primitives: [
          {
            id: 'sp_0000000001',
            kind: 'rect',
            role: 'floor',
            opacity: 1,
            x: 1,
            y: 1,
            w: 2,
            h: 2,
          },
        ],
        tokens: [],
      }),
      { kind: 'primitive', ids: ['sp_0000000001'] },
    );
    const result = pasteSceneClipboard(target, payload, { sameTable: true });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('limit-primitives');
    expect(result.scene).toBe(target);
    expect(target.primitives).toHaveLength(300);
  });

  it('64 токена: вставка сверх лимита отклоняется целиком', () => {
    const target = emptyTarget({ tokens: fillerTokens(64, SMALL_GRID) });
    expectValid(target);
    const payload = copySceneSelection(
      clipboardScene({
        grid: SMALL_GRID,
        primitives: [],
        tokens: [
          {
            id: 'tk_0000000001',
            kind: 'enemy',
            label: 'Лишний',
            x: 1,
            y: 1,
            size: 1,
            visible: true,
            showHp: false,
          },
        ],
      }),
      { kind: 'token', id: 'tk_0000000001' },
    );
    const result = pasteSceneClipboard(target, payload, { sameTable: true });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('limit-tokens');
    expect(result.scene).toBe(target);
    expect(target.tokens).toHaveLength(64);
  });

  it('600 точек: бюджет считается по сцене целиком', () => {
    // 9 полигонов × 64 точки = 576; вставка ещё 64 даёт 640 > 600.
    const polygons: ScenePrimitive[] = [];
    for (let index = 0; index < 9; index += 1) {
      polygons.push(
        polygonOfPoints(
          `sp_${String(index + 1).padStart(10, '0')}`,
          64,
          SMALL_GRID,
        ),
      );
    }
    const target = emptyTarget({ primitives: polygons });
    expectValid(target);
    const payload: SceneClipboardPayload = {
      kind: SCENE_CLIPBOARD_KIND,
      version: SCENE_CLIPBOARD_VERSION,
      primitives: [polygonOfPoints('sp_9999999999', 64, SMALL_GRID)],
      tokens: [],
    };
    const result = pasteSceneClipboard(target, payload, { sameTable: true });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('limit-points');
    expect(result.scene).toBe(target);
    expect(target.primitives).toHaveLength(9);
  });
});
