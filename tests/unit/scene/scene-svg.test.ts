import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { SceneSvg } from '@/components/scene/scene-svg';
import {
  estimateLabelWidth,
  SCENE_CELL_PX,
  toRenderModelFromRecord,
  type ScenePrimitive,
  type SceneRenderHp,
  type SceneRenderModel,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SCENE SVG (FLAT RENDERER) ──────────────────────────────────
 * Плоская карта — общий рендер редактора, галереи, вкладки игрока и ТВ.
 * Тесты держат контракт, который легко потерять: HP только при `showHp`,
 * нулевая доля без «точки», подписи не обрезаются картой, React экранирует
 * пользовательский текст, id паттерна уникален для каждого экземпляра.
 */

const CELL = SCENE_CELL_PX;
const TOKEN_LABEL_FONT = CELL * 0.26;
const ZONE_LABEL_FONT = CELL * 0.24;
const LABEL_EDGE_PAD = CELL * 0.08;

function token(overrides: Partial<SceneToken> = {}): SceneToken {
  return {
    id: 'tk_1',
    kind: 'pc',
    label: 'Mira Voss',
    x: 4,
    y: 4,
    size: 1,
    visible: true,
    showHp: true,
    ...overrides,
  };
}

function modelFor(
  tokens: SceneToken[],
  primitives: ScenePrimitive[] = [],
): SceneRenderModel {
  return toRenderModelFromRecord(makeTestScene({ tokens, primitives }));
}

function withHp(
  model: SceneRenderModel,
  hp: SceneRenderHp,
  tokenId = 'tk_1',
): SceneRenderModel {
  return {
    ...model,
    tokens: model.tokens.map((item) =>
      item.id === tokenId
        ? { ...item, presentation: { ...item.presentation, hp } }
        : item,
    ),
  };
}

function render(
  scene: SceneRenderModel,
  props: { turnTokenId?: string | null } = {},
): string {
  return renderToStaticMarkup(createElement(SceneSvg, { scene, ...props }));
}

function tokenLabelPosition(
  markup: string,
  occurrence = 0,
): {
  x: number;
  y: number;
} {
  const matches = [
    ...markup.matchAll(
      /<text data-testid="token-label" x="([^"]+)" y="([^"]+)"/g,
    ),
  ];
  const match = matches[occurrence];
  if (!match) throw new Error('подпись токена не найдена');
  return { x: Number(match[1]), y: Number(match[2]) };
}

function textPosition(markup: string, text: string): { x: number; y: number } {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(
    `<text x="([^"]+)" y="([^"]+)"[^>]*>${escaped}</text>`,
  ).exec(markup);
  if (!match) throw new Error(`подпись «${text}» не найдена`);
  return { x: Number(match[1]), y: Number(match[2]) };
}

describe('SceneSvg: HP и кольцо хода', () => {
  const half: SceneRenderHp = { ratio: 0.5, tone: 'mid' };

  it('рисует HP-кольцо только когда showHp открыт', () => {
    const shown = render(withHp(modelFor([token({ showHp: true })]), half));
    expect(shown).toContain('data-testid="token-hp-ring"');
    expect(shown).toContain('data-testid="token-hp-track"');
    expect(shown).toContain('data-testid="token-hp-arc"');

    // presentation.hp мог прийти из чужого адаптера, но без showHp кольца нет.
    const hidden = render(withHp(modelFor([token({ showHp: false })]), half));
    expect(hidden).not.toContain('data-testid="token-hp-ring"');
    expect(hidden).not.toContain('data-testid="token-hp-track"');
    expect(hidden).not.toContain('data-testid="token-hp-arc"');
  });

  it('при нулевой доле остаётся трек без дуги и без NaN', () => {
    const zero = render(withHp(modelFor([token()]), { ratio: 0, tone: 'low' }));
    expect(zero).toContain('data-testid="token-hp-track"');
    expect(zero).not.toContain('data-testid="token-hp-arc"');
    expect(zero).not.toContain('NaN');

    // NaN-доля не должна давать битый dasharray: дуга просто не рисуется.
    const broken = render(
      withHp(modelFor([token()]), { ratio: Number.NaN, tone: 'low' }),
    );
    expect(broken).toContain('data-testid="token-hp-track"');
    expect(broken).not.toContain('data-testid="token-hp-arc"');
    expect(broken).not.toContain('NaN');
  });

  it('доля зажимается в 0…1, длина дуги пропорциональна доле', () => {
    const dashOf = (markup: string): [number, number] => {
      const match =
        /<circle data-testid="token-hp-arc"[^>]*stroke-dasharray="([^"]+)"/.exec(
          markup,
        );
      if (!match) throw new Error('дуга HP не найдена');
      const [first, second] = match[1].split(' ').map(Number);
      return [first, second];
    };
    const [halfFirst, halfSecond] = dashOf(
      render(withHp(modelFor([token()]), half)),
    );
    expect(halfFirst / halfSecond).toBeCloseTo(0.5, 5);

    const [fullFirst, fullSecond] = dashOf(
      render(withHp(modelFor([token()]), { ratio: 5, tone: 'high' })),
    );
    expect(fullFirst).toBeCloseTo(fullSecond, 5);
    expect(fullFirst / fullSecond).toBeCloseTo(1, 5);
    expect(Number.isFinite(fullFirst)).toBe(true);
  });

  it('кольцо хода — только у активного токена и не зависит от HP', () => {
    const model = withHp(
      withHp(
        modelFor([
          token({ id: 'tk_1', x: 2 }),
          token({ id: 'tk_2', kind: 'npc', label: 'Страж', x: 8 }),
        ]),
        half,
        'tk_1',
      ),
      half,
      'tk_2',
    );
    const withTurn = render(model, { turnTokenId: 'tk_1' });
    expect(withTurn.match(/data-testid="token-turn-ring"/g)).toHaveLength(1);
    expect(withTurn.indexOf('data-token-id="tk_1"')).toBeLessThan(
      withTurn.indexOf('data-testid="token-turn-ring"'),
    );
    expect(withTurn.indexOf('data-testid="token-turn-ring"')).toBeLessThan(
      withTurn.indexOf('data-token-id="tk_2"'),
    );
    // HP-кольца обоих токенов на месте: кольцо хода их не вытесняет.
    expect(withTurn.match(/data-testid="token-hp-ring"/g)).toHaveLength(2);

    expect(render(model, { turnTokenId: null })).not.toContain(
      'data-testid="token-turn-ring"',
    );
    expect(render(model, { turnTokenId: 'tk_other' })).not.toContain(
      'data-testid="token-turn-ring"',
    );
  });
});

