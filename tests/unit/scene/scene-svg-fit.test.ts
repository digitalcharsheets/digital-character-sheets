// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { SceneSvg } from '@/components/scene/scene-svg';
import {
  dioramaContentBounds,
  dioramaViewBox,
  fitViewBox,
  skewContentBounds,
  toRenderModelFromRecord,
  unionFitBounds,
  type FitBounds,
  type ScenePrimitive,
  type SceneRenderModel,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SVG FIT VIEWBOX ─────────────────────────────────────────────
 * Рендереры в режиме `fit:'content'`: viewBox по занятому месту, подписи
 * считаются от нового кадра (flat/skew/диорама), а дефолт без `fit`
 * (`grid`) остаётся байт-в-байт прежним. Гибрид диорамы: токен вне статики
 * расширяет кадр, возврат не сжимает, смена сцены/статики сбрасывает.
 */

const CELL = 40;
const TV_ASPECT = 4 / 3;

function token(x: number, y: number, label = 'Mira Voss'): SceneToken {
  return {
    id: 'tk_1',
    kind: 'pc',
    label,
    x,
    y,
    size: 1,
    visible: true,
    showHp: true,
  };
}

function board({
  id = 'sc_AAAAAAAAAA',
  cols = 24,
  rows = 24,
  floorX = 9,
  floorY = 9,
  floorW = 6,
  floorH = 6,
  tokens = [token(11, 11)],
}: {
  id?: string;
  cols?: number;
  rows?: number;
  floorX?: number;
  floorY?: number;
  floorW?: number;
  floorH?: number;
  tokens?: SceneToken[];
} = {}): SceneRenderModel {
  const primitives: ScenePrimitive[] = [
    {
      id: 'sp_floor',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: floorX,
      y: floorY,
      w: floorW,
      h: floorH,
    },
  ];
  return toRenderModelFromRecord(
    makeTestScene({
      id,
      grid: { cols, rows, unit: 'ft', size: 5 },
      primitives,
      tokens,
    }),
  );
}

function parseViewBox(viewBox: string): FitBounds {
  const [x, y, w, h] = viewBox.split(' ').map(Number);
  return { minX: x, minY: y, maxX: x + w, maxY: y + h };
}

function viewBoxOf(markup: string): string {
  return /<svg viewBox="([^"]+)"/.exec(markup)?.[1] ?? '';
}

