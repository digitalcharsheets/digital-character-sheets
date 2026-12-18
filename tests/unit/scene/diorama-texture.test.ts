import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import {
  DioramaSvg,
  type DioramaSvgProps,
} from '@/components/scene/diorama-svg';
import {
  type SceneBackground,
  type SceneMatrix,
  type ScenePathPrimitive,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRenderModel,
  type SceneTexture,
} from '@/lib/scene';

import {
  dioramaModel,
  dioramaToken,
} from '@tests/support/diorama-render-scenes';

/**
 * ─── LANDMARK: DIORAMA TEXTURE RENDER ─────────────────────────────────────
 * Фактуры диорамы: `<defs>` с паттернами только при `texture !== 'off'`,
 * заливка базы/пола/граней стен через `url(#…-tex-…)`, изометрический
 * `patternTransform` граней, `off` без паттернов и `url(#…)`. D68/D69
 * (cutaway, призраки, аура-маска) и подписи с токенами от фактуры не зависят.
 */

const SURFACES =
  'base floor water hazard decor wall-top wall-side-x wall-side-y'.split(' ');
const TRANSFORMS: Record<string, string> = {
  'wall-top': 'matrix(0.866 0.5 -0.866 0.5 0 0)',
  'wall-side-x': 'matrix(1 0.577 0 1 0 0)',
  'wall-side-y': 'matrix(1 -0.577 0 1 0 0)',
};

type Role = ScenePrimitiveRole;
type Ring = { closed: boolean; coords: number[] };
const ring = (closed: boolean, coords: number[]): Ring => ({ closed, coords });
const pts = (c: number[]) =>
  Array.from({ length: c.length / 2 }, (_, i) => ({
    x: c[2 * i],
    y: c[2 * i + 1],
  }));
const seg = (p: { x: number; y: number }) => ({ type: 'L' as const, ...p });
const toContour = ({ closed, coords }: Ring) => ({
  closed,
  start: { x: coords[0], y: coords[1] },
  segments: pts(coords.slice(2)).map(seg),
});

function arc(id: string, role: Role, geo: number[], closed: boolean) {
  const [cx, cy, rx, ry, start, end] = geo;
  return {
    id,
    kind: 'arc' as const,
    role,
    opacity: 1,
    cx,
    cy,
    rx,
    ry,
    start,
    end,
    closed,
  };
}

function path(id: string, role: Role, rings: Ring[]): ScenePathPrimitive {
  const contours = rings.map(toContour);
  return { id, kind: 'path', role, opacity: 1, fillRule: 'evenodd', contours };
}

function line(id: string, role: Role, coords: number[]): ScenePrimitive {
  return { id, kind: 'polyline', role, opacity: 1, points: pts(coords) };
}

const RECT = { kind: 'rect' as const, opacity: 1 };
const M: SceneMatrix = [0.866, 0.5, -0.5, 0.866, 1, 1];

/** Сцена со всеми ролями пола, кривыми, матрицей и экструзией стены. */
const TEXTURE_PRIMITIVES: ScenePrimitive[] = [
  { ...RECT, id: 'f', role: 'floor', x: 1, y: 1, w: 4, h: 3 },
  { ...RECT, id: 'w', role: 'water', x: 6, y: 1, w: 4, h: 3 },
  { ...RECT, id: 'd', role: 'decor', x: 17, y: 2, w: 2, h: 1 },
  { ...RECT, id: 'hz', role: 'hazard', opacity: 0.9, x: 11, y: 1, w: 3, h: 2 },
  { ...RECT, id: 'm', role: 'floor', x: 1, y: 5, w: 3, h: 2, matrix: M },
  arc('fa', 'floor', [10, 10, 2, 1.5, 0, 180], true),
  arc('oa', 'water', [15, 10, 1.5, 1, 0, 120], false),
  path('ph', 'floor', [
    ring(true, [1, 12, 5, 12, 5, 15, 1, 15]),
    ring(true, [2, 13, 4, 13, 4, 14, 2, 14]),
  ]),
  path('pm', 'water', [
    ring(true, [7, 12, 10, 12, 10, 14, 7, 14]),
    ring(false, [11, 12, 13, 13]),
  ]),
  line('dr', 'door', [15, 12, 18, 12]),
  line('hl', 'hazard', [18, 13, 21, 13, 21, 15]),
  line('fl', 'floor', [15, 14, 18, 15]),
  { ...RECT, id: 'wl', role: 'wall', x: 19, y: 4, w: 3, h: 2 },
  { id: 'l', kind: 'label', x: 12, y: 6, text: 'Hall', opacity: 1, size: 1 },
];