describe('SceneSvg: подписи не обрезаются картой', () => {
  const longLabel = 'Очень длинное имя токена';

  it('подпись токена нижнего ряда переносится над токеном, обычная — остаётся снизу', () => {
    const bottom = render(
      modelFor([token({ label: 'Mira Voss', x: 4, y: 15 })]),
    );
    const bottomPos = tokenLabelPosition(bottom);
    const bottomCy = (15 + 0.5) * CELL;
    expect(bottomPos.y).toBeLessThan(bottomCy);
    expect(bottomPos.y - TOKEN_LABEL_FONT * 0.8).toBeGreaterThanOrEqual(0);
    expect(bottomPos.y + TOKEN_LABEL_FONT * 0.24).toBeLessThanOrEqual(
      16 * CELL,
    );

    // Токен в середине карты не двигается: подпись остаётся под кружком.
    const middle = render(
      modelFor([token({ label: 'Mira Voss', x: 4, y: 4 })]),
    );
    const middlePos = tokenLabelPosition(middle);
    const middleCy = (4 + 0.5) * CELL;
    expect(middlePos.y).toBeGreaterThan(middleCy);
    expect(middlePos.y).toBeCloseTo(middleCy + CELL * 0.4 + CELL * 0.3, 5);
  });

  it('крупный токен у нижнего края тоже переносит подпись наверх', () => {
    const markup = render(
      modelFor([token({ label: 'Дракон', x: 18, y: 13, size: 3 })]),
    );
    const pos = tokenLabelPosition(markup);
    const cy = (13 + 1.5) * CELL;
    expect(pos.y).toBeLessThan(cy);
    expect(pos.y - TOKEN_LABEL_FONT * 0.8).toBeGreaterThanOrEqual(0);
    expect(pos.y + TOKEN_LABEL_FONT * 0.24).toBeLessThanOrEqual(16 * CELL);
  });

  it('длинная подпись у левого и правого края прижимается внутрь карты', () => {
    const width = 24 * CELL;
    const estimated = estimateLabelWidth(longLabel, TOKEN_LABEL_FONT);
    const half = estimated / 2 + LABEL_EDGE_PAD;

    const left = tokenLabelPosition(
      render(modelFor([token({ label: longLabel, x: 0, y: 8 })])),
    );
    expect(left.x).toBeCloseTo(half, 2);
    expect(left.x - estimated / 2).toBeGreaterThanOrEqual(0);
    expect(left.x + estimated / 2).toBeLessThanOrEqual(width);

    const right = tokenLabelPosition(
      render(modelFor([token({ label: longLabel, x: 23, y: 8 })])),
    );
    expect(right.x).toBeCloseTo(width - half, 2);
    expect(right.x - estimated / 2).toBeGreaterThanOrEqual(0);
    expect(right.x + estimated / 2).toBeLessThanOrEqual(width);

    // Угловой токен: и по X, и по Y подпись остаётся в карте.
    const corner = tokenLabelPosition(
      render(modelFor([token({ label: longLabel, x: 23, y: 15 })])),
    );
    expect(corner.x + estimated / 2).toBeLessThanOrEqual(width);
    expect(corner.y + TOKEN_LABEL_FONT * 0.24).toBeLessThanOrEqual(16 * CELL);
  });

  it('подпись зоны у края сдвигается внутрь карты', () => {
    const text = 'Очень длинная подпись зоны';
    const markup = render(
      modelFor(
        [],
        [
          {
            id: 'sp_zone',
            kind: 'rect',
            role: 'floor',
            opacity: 1,
            x: 0,
            y: 2,
            w: 2,
            h: 2,
            label: text,
          },
        ],
      ),
    );
    const pos = textPosition(markup, text);
    const estimated = estimateLabelWidth(text, ZONE_LABEL_FONT);
    const half = estimated / 2 + LABEL_EDGE_PAD;
    // Центр фигуры (1 клетка = 40 px) левее половины текста — сдвиг к краю.
    expect(pos.x).toBeCloseTo(half, 2);
    expect(pos.x - estimated / 2).toBeGreaterThanOrEqual(0);
    expect(pos.x + estimated / 2).toBeLessThanOrEqual(24 * CELL);
  });

  it('текстовая метка в углу карты остаётся в кадре', () => {
    const text = 'Метка у угла';
    const markup = render(
      modelFor(
        [],
        [
          {
            id: 'sp_label',
            kind: 'label',
            x: 0,
            y: 0,
            text,
            opacity: 1,
          },
        ],
      ),
    );
    const pos = textPosition(markup, text);
    const fontSize = CELL * 0.3;
    const letterSpacing = CELL * 0.04;
    const estimated = estimateLabelWidth(text, fontSize, letterSpacing);
    expect(pos.x - estimated / 2).toBeGreaterThanOrEqual(0);
    expect(pos.y - fontSize * 0.6).toBeGreaterThanOrEqual(0);
    expect(pos.x).toBeCloseTo(estimated / 2 + LABEL_EDGE_PAD, 2);
    expect(pos.y).toBeCloseTo(fontSize * 0.6 + LABEL_EDGE_PAD, 2);
  });

  it('текст шире карты центрируется, а не уезжает за край', () => {
    // 80 символов на сетке 4×4: подпись не помещается в карту ни при каком
    // сдвиге; рендер центрирует её без обрезки атрибутов и без NaN.
    const label = 'Ш'.repeat(80);
    const markup = render(
      toRenderModelFromRecord(
        makeTestScene({
          grid: { cols: 4, rows: 4, unit: 'm', size: 1 },
          tokens: [token({ label, x: 0, y: 3 })],
        }),
      ),
    );
    const pos = tokenLabelPosition(markup);
    expect(pos.x).toBeCloseTo((4 * CELL) / 2, 5);
    expect(markup).not.toContain('NaN');
  });
});

