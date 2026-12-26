import { describe, expect, it } from 'vitest';

import {
  normalizeSceneRecord,
  parseSceneValue,
  resolveWallMode,
  SCENE_SCHEMA_VERSION,
  upgradeSceneV11,
} from '@/lib/scene';

import { testArc, testPath } from '@tests/support/curve-validation-shapes';
import { makeTestScene } from '@tests/support/scene-fixtures';

function rawScene(primitives: unknown[], version = 12) {
  return {
    ...makeTestScene(),
    v: version,
    primitives,
  } as unknown as Record<string, unknown>;
}

function rect(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sp_0000000001',
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    x: 4,
    y: 4,
    w: 6,
    h: 3,
    ...overrides,
  };
}

function polygon(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sp_0000000002',
    kind: 'polygon',
    role: 'wall',
    opacity: 1,
    points: [
      { x: 2, y: 2 },
      { x: 6, y: 2 },
      { x: 4, y: 5 },
    ],
    ...overrides,
  };
}

describe('v12: wallMode', () => {
  it('замкнутая стена без поля получает дефолт area', () => {
    const parsed = parseSceneValue(rawScene([rect()]), null, false);
    expect(parsed.v).toBe(SCENE_SCHEMA_VERSION);
    expect(parsed.primitives[0]).toMatchObject({ wallMode: 'area' });
  });

  it('явный режим сохраняется', () => {
    const parsed = parseSceneValue(
      rawScene([rect({ wallMode: 'line' })]),
      null,
      false,
    );
    expect(parsed.primitives[0]).toMatchObject({ wallMode: 'line' });
  });

  it('открытая стена и не-стена не хранят режим', () => {
    const open = {
      id: 'sp_0000000003',
      kind: 'polyline',
      role: 'wall',
      opacity: 1,
      points: [
        { x: 2, y: 2 },
        { x: 6, y: 2 },
      ],
    };
    const parsed = parseSceneValue(rawScene([open]), null, false);
    expect(parsed.primitives[0]).not.toHaveProperty('wallMode');
    expect(() =>
      parseSceneValue(
        rawScene([open, rect({ wallMode: 'line' })]),
        null,
        false,
      ),
    ).not.toThrow();
    expect(() =>
      parseSceneValue(
        rawScene([
          {
            id: 'sp_0000000004',
            kind: 'polyline',
            role: 'wall',
            opacity: 1,
            points: [
              { x: 2, y: 2 },
              { x: 6, y: 2 },
            ],
            wallMode: 'line',
          },
        ]),
        null,
        false,
      ),
    ).toThrow('wallMode is allowed only for closed wall shapes');
  });

  it('wallMode запрещён у не-стены, метки и с неверным значением', () => {
    for (const primitive of [
      rect({ role: 'floor', wallMode: 'line' }),
      {
        ...rect({ wallMode: 'line' }),
        id: 'sp_0000000005',
        kind: 'label',
        text: 'x',
        x: 2,
        y: 2,
        opacity: 1,
      },
      rect({ wallMode: 'solid' }),
    ]) {
      expect(() =>
        parseSceneValue(rawScene([primitive]), null, false),
      ).toThrow();
    }
  });

  it('v11→v12: тонкие rect и малые ellipse — area, остальные закрытые — line, открытые без поля', () => {
    const primitives = [
      rect({ id: 'sp_0000000001', x: 1, y: 1, w: 22, h: 0.5 }),
      rect({ id: 'sp_0000000002', x: 4, y: 4, w: 16, h: 10 }),
      {
        id: 'sp_0000000003',
        kind: 'ellipse',
        role: 'wall',
        opacity: 1,
        cx: 7,
        cy: 7,
        rx: 1,
        ry: 1,
      },
      {
        id: 'sp_0000000004',
        kind: 'ellipse',
        role: 'wall',
        opacity: 1,
        cx: 12,
        cy: 8,
        rx: 8,
        ry: 6,
      },
      polygon({ id: 'sp_0000000005' }),
      testPath({
        id: 'sp_0000000006',
        role: 'wall',
        contours: [
          {
            closed: true,
            start: { x: 2, y: 2 },
            segments: [
              { type: 'L', x: 6, y: 2 },
              { type: 'L', x: 6, y: 6 },
              { type: 'L', x: 2, y: 6 },
            ],
          },
        ],
      }),
      testPath({ id: 'sp_0000000007', role: 'wall' }),
      testArc({ id: 'sp_0000000008', closed: true }),
      testArc({ id: 'sp_0000000009', closed: false }),
    ];
    const parsed = normalizeSceneRecord(rawScene(primitives, 11))!;
    expect(parsed.v).toBe(12);
    const modes = parsed.primitives.map((primitive) =>
      'wallMode' in primitive ? primitive.wallMode : null,
    );
    expect(modes).toEqual([
      'area',
      'line',
      'area',
      'line',
      'line',
      'line',
      null,
      'line',
      null,
    ]);
    expect(upgradeSceneV11(rawScene(primitives, 11))).toMatchObject({
      v: 12,
    });
  });

  it('v11 с wallMode не поднимается', () => {
    expect(
      normalizeSceneRecord(rawScene([rect({ wallMode: 'line' })], 11)),
    ).toBeNull();
    expect(
      upgradeSceneV11(rawScene([rect({ wallMode: 'line' })], 11)),
    ).toBeNull();
  });
});

describe('resolveWallMode', () => {
  it('возвращает area по умолчанию только для замкнутой стены', () => {
    expect(
      resolveWallMode({
        id: 'sp_0000000001',
        kind: 'rect',
        role: 'wall',
        opacity: 1,
        x: 1,
        y: 1,
        w: 4,
        h: 0.5,
      }),
    ).toBe('area');
    expect(
      resolveWallMode({
        id: 'sp_0000000002',
        kind: 'rect',
        role: 'wall',
        opacity: 1,
        x: 1,
        y: 1,
        w: 4,
        h: 0.5,
        wallMode: 'line',
      }),
    ).toBe('line');
    expect(
      resolveWallMode({
        id: 'sp_0000000003',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 1, y: 1 },
          { x: 4, y: 1 },
        ],
      }),
    ).toBeUndefined();
    expect(
      resolveWallMode({
        id: 'sp_0000000004',
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 1,
        y: 1,
        w: 4,
        h: 4,
      }),
    ).toBeUndefined();
  });
});
