import { describe, expect, it } from 'vitest';

import {
  normalizeSceneRecord,
  parseScenePatch,
  parseSceneValue,
  type ScenePrimitive,
  type SceneRecord,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Сетка 0.5: запись проверяется строго (новые координаты вне шага — 400),
 * чтение с диска остаётся мягким к legacy-файлам, а PATCH разрешает
 * неизменённые legacy-значения текущей записи. Эллипс проверяется по углам
 * габаритной рамки: вписанный в протяжку с углами на сетке он имеет
 * четвертные `cx`/`rx`.
 */

const RECT_ID = 'sp_0123456789';
const ELLIPSE_ID = 'sp_ABCDEFGHJK';
const LABEL_ID = 'sp_0000000001';
const TOKEN_ID = 'tk_0123456789';
const NEW_TOKEN_ID = 'tk_ABCDEFGHJK';

function rect(overrides: Record<string, unknown> = {}) {
  return {
    id: RECT_ID,
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x: 1,
    y: 1,
    w: 2,
    h: 2,
    ...overrides,
  };
}

function ellipse(overrides: Record<string, unknown> = {}) {
  return {
    id: ELLIPSE_ID,
    kind: 'ellipse',
    role: 'water',
    opacity: 1,
    cx: 8,
    cy: 6,
    rx: 2.5,
    ry: 1.5,
    ...overrides,
  };
}

function token(overrides: Record<string, unknown> = {}) {
  return {
    id: TOKEN_ID,
    kind: 'enemy',
    label: 'Гарпия',
    x: 2,
    y: 2,
    size: 1,
    visible: true,
    showHp: false,
    ...overrides,
  };
}

function scene(overrides: Partial<SceneRecord> = {}): SceneRecord {
  return makeTestScene(overrides);
}

function withPrimitives(...primitives: unknown[]): SceneRecord {
  return scene({ primitives: primitives as ScenePrimitive[] });
}

function withTokens(...tokens: unknown[]): SceneRecord {
  return scene({ tokens: tokens as SceneToken[] });
}

/** Сцена, записанная мягким валидатором: координаты вне шага 0.5. */
function legacyScene(): SceneRecord {
  return scene({
    primitives: [
      rect({ x: 1.3, w: 2.5 }),
      ellipse({ ry: 1.8 }),
      {
        id: LABEL_ID,
        kind: 'label',
        x: 0.75,
        y: 2,
        text: 'Старая метка',
        opacity: 1,
      },
    ] as ScenePrimitive[],
    tokens: [token({ x: 1.3, y: 2.5 })] as SceneToken[],
  });
}

describe('сетка 0.5: запись строгая', () => {
  it.each([
    ['rect.x не по шагу', rect({ x: 1.3 }), 'rect.x must be snapped'],
    ['rect.y не по шагу', rect({ y: 1.3 }), 'rect.y must be snapped'],
    ['rect.w не по шагу', rect({ w: 1.25 }), 'rect.w must be 0.5'],
    ['rect.h не по шагу', rect({ h: 1.25 }), 'rect.h must be 0.5'],
    ['ellipse.ry не по шагу', ellipse({ ry: 1.8 }), 'ellipse must be snapped'],
    ['ellipse.cx не по шагу', ellipse({ cx: 8.3 }), 'ellipse must be snapped'],
    ['ellipse.cx вне сетки', ellipse({ cx: 25 }), 'ellipse.cx is outside'],
    [
      'полигон: точка вне шага',
      {
        id: RECT_ID,
        kind: 'polygon',
        role: 'floor',
        opacity: 1,
        points: [
          { x: 1.3, y: 1 },
          { x: 4, y: 1 },
          { x: 4, y: 4 },
        ],
      },
      'point.x must be snapped',
    ],
    [
      'полигон: дырка вне шага',
      {
        id: RECT_ID,
        kind: 'polygon',
        role: 'floor',
        opacity: 1,
        points: [
          { x: 1, y: 1 },
          { x: 8, y: 1 },
          { x: 8, y: 8 },
          { x: 1, y: 8 },
        ],
        holes: [
          [
            { x: 3, y: 3 },
            { x: 6, y: 3.3 },
            { x: 6, y: 6 },
          ],
        ],
      },
      'point.y must be snapped',
    ],
    [
      'label.x не по шагу',
      {
        id: LABEL_ID,
        kind: 'label',
        x: 1.3,
        y: 2,
        text: 'Метка',
        opacity: 1,
      },
      'label.x must be snapped',
    ],
  ])('отклоняет примитив: %s', (_name, primitive, message) => {
    expect(() =>
      parseSceneValue(withPrimitives(primitive), null, true),
    ).toThrow(message);
  });

  it('отклоняет токен вне шага и в PATCH, и в финальном разборе', () => {
    for (const bad of [token({ x: 1.3 }), token({ y: 1.3 })]) {
      expect(() => parseSceneValue(withTokens(bad), null, true)).toThrow(
        /token\.[xy] must be snapped/,
      );
    }
    expect(() =>
      parseScenePatch({ tokens: [token({ x: 1.3 })] }, makeTestScene().grid),
    ).toThrow('token.x must be snapped');
    expect(() =>
      parseScenePatch({ primitives: [rect({ x: 1.3 })] }, makeTestScene().grid),
    ).toThrow('rect.x must be snapped');
  });

  it('отклоняет NaN и Infinity в координатах', () => {
    expect(() =>
      parseSceneValue(withPrimitives(rect({ x: Number.NaN })), null, true),
    ).toThrow('rect.x must be snapped');
    expect(() =>
      parseSceneValue(
        withPrimitives(ellipse({ rx: Number.POSITIVE_INFINITY })),
        null,
        true,
      ),
    ).toThrow('ellipse.rx must be 0.5');
    expect(() =>
      parseSceneValue(withTokens(token({ y: Number.NaN })), null, true),
    ).toThrow('token.y must be snapped');
  });

  it('принимает координаты и размеры с шагом 0.5', () => {
    const valid = scene({
      primitives: [
        rect({ x: 1.5, y: 2, w: 2.5, h: 1.5 }),
        {
          id: LABEL_ID,
          kind: 'label',
          x: 2.5,
          y: 3,
          text: 'Метка',
          opacity: 1,
        },
      ] as ScenePrimitive[],
      tokens: [token({ x: 1.5, y: 2.5 })] as SceneToken[],
    });
    const parsed = parseSceneValue(valid, null, true);
    expect(parsed.primitives[0]).toMatchObject({
      x: 1.5,
      y: 2,
      w: 2.5,
      h: 1.5,
    });
    expect(parsed.tokens[0]).toMatchObject({ x: 1.5, y: 2.5 });
  });

  it('эллипс проверяется по углам габаритной рамки, а не по каждому полю', () => {
    // Протяжка с углами (2; 1.5) и (3.5; 3): центр и радиусы четвертные,
    // но габаритная рамка целиком лежит на сетке 0.5.
    const quarter = ellipse({ cx: 2.75, cy: 2.25, rx: 0.75, ry: 0.75 });
    const parsed = parseSceneValue(withPrimitives(quarter), null, true);
    expect(parsed.primitives[0]).toMatchObject({
      kind: 'ellipse',
      cx: 2.75,
      cy: 2.25,
      rx: 0.75,
      ry: 0.75,
    });

    // Та же четвертная пара, но рамка вне сетки: 1.75 и 3.25 не кратны 0.5.
    expect(() =>
      parseSceneValue(
        withPrimitives(ellipse({ cx: 2.5, cy: 2, rx: 0.75, ry: 0.5 })),
        null,
        true,
      ),
    ).toThrow('ellipse must be snapped');
  });
});

describe('legacy-координаты: чтение мягкое, PATCH точечный', () => {
  it('чтение с диска сохраняет координаты вне шага и не отправляет файл в карантин', () => {
    const legacy = legacyScene();
    const parsed = normalizeSceneRecord(legacy);
    expect(parsed).not.toBeNull();
    expect(parsed!.primitives[0]).toMatchObject({ x: 1.3, w: 2.5 });
    expect(parsed!.primitives[1]).toMatchObject({ ry: 1.8 });
    expect(parsed!.primitives[2]).toMatchObject({ x: 0.75 });
    expect(parsed!.tokens[0]).toMatchObject({ x: 1.3, y: 2.5 });
    // Строгий разбор той же записи (запись/импорт) её не принимает.
    expect(() => parseSceneValue(legacy, null, true)).toThrow();
  });

  it('мягкое чтение не ослабляет границы сетки и структуру', () => {
    expect(
      normalizeSceneRecord(withTokens(token({ x: 1.3, y: 25 }))),
    ).toBeNull();
    expect(
      normalizeSceneRecord(
        scene({
          initiative: {
            enabled: true,
            round: 1,
            turnTokenId: null,
            entries: [{ tokenId: 'tk_0000000001', value: 1 }],
          },
        }),
      ),
    ).toBeNull();
  });

  it('PATCH без геометрии (токены/инициатива) проходит на legacy-сцене', () => {
    const legacy = legacyScene();
    const added = token({ id: NEW_TOKEN_ID, x: 3, y: 3 });
    const patch = parseScenePatch(
      { tokens: [...legacy.tokens, added] },
      legacy.grid,
      { legacy },
    );
    expect(patch.tokens).toHaveLength(2);

    const candidate: SceneRecord = {
      ...legacy,
      tokens: patch.tokens!,
      rev: legacy.rev + 1,
    };
    const parsed = parseSceneValue(candidate, null, true, { legacy });
    expect(parsed.primitives[1]).toMatchObject({ ry: 1.8 });
    expect(parsed.tokens).toHaveLength(2);
  });

  it('PATCH с неизменённой legacy-геометрией проходит, новое значение вне шага — нет', () => {
    const legacy = legacyScene();
    // Редактор отправляет всю геометрию целиком: те же значения допустимы.
    expect(
      parseScenePatch(
        {
          primitives: legacy.primitives,
          tokens: legacy.tokens,
          name: 'Переименована',
        },
        legacy.grid,
        { legacy },
      ).primitives,
    ).toHaveLength(3);

    expect(() =>
      parseScenePatch(
        {
          primitives: legacy.primitives.map((primitive) =>
            primitive.kind === 'ellipse'
              ? { ...primitive, ry: 1.9 }
              : primitive,
          ),
        },
        legacy.grid,
        { legacy },
      ),
    ).toThrow('ellipse must be snapped');

    expect(() =>
      parseSceneValue(
        {
          ...legacy,
          primitives: [
            ...legacy.primitives,
            rect({ id: 'sp_0000000002', x: 1.7 }),
          ],
        },
        null,
        true,
        { legacy },
      ),
    ).toThrow('rect.x must be snapped');
  });

  it('новая сцена с координатами вне шага по-прежнему отклоняется', () => {
    const clean = scene();
    expect(() =>
      parseScenePatch({ primitives: [ellipse({ ry: 1.8 })] }, clean.grid),
    ).toThrow('ellipse must be snapped');
    expect(() =>
      parseSceneValue(
        { ...clean, primitives: [ellipse({ ry: 1.8 })] },
        null,
        true,
      ),
    ).toThrow('ellipse must be snapped');
  });
});