describe('SceneSvg: экранирование и идентификаторы', () => {
  it('экранирует имя сцены, подписи зон, меток и токенов', () => {
    const markup = render(
      toRenderModelFromRecord(
        makeTestScene({
          name: 'A & "B"',
          primitives: [
            {
              id: 'sp_label',
              kind: 'label',
              x: 2,
              y: 2,
              text: '<script>alert(1)</script>',
              opacity: 1,
            },
            {
              id: 'sp_zone',
              kind: 'rect',
              role: 'floor',
              opacity: 1,
              x: 4,
              y: 4,
              w: 4,
              h: 2,
              label: 'A & B <i>',
            },
          ],
          tokens: [token({ label: '<b>Tok</b> & "q"' })],
        }),
      ),
    );
    expect(markup).toContain('aria-label="A &amp; &quot;B&quot;"');
    expect(markup).not.toContain('<script>');
    expect(markup).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(markup).not.toContain('<i>');
    expect(markup).toContain('A &amp; B &lt;i&gt;');
    expect(markup).not.toContain('<b>Tok</b>');
    expect(markup).toContain('&lt;b&gt;Tok&lt;/b&gt; &amp; &quot;q&quot;');
  });

  it('два экземпляра одной сцены получают разные id паттерна сетки', () => {
    const model = modelFor([token()]);
    const markup = renderToStaticMarkup(
      createElement(
        'div',
        null,
        createElement(SceneSvg, { scene: model }),
        createElement(SceneSvg, { scene: model }),
      ),
    );
    const ids = [...markup.matchAll(/id="(scene-grid-[^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(id).toContain('sc_AAAAAAAAAA');
    const refs = [...markup.matchAll(/fill="url\(#([^)]+)\)"/g)].map(
      (match) => match[1],
    );
    expect(refs.sort()).toEqual([...ids].sort());
  });

  it('пустая сцена даёт валидный SVG без NaN', () => {
    const markup = render(toRenderModelFromRecord(makeTestScene()));
    expect(markup).toContain('data-testid="display-scene"');
    expect(markup).toContain('viewBox="0 0 960 640"');
    expect(markup).not.toContain('NaN');
    expect(markup).not.toContain('data-token-id');
  });
});