/** Стена, перекрывающая токенов в сценарии D68/D69. */
const OCCLUSION_WALL: ScenePrimitive[] = [
  { ...RECT, id: 'w', role: 'wall', x: 4, y: 5, w: 4, h: 1 },
];

const TOKENS = [
  dioramaToken({ id: 'ta', label: 'Aria', x: 4, y: 4 }),
  dioramaToken({ id: 'tc', label: 'Hidden', x: 8, y: 8, visible: false }),
];

const scene = (
  texture: SceneTexture,
  background: SceneBackground = 'stone-dark',
) => dioramaModel(TOKENS, TEXTURE_PRIMITIVES, { texture, background });

const empty = (texture: SceneTexture, background: SceneBackground) =>
  dioramaModel([], [], { texture, background });

const render = (
  model: SceneRenderModel,
  props: Omit<DioramaSvgProps, 'scene'> = {},
) =>
  renderToStaticMarkup(createElement(DioramaSvg, { scene: model, ...props }));

/** Префикс паттернов экземпляра — из id первого `<pattern>`. */
function prefixOf(markup: string): string {
  const match = /<pattern id="([^"]+)-tex-base"/u.exec(markup);
  if (!match) throw new Error('нет паттерна базы');
  return match[1];
}

function primitiveGroup(markup: string, id: string): string {
  const start = markup.indexOf(`data-primitive-id="${id}"`);
  return markup.slice(start, markup.indexOf('</g>', start));
}

function patternBlock(markup: string, prefix: string, surface: string): string {
  const start = markup.indexOf(`<pattern id="${prefix}-tex-${surface}"`);
  return markup.slice(start, markup.indexOf('</pattern>', start));
}

function layer(markup: string, name: string): string {
  const start = markup.indexOf(`data-layer="${name}"`);
  const next = markup.indexOf('<g data-layer="', start + 1);
  return markup.slice(start, next < 0 ? undefined : next);
}

describe('DioramaSvg: off — разметка без фактур', () => {
  it('data-texture="off", нет паттернов и url(#…-tex-…), цвета прежние', () => {
    const markup = render(scene('off'));
    expect(markup).toContain('data-texture="off"');
    expect(markup).not.toContain('-tex-');
    expect(markup).not.toContain('url(#');
    expect(markup).not.toContain('<pattern');

    expect(markup).toMatch(/data-testid="diorama-base"[^>]*fill="#202531"/u);
    expect(primitiveGroup(markup, 'f')).toContain('fill="#3a4250"');
    expect(primitiveGroup(markup, 'w')).toContain('fill="#2f5a65"');
    expect(primitiveGroup(markup, 'hz')).toContain('fill="#6b4a2a"');
    expect(primitiveGroup(markup, 'd')).toContain('fill="#454b5a"');
    expect(markup).toMatch(/data-wall-face="top"[^>]*fill="#4d566c"/u);
    expect(markup).toMatch(/data-wall-face="side-x"[^>]*fill="#2b303c"/u);
    expect(markup).toMatch(/data-wall-face="side-y"[^>]*fill="#363c4c"/u);
  });
});

