import { describe, expect, it } from 'vitest';

import {
  parseSceneValue,
  type ScenePrimitive,
  type SceneToken,
} from '@/lib/scene';
import { normalizeImportedGeometry } from '@/lib/transfer/import-geometry';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene,
} from '@tests/support/scene-fixtures';

/**
 * Snap-нормализация геометрии импорта: старые portable-бэкапы с координатами
 * вне шага 0.5 должны стать валидными для строгого PATCH, при этом законные
 * четвертные эллипсы и все не-геометрические поля сохраняются.
 */

const RECT_ID = 'sp_0123456789';
const ELLIPSE_ID = 'sp_ABCDEFGHJK';
const POLYGON_ID = 'sp_0000000001';
const POLYLINE_ID = 'sp_0000000002';
const LABEL_ID = 'sp_0000000003';

function rect(overrides: Record<string, unknown> = {}) {
  return {
    id: RECT_ID,
    kind: 'rect',
    role: 'floor',
    opacity: 0.8,
    x: 1.3,
    y: 2.2,
    w: 2.7,
    h: 3.1,
    ...overrides,
  } as unknown as ScenePrimitive;
}

function ellipse(overrides: Record<string, unknown> = {}) {
  return {
    id: ELLIPSE_ID,
    kind: 'ellipse',
    role: 'water',
    opacity: 1,
    cx: 2.75,
    cy: 2.25,
    rx: 0.75,
    ry: 0.75,
    ...overrides,
  } as unknown as ScenePrimitive;
}

function token(overrides: Record<string, unknown> = {}) {
  return {
    id: 'tk_0123456789',
    kind: 'enemy',
    label: 'Страж',
    x: 1.3,
    y: 2.8,
    size: 2,
    visible: true,
    showHp: false,
    ...overrides,
  } as unknown as SceneToken;
}

/** Нормализованные примитивы/токены проходят строгий серверный разбор. */
function expectStrictlyValid(
  primitives: ScenePrimitive[],
  tokens: SceneToken[] = [],
): void {
  const valid = parseSceneValue(
    makeTestScene({ primitives, tokens }),
    null,
    true,
  );
  expect(valid.primitives).toHaveLength(primitives.length);
  expect(valid.tokens).toHaveLength(tokens.length);
}

describe('rect: округление и вписывание в сетку', () => {
  it('округляет x/y/w/h к 0.5 и сохраняет стиль и подпись', () => {
    const source = rect({
      label: 'Зал',
      dash: true,
      dashSpacing: 2.5,
    });
    const { primitives } = normalizeImportedGeometry(GRID, [source], []);
    expect(primitives[0]).toMatchObject({
      id: RECT_ID,
      role: 'floor',
      opacity: 0.8,
      x: 1.5,
      y: 2,
      w: 2.5,
      h: 3,
      label: 'Зал',
      dash: true,
      dashSpacing: 2.5,
    });
    expectStrictlyValid(primitives);
  });

  it('сдвигает и ужимает прямоугольник в границы сетки', () => {
    const edge = rect({ x: 23.7, y: 15.2, w: 3.3, h: 2.4 });
    const huge = rect({
      id: 'sp_0000000001',
      x: 5.2,
      y: 4.4,
      w: 99,
      h: 99,
    });
    const tiny = rect({
      id: 'sp_0000000002',
      x: 5.2,
      y: 5.2,
      w: 0.2,
      h: -1,
    });
    const { primitives } = normalizeImportedGeometry(
      GRID,
      [edge, huge, tiny],
      [],
    );
    expect(primitives[0]).toMatchObject({ x: 20.5, y: 13.5, w: 3.5, h: 2.5 });
    expect(primitives[1]).toMatchObject({ x: 0, y: 0, w: 24, h: 16 });
    expect(primitives[2]).toMatchObject({ x: 5, y: 5, w: 0.5, h: 0.5 });
    expectStrictlyValid(primitives);
  });
});

describe('ellipse: четвертные эллипсы и пересборка рамки', () => {
  it('не меняет законный четвертный эллипс с рамкой на 0.5', () => {
    const quarter = ellipse({ cx: 2.75, cy: 2.25, rx: 0.75, ry: 0.75 });
    const { primitives } = normalizeImportedGeometry(GRID, [quarter], []);
    expect(primitives[0]).toMatchObject({
      cx: 2.75,
      cy: 2.25,
      rx: 0.75,
      ry: 0.75,
    });
    expectStrictlyValid(primitives);
  });

  it('округляет не-сеточную рамку и пересобирает cx/rx/cy/ry', () => {
    const legacy = ellipse({ cx: 8, cy: 6, rx: 2.5, ry: 1.8 });
    const { primitives } = normalizeImportedGeometry(GRID, [legacy], []);
    // Рамка по y: 4.2…7.8 → 4…8, значит cy=6, ry=2; по x всё уже на 0.5.
    expect(primitives[0]).toMatchObject({
      cx: 8,
      cy: 6,
      rx: 2.5,
      ry: 2,
    });
    expectStrictlyValid(primitives);
  });

  it('округляет оба края рамки, вписывает в сетку и держит rx/ry ≥ 0.5', () => {
    const skewed = ellipse({
      cx: 8.2,
      cy: 6.1,
      rx: 2.4,
      ry: 1.7,
    });
    const clipped = ellipse({
      id: 'sp_0000000001',
      cx: 23,
      cy: 1,
      rx: 2,
      ry: 1,
    });
    const tiny = ellipse({
      id: 'sp_0000000002',
      cx: 4,
      cy: 4,
      rx: 0.2,
      ry: 0.2,
    });
    const { primitives } = normalizeImportedGeometry(
      GRID,
      [skewed, clipped, tiny],
      [],
    );
    expect(primitives[0]).toMatchObject({
      cx: 8.25,
      cy: 6.25,
      rx: 2.25,
      ry: 1.75,
    });
    expect(primitives[1]).toMatchObject({ cx: 22.5, cy: 1, rx: 1.5, ry: 1 });
    expect(primitives[2]).toMatchObject({ cx: 4.5, cy: 4.5, rx: 0.5, ry: 0.5 });
    expectStrictlyValid(primitives);
  });
});