function tokenLabelOf(markup: string): { x: number; y: number } {
  const match = /<text data-testid="token-label" x="([^"]+)" y="([^"]+)"/.exec(
    markup,
  );
  if (!match) throw new Error('подпись токена не найдена');
  return { x: Number(match[1]), y: Number(match[2]) };
}

function dioramaLabelOf(markup: string): { x: number; y: number } {
  const match =
    /<text data-testid="diorama-token-label"[^>]*x="([^"]+)" y="([^"]+)"/.exec(
      markup,
    );
  if (!match) throw new Error('подпись стендика не найдена');
  return { x: Number(match[1]), y: Number(match[2]) };
}

afterEach(() => cleanup());

describe('SceneSvg: дефолт и fit-кадр', () => {
  it('без fit и с fit="grid" разметка байт-в-байт прежняя', () => {
    const scene = board();
    const plain = renderToStaticMarkup(createElement(SceneSvg, { scene }));
    const grid = renderToStaticMarkup(
      createElement(SceneSvg, { scene, fit: 'grid' }),
    );
    expect(grid).toBe(plain);
    expect(viewBoxOf(plain)).toBe('0 0 960 960');
    expect(plain).not.toContain('data-fit=');
  });

  it('fit="content": viewBox по контенту, data-fit и 4:3', () => {
    const scene = board();
    const markup = renderToStaticMarkup(
      createElement(SceneSvg, { scene, fit: 'content', fitAspect: TV_ASPECT }),
    );
    expect(viewBoxOf(markup)).toBe('258.67 314 442.67 332');
    expect(markup).toContain('data-fit="content"');
  });

  it('пустой контент в fit="content" → fallback на полную сетку', () => {
    const empty = toRenderModelFromRecord(
      makeTestScene({
        grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
        primitives: [],
        tokens: [],
      }),
    );
    const markup = renderToStaticMarkup(
      createElement(SceneSvg, {
        scene: empty,
        fit: 'content',
        fitAspect: TV_ASPECT,
      }),
    );
    expect(viewBoxOf(markup)).toBe('0 0 960 640');
  });

  it('подпись токена у нижнего края считается от нового кадра и не режется', () => {
    // Пол 6×6 (360..600) + токен в нижнем ряду сетки (y=23): при старом
    // кадре 0..960 подпись ушла бы НАД токеном (968+descender > 960), при
    // новом — остаётся под ним и внутри кадра.
    const scene = board({ tokens: [token(11, 23)] });
    const markup = renderToStaticMarkup(
      createElement(SceneSvg, { scene, fit: 'content', fitAspect: TV_ASPECT }),
    );
    const label = tokenLabelOf(markup);
    const frame = parseViewBox(viewBoxOf(markup));
    const tokenCenterY = (23 + 0.5) * CELL;
    expect(label.y).toBeGreaterThan(tokenCenterY);
    expect(label.y).toBeCloseTo(968, 0);
    expect(label.y - 12).toBeGreaterThan(frame.minY);
    expect(label.y + 6).toBeLessThan(frame.maxY);
    expect(label.x).toBeGreaterThan(frame.minX + 20);
    expect(label.x).toBeLessThan(frame.maxX - 20);
  });
});

describe('SceneSvg: skew + fit-кадр', () => {
  it('viewBox — проекция контента с 4:3; подписи от плоского кадра', () => {
    const scene = board({ tokens: [token(11, 23)] });
    const skew = skewContentBounds(scene);
    const expected = fitViewBox({
      bounds: unionFitBounds(skew.static, skew.dynamic),
      fitAspect: TV_ASPECT,
    });
    const markup = renderToStaticMarkup(
      createElement(SceneSvg, {
        scene,
        view: 'skew',
        fit: 'content',
        fitAspect: TV_ASPECT,
      }),
    );
    expect(markup).toContain('data-view="skew"');
    expect(markup).toContain('data-fit="content"');
    expect(viewBoxOf(markup)).toBe(expected);
    expect(viewBoxOf(markup)).not.toContain('0 0 960 960');
    // Подпись считается от плоского кадра контента: остаётся под токеном.
    const label = tokenLabelOf(markup);
    expect(label.y).toBeCloseTo(968, 0);
    expect(label.y).toBeGreaterThan((23 + 0.5) * CELL);
    // И после скоса лежит внутри спроецированного кадра.
    const frame = parseViewBox(viewBoxOf(markup));
    const cos = Math.cos(Math.PI / 6);
    const projected = {
      x: (label.x - label.y) * cos,
      y: (label.x + label.y) * 0.5,
    };
    expect(projected.x).toBeGreaterThan(frame.minX);
    expect(projected.x).toBeLessThan(frame.maxX);
    expect(projected.y).toBeGreaterThan(frame.minY);
    expect(projected.y).toBeLessThan(frame.maxY);
  });

  it('дефолтный skew без fit остаётся прежним', () => {
    const markup = renderToStaticMarkup(
      createElement(SceneSvg, { scene: board(), view: 'skew' }),
    );
    expect(markup).not.toContain('data-fit=');
    expect(viewBoxOf(markup)).toBe('-859.38 -28 1718.77 1016');
  });
});

describe('DioramaSvg: дефолт и fit-кадр', () => {
  it('без fit и с fit="grid" — прежний кадр полной сетки', () => {
    const scene = board();
    const plain = renderToStaticMarkup(createElement(DioramaSvg, { scene }));
    const grid = renderToStaticMarkup(
      createElement(DioramaSvg, { scene, fit: 'grid' }),
    );
    expect(grid).toBe(plain);
    expect(viewBoxOf(plain)).toBe('-845.38 -14 1690.77 988');
    expect(plain).not.toContain('data-fit=');
  });

  it('fit="content": кадр по стенам/полу/токену с 4:3 и data-fit', () => {
    const scene = board();
    const markup = renderToStaticMarkup(
      createElement(DioramaSvg, {
        scene,
        fit: 'content',
        fitAspect: TV_ASPECT,
      }),
    );
    expect(viewBoxOf(markup)).toBe('-253.85 289.62 507.69 380.77');
    expect(markup).toContain('data-fit="content"');
  });

  it('подпись стендика входит в кадр и не обрезается', () => {
    // Токен в нижнем ряду: подпись под базой — самая нижняя точка контента.
    const scene = board({ tokens: [token(11, 15)] });
    const markup = renderToStaticMarkup(
      createElement(DioramaSvg, {
        scene,
        fit: 'content',
        fitAspect: TV_ASPECT,
      }),
    );
    const label = dioramaLabelOf(markup);
    const frame = parseViewBox(viewBoxOf(markup));
    expect(label.x).toBeGreaterThan(frame.minX);
    expect(label.x).toBeLessThan(frame.maxX);
    expect(label.y).toBeGreaterThan(frame.minY);
    expect(label.y).toBeLessThan(frame.maxY);
    // Кадр покрывает контент с маржой ≥46 px (подпись шире стендика).
    const content = unionFitBounds(
      dioramaContentBounds(scene).static,
      dioramaContentBounds(scene).dynamic,
    )!;
    expect(frame.minX).toBeLessThanOrEqual(content.minX - 45.98);
    expect(frame.maxX).toBeGreaterThanOrEqual(content.maxX + 45.98);
    expect(frame.maxY).toBeGreaterThanOrEqual(content.maxY + 45.98);
  });

  it('пустой контент в fit="content" → fallback на полную сетку', () => {
    const empty = toRenderModelFromRecord(
      makeTestScene({
        grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
        primitives: [],
        tokens: [],
      }),
    );
    expect(
      viewBoxOf(
        renderToStaticMarkup(
          createElement(DioramaSvg, {
            scene: empty,
            fit: 'content',
            fitAspect: TV_ASPECT,
          }),
        ),
      ),
    ).toBe(
      viewBoxOf(
        renderToStaticMarkup(createElement(DioramaSvg, { scene: empty })),
      ),
    );
  });
});

describe('DioramaSvg: гибридный кадр', () => {
  it('токен внутри не меняет, снаружи расширяет, возврат не сжимает; id/статика сбрасывают', () => {
    const outside = token(22, 13);
    const view = render(
      createElement(DioramaSvg, {
        scene: board(),
        fit: 'content',
        fitAspect: TV_ASPECT,
      }),
    );
    const base = screen.getByTestId('diorama-svg').getAttribute('viewBox')!;
    expect(base).toBe('-253.85 289.62 507.69 380.77');

    view.rerender(
      createElement(DioramaSvg, {
        scene: board({ tokens: [token(10, 10)] }),
        fit: 'content',
        fitAspect: TV_ASPECT,
      }),
    );
    expect(screen.getByTestId('diorama-svg').getAttribute('viewBox')).toBe(
      base,
    );

    view.rerender(
      createElement(DioramaSvg, {
        scene: board({ tokens: [outside] }),
        fit: 'content',
        fitAspect: TV_ASPECT,
      }),
    );
    const expanded = screen.getByTestId('diorama-svg').getAttribute('viewBox')!;
    expect(expanded).not.toBe(base);

    view.rerender(
      createElement(DioramaSvg, {
        scene: board({ tokens: [token(11, 11)] }),
        fit: 'content',
        fitAspect: TV_ASPECT,
      }),
    );
    expect(screen.getByTestId('diorama-svg').getAttribute('viewBox')).toBe(
      expanded,
    );

    // Смена id сцены — сброс к базовому кадру.
    view.rerender(
      createElement(DioramaSvg, {
        scene: board({ id: 'sc_BBBBBBBBBB' }),
        fit: 'content',
        fitAspect: TV_ASPECT,
      }),
    );
    expect(screen.getByTestId('diorama-svg').getAttribute('viewBox')).toBe(
      base,
    );

    // Смена статики (пол сдвинут на клетку вверх/влево) — сброс к новому кадру.
    view.rerender(
      createElement(DioramaSvg, {
        scene: board({ floorX: 8, floorY: 8 }),
        fit: 'content',
        fitAspect: TV_ASPECT,
      }),
    );
    const moved = screen.getByTestId('diorama-svg').getAttribute('viewBox');
    expect(moved).toBe(
      dioramaViewBox(board({ floorX: 8, floorY: 8 }), {
        fit: 'content',
        fitAspect: TV_ASPECT,
      }),
    );
    expect(moved).not.toBe(base);
  });

  it('фактическая проекция контента: кадр шире 507,69 при токене снаружи', () => {
    const scene = board({ tokens: [token(22, 13)] });
    const bounds = unionFitBounds(
      dioramaContentBounds(scene).static,
      dioramaContentBounds(scene).dynamic,
    )!;
    const frame = parseViewBox(
      dioramaViewBox(scene, { fit: 'content', fitAspect: TV_ASPECT }),
    );
    const base = parseViewBox(
      dioramaViewBox(board(), { fit: 'content', fitAspect: TV_ASPECT }),
    );
    expect(frame.maxX).toBeGreaterThan(base.maxX);
    expect(frame.maxY).toBeGreaterThan(base.maxY);
    expect(frame.maxX).toBeGreaterThanOrEqual(bounds.maxX + 45.98);
  });
});