describe('DioramaSvg: soft/strong — паттерны базы, пола и граней стен', () => {
  for (const texture of ['soft', 'strong'] as const) {
    it(`${texture}: defs, patternTransform граней и заливка ролей/стен`, () => {
      const markup = render(scene(texture));
      const prefix = prefixOf(markup);
      expect(markup).toContain(`data-texture="${texture}"`);
      expect(markup).not.toMatch(/<(?:filter|image)\b/u);
      for (const surface of SURFACES) {
        expect(markup).toContain(`id="${prefix}-tex-${surface}"`);
      }
      expect(markup).not.toContain(`id="${prefix}-tex-wall"`);
      for (const [surface, transform] of Object.entries(TRANSFORMS)) {
        expect(patternBlock(markup, prefix, surface)).toContain(
          `patternTransform="${transform}"`,
        );
      }

      // База и роли пола заливаются паттернами; stroke/dash/opacity сохранены.
      expect(markup).toContain(`fill="url(#${prefix}-tex-base)"`);
      expect(primitiveGroup(markup, 'f')).toContain(
        `fill="url(#${prefix}-tex-floor)"`,
      );
      expect(primitiveGroup(markup, 'w')).toContain(
        `fill="url(#${prefix}-tex-water)"`,
      );
      const hazard = primitiveGroup(markup, 'hz');
      expect(hazard).toContain(`fill="url(#${prefix}-tex-hazard)"`);
      expect(hazard).toContain('stroke="#b0834b"');
      expect(hazard).toContain('stroke-dasharray="7.2 5.6"');
      expect(hazard).toContain('opacity="0.9"');
      expect(primitiveGroup(markup, 'd')).toContain(
        `fill="url(#${prefix}-tex-decor)"`,
      );

      // Матрица: паттерн в мировых координатах, полигон остаётся полом.
      expect(primitiveGroup(markup, 'm')).toContain(
        `fill="url(#${prefix}-tex-floor)"`,
      );
      // Замкнутая дуга — паттерн, открытая — линия без заливки.
      expect(primitiveGroup(markup, 'fa')).toContain(
        `fill="url(#${prefix}-tex-floor)"`,
      );
      const openArc = primitiveGroup(markup, 'oa');
      expect(openArc).toContain('fill="none"');
      expect(openArc).not.toContain('url(#');
      // `path` с дыркой: evenodd и паттерн; открытые линии пути — без заливки.
      const holePath = primitiveGroup(markup, 'ph');
      expect(holePath).toContain('fill-rule="evenodd"');
      expect(holePath).toContain(`fill="url(#${prefix}-tex-floor)"`);
      expect((holePath.match(/M /gu) ?? []).length).toBe(2);
      const mixedPath = primitiveGroup(markup, 'pm');
      expect(mixedPath).toContain(`fill="url(#${prefix}-tex-water)"`);
      expect(mixedPath).toContain('fill="none"');
      expect((mixedPath.match(/<path /gu) ?? []).length).toBe(2);

      // Дверь, hazard-полилиния и открытая линия пола не текстурируются.
      for (const id of ['dr', 'hl', 'fl']) {
        const group = primitiveGroup(markup, id);
        expect(group).toContain('fill="none"');
        expect(group).not.toContain('url(#');
      }

      // Каждая грань стены — паттерн грани (top/side-x/side-y).
      for (const face of ['top', 'side-x', 'side-y']) {
        expect(markup).toMatch(
          new RegExp(
            `data-wall-face="${face}"[^>]*fill="url\\(#${prefix}-tex-wall-${face}\\)"`,
            'u',
          ),
        );
      }

      // Подписи не получают фактуру.
      const labels = layer(markup, 'labels');
      expect(labels).toContain('>Hall</text>');
      expect(labels).not.toContain('-tex-');
    });
  }

  it('soft сдержаннее strong: рисунок пола различается, strong богаче', () => {
    const soft = render(scene('soft'));
    const strong = render(scene('strong'));
    const softFloor = patternBlock(soft, prefixOf(soft), 'floor');
    const strongFloor = patternBlock(strong, prefixOf(strong), 'floor');
    expect(softFloor).not.toBe(strongFloor);
    expect(strongFloor.length).toBeGreaterThan(softFloor.length);
  });
});

describe('DioramaSvg: фон и база', () => {
  it('stone-dark и paper дают паттерн базы, none — прозрачную базу без него', () => {
    for (const texture of ['soft', 'strong'] as const) {
      const stone = render(empty(texture, 'stone-dark'));
      const stonePrefix = prefixOf(stone);
      expect(stone).toContain(`fill="url(#${stonePrefix}-tex-base)"`);
      expect(patternBlock(stone, stonePrefix, 'base')).toContain(
        'fill="#202531"',
      );
      expect(stone).toContain('stroke="#ffffff"');

      const paper = render(empty(texture, 'paper'));
      const paperPrefix = prefixOf(paper);
      expect(paper).toContain(`fill="url(#${paperPrefix}-tex-base)"`);
      expect(patternBlock(paper, paperPrefix, 'base')).toContain(
        'fill="#efe9db"',
      );
      expect(paper).toContain('stroke="#6b5f45"');

      const none = render(empty(texture, 'none'));
      expect(none).not.toContain('-tex-base"');
      expect(none).not.toContain('-tex-base)');
      expect(none).toMatch(
        /data-testid="diorama-base"[^>]*fill="transparent"/u,
      );
      // Остальные поверхности при `none` по-прежнему текстурируются.
      expect(none).toContain('-tex-floor"');
    }
  });
});