describe('polygon, holes, polyline и label', () => {
  it('округляет точки, дырки и прижимает их к сетке, сохраняя поля', () => {
    const polygon = {
      id: POLYGON_ID,
      kind: 'polygon',
      role: 'hazard',
      opacity: 0.9,
      dash: true,
      dashSpacing: 3,
      points: [
        { x: 1.3, y: 1.2 },
        { x: 5.7, y: 1.2 },
        { x: 5.7, y: 4.6 },
        { x: 1.3, y: 4.6 },
      ],
      holes: [
        [
          { x: 2.2, y: 2.2 },
          { x: 4.8, y: 2.2 },
          { x: 4.8, y: 3.8 },
        ],
      ],
    };
    const polyline = {
      id: POLYLINE_ID,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.6,
      width: 0.35,
      points: [
        { x: -1.2, y: 20.3 },
        { x: 25.1, y: -0.4 },
      ],
    };
    const label = {
      id: LABEL_ID,
      kind: 'label',
      x: 3.3,
      y: 5.6,
      text: 'Вход',
      opacity: 1,
      size: 2,
    };
    const { primitives } = normalizeImportedGeometry(
      GRID,
      [polygon, polyline, label] as unknown as ScenePrimitive[],
      [],
    );
    expect(primitives[0]).toMatchObject({
      id: POLYGON_ID,
      role: 'hazard',
      opacity: 0.9,
      dash: true,
      dashSpacing: 3,
      points: [
        { x: 1.5, y: 1 },
        { x: 5.5, y: 1 },
        { x: 5.5, y: 4.5 },
        { x: 1.5, y: 4.5 },
      ],
      holes: [
        [
          { x: 2, y: 2 },
          { x: 5, y: 2 },
          { x: 5, y: 4 },
        ],
      ],
    });
    expect(primitives[1]).toMatchObject({
      id: POLYLINE_ID,
      role: 'wall',
      opacity: 0.6,
      width: 0.35,
      points: [
        { x: 0, y: 16 },
        { x: 24, y: 0 },
      ],
    });
    expect(primitives[2]).toMatchObject({
      x: 3.5,
      y: 5.5,
      text: 'Вход',
      size: 2,
    });
    expectStrictlyValid(primitives);
  });

  it('прижимает метку к границам сетки', () => {
    const label = {
      id: LABEL_ID,
      kind: 'label',
      x: -1.2,
      y: 16.4,
      text: 'Край',
      opacity: 1,
    };
    const { primitives } = normalizeImportedGeometry(
      GRID,
      [label] as unknown as ScenePrimitive[],
      [],
    );
    expect(primitives[0]).toMatchObject({ x: 0, y: 16 });
    expectStrictlyValid(primitives);
  });
});

describe('tokens: сетка, границы и сохранение полей', () => {
  it('округляет x/y с учётом размера и не трогает остальные поля', () => {
    const first = token({
      id: 'tk_0123456789',
      kind: 'npc',
      characterId: 'ch_abc123',
      opacity: 0.7,
      manualVitals: { current: 5, max: 10 },
    });
    const second = token({
      id: 'tk_ABCDEFGHJK',
      size: 3,
      x: 23.7,
      y: 15.7,
    });
    const third = token({
      id: 'tk_0000000001',
      size: 1,
      x: -0.3,
      y: 16.2,
    });
    const { tokens } = normalizeImportedGeometry(
      GRID,
      [],
      [first, second, third],
    );
    expect(tokens[0]).toMatchObject({
      id: 'tk_0123456789',
      kind: 'npc',
      characterId: 'ch_abc123',
      opacity: 0.7,
      manualVitals: { current: 5, max: 10 },
      x: 1.5,
      y: 3,
      size: 2,
    });
    // size 3: максимум 21×13; y=15.5 прижимается к 13.
    expect(tokens[1]).toMatchObject({ x: 21, y: 13, size: 3 });
    expect(tokens[2]).toMatchObject({ x: 0, y: 15, size: 1 });
    expectStrictlyValid([], tokens);
  });
});

describe('контракт helper', () => {
  it('не мутирует вход и идемпотентен', () => {
    const primitives = [
      rect({ custom: 'keep-me' }),
      ellipse({ cx: 8, cy: 6, rx: 2.5, ry: 1.8 }),
      {
        id: POLYGON_ID,
        kind: 'polygon',
        role: 'floor',
        opacity: 1,
        points: [
          { x: 2.2, y: 2.2 },
          { x: 5.8, y: 2.2 },
          { x: 5.8, y: 5.8 },
        ],
      },
    ] as unknown as ScenePrimitive[];
    const tokens = [token({ extra: 'token-extra' })];
    const before = JSON.parse(JSON.stringify({ primitives, tokens }));

    const once = normalizeImportedGeometry(GRID, primitives, tokens);
    expect(JSON.parse(JSON.stringify({ primitives, tokens }))).toEqual(before);
    expect(once.primitives[0]).not.toBe(primitives[0]);
    expect(once.primitives[0]).toMatchObject({ custom: 'keep-me' });
    expect(once.tokens[0]).not.toBe(tokens[0]);
    expect(once.tokens[0]).toMatchObject({ extra: 'token-extra' });

    const twice = normalizeImportedGeometry(GRID, once.primitives, once.tokens);
    expect(twice).toEqual(once);
  });
});