describe('DioramaSvg: уникальность id и детерминизм', () => {
  it('два инстанса в одном дереве получают разные id паттернов', () => {
    const model = scene('strong');
    const markup = renderToStaticMarkup(
      createElement(
        'div',
        null,
        createElement(DioramaSvg, { scene: model }),
        createElement(DioramaSvg, { scene: model }),
      ),
    );
    const prefixes = [
      ...markup.matchAll(/<pattern id="([^"]+)-tex-base"/gu),
    ].map((match) => match[1]);
    expect(prefixes).toHaveLength(2);
    expect(prefixes[0]).not.toBe(prefixes[1]);
    expect(markup).toContain(`fill="url(#${prefixes[0]}-tex-base)"`);
    expect(markup).toContain(`fill="url(#${prefixes[1]}-tex-base)"`);
    const allIds = [...markup.matchAll(/ id="([^"]+)"/gu)].map((m) => m[1]);
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it('повторный рендер даёт байт-в-байт ту же разметку', () => {
    const first = render(scene('strong'));
    expect(render(scene('strong'))).toBe(first);
    const soft = render(scene('soft'));
    expect(render(scene('soft'))).toBe(soft);
  });
});

describe('DioramaSvg: D68/D69 и подписи не зависят от фактуры', () => {
  const tokens = [
    dioramaToken({ id: 'ta', label: 'Drowned guard', x: 5, y: 4 }),
    dioramaToken({ id: 'tb', label: 'Drowned sentinel', x: 5, y: 4.5 }),
  ];
  const props: Omit<DioramaSvgProps, 'scene'> = {
    focusTokenIds: ['ta'],
    turnTokenId: 'ta',
  };
  const occlusionScene = (texture: SceneTexture) =>
    dioramaModel(tokens, OCCLUSION_WALL, { texture });

  it('cutaway, ghost, focused, аура-маска и подписи совпадают в off и strong', () => {
    const off = render(occlusionScene('off'), props);
    const strong = render(occlusionScene('strong'), props);
    const prefix = prefixOf(strong);

    // D68/D69-атрибуты стен (cutaway/aura/mask/opacity) не изменились.
    const wallTags = (markup: string) =>
      markup.match(/<g data-testid="diorama-wall"[^>]*>/gu);
    expect(wallTags(off)).toEqual(wallTags(strong));
    expect(strong).toMatch(
      /data-cutaway="true" data-cutaway-kind="auto" data-aura="true" data-aura-for="ta" mask="url\(#diorama-aura-sc_AAAAAAAAAA\)"[^>]*opacity="0\.3"/u,
    );
    expect(strong).toContain('data-dimmed="true"');
    expect(strong).toContain('opacity="0.55"');

    // Аура-маска и градиенты те же; фактура добавляет только свои pattern.
    for (const markup of [off, strong]) {
      expect(markup).toContain('id="diorama-aura-sc_AAAAAAAAAA"');
      expect(markup).toContain('id="diorama-aura-sc_AAAAAAAAAA-ta"');
      expect(markup).toContain('fill="url(#diorama-aura-sc_AAAAAAAAAA-ta)"');
    }
    expect(off).not.toContain('<pattern');
    expect(strong).toContain(`fill="url(#${prefix}-tex-wall-top)"`);

    // Призраки, focused-токен с HP/ход-кольцом и подписи с выносками —
    // байт-в-байт те же, что без фактуры.
    expect(layer(strong, 'ghosts')).toBe(layer(off, 'ghosts'));
    expect(layer(strong, 'ghosts')).toContain('data-ghost-token-id="tb"');
    expect(layer(strong, 'focused')).toBe(layer(off, 'focused'));
    expect(layer(strong, 'labels')).toBe(layer(off, 'labels'));
    expect(strong).toContain('data-testid="diorama-label-leader"');

    // Токены не текстурируются: их база/карточка/HP остаются цветами, а не
    // url(#…) даже в strong.
    const tokenFills = [off, strong]
      .flatMap((markup) => [
        ...markup.matchAll(
          /data-testid="diorama-(?:token|ghost)-(?:base|card)"[^>]*fill="([^"]+)"/gu,
        ),
      ])
      .map((match) => match[1]);
    expect(tokenFills.length).toBeGreaterThan(0);
    for (const fill of tokenFills) expect(fill).not.toContain('url(#');
    for (const markup of [off, strong]) {
      expect(layer(markup, 'ghosts')).not.toContain('-tex-');
      expect(layer(markup, 'focused')).not.toContain('-tex-');
    }
  });
});
