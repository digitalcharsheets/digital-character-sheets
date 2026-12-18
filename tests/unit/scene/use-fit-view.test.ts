// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { SceneSvg } from '@/components/scene/scene-svg';
import { useSceneFitFrame } from '@/components/scene/use-fit-view';
import {
  toRenderModelFromRecord,
  type FitBounds,
  type SceneFitMode,
  type SceneRenderModel,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SCENE FIT FRAME (HYBRID) ───────────────────────────────────
 * Гибрид: статика задаёт базовый кадр, токены расширяют его, если выходят,
 * и не сжимают до смены сцены/статики. Ключ сброса — id сцены + подпись
 * статических bounds, а не `rev`. Проверяем и сам хук, и связку со
 * `SceneSvg` (viewBox в разметке).
 */

function bounds(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): FitBounds {
  return { minX, minY, maxX, maxY };
}

function FrameHarness({
  frameKey,
  staticBounds,
  dynamicBounds,
  fit = 'content',
}: {
  frameKey: string;
  staticBounds: FitBounds | null;
  dynamicBounds: FitBounds | null;
  fit?: SceneFitMode;
}) {
  const frame = useSceneFitFrame(frameKey, staticBounds, dynamicBounds, {
    fit,
  });
  return createElement('div', {
    'data-testid': 'frame',
    'data-frame': frame
      ? `${frame.minX},${frame.minY},${frame.maxX},${frame.maxY}`
      : 'none',
  });
}

function shownFrame(): string {
  return screen.getByTestId('frame').getAttribute('data-frame') ?? '';
}

const STATIC = bounds(0, 0, 100, 100);
const INSIDE = bounds(10, 10, 20, 20);
const OUTSIDE = bounds(200, 200, 220, 220);

afterEach(() => cleanup());

describe('useSceneFitFrame: гибрид', () => {
  it('токен внутри не меняет кадр, снаружи — расширяет, возврат — не сжимает', () => {
    const base = {
      frameKey: 'sc_1|static:0,0,100,100',
      staticBounds: STATIC,
    };
    const view = render(
      createElement(FrameHarness, { ...base, dynamicBounds: INSIDE }),
    );
    expect(shownFrame()).toBe('0,0,100,100');

    view.rerender(
      createElement(FrameHarness, { ...base, dynamicBounds: OUTSIDE }),
    );
    expect(shownFrame()).toBe('0,0,220,220');

    // Токен вернулся внутрь — кадр остаётся расширенным.
    view.rerender(
      createElement(FrameHarness, { ...base, dynamicBounds: INSIDE }),
    );
    expect(shownFrame()).toBe('0,0,220,220');

    // Выход с другой стороны расширяет дальше, не теряя прошлое.
    view.rerender(
      createElement(FrameHarness, {
        ...base,
        dynamicBounds: bounds(-40, 0, 0, 100),
      }),
    );
    expect(shownFrame()).toBe('-40,0,220,220');
  });

  it('смена key (id сцены/статики) сбрасывает кадр', () => {
    const view = render(
      createElement(FrameHarness, {
        frameKey: 'sc_1|static:0,0,100,100',
        staticBounds: STATIC,
        dynamicBounds: OUTSIDE,
      }),
    );
    expect(shownFrame()).toBe('0,0,220,220');

    view.rerender(
      createElement(FrameHarness, {
        frameKey: 'sc_2|static:300,300,400,400',
        staticBounds: bounds(300, 300, 400, 400),
        dynamicBounds: bounds(310, 310, 320, 320),
      }),
    );
    expect(shownFrame()).toBe('300,300,400,400');
  });

  it('статики нет — база по токенам; пустой контент — none', () => {
    const view = render(
      createElement(FrameHarness, {
        frameKey: 'sc_1|static:none',
        staticBounds: null,
        dynamicBounds: INSIDE,
      }),
    );
    expect(shownFrame()).toBe('10,10,20,20');

    view.rerender(
      createElement(FrameHarness, {
        frameKey: 'sc_1|static:none',
        staticBounds: null,
        dynamicBounds: null,
      }),
    );
    expect(shownFrame()).toBe('none');
  });

  it('fit=grid возвращает none и не держит content-кадр', () => {
    render(
      createElement(FrameHarness, {
        frameKey: 'sc_1|static:0,0,100,100',
        staticBounds: STATIC,
        dynamicBounds: OUTSIDE,
        fit: 'grid',
      }),
    );
    expect(shownFrame()).toBe('none');
  });
});

function tokenAt(x: number, y: number): SceneToken {
  return {
    id: 'tk_1',
    kind: 'pc',
    label: 'Mira Voss',
    x,
    y,
    size: 1,
    visible: true,
    showHp: true,
  };
}

function model({
  id = 'sc_AAAAAAAAAA',
  floorX = 9,
  tokenX = 11,
  tokenY = 11,
}: {
  id?: string;
  floorX?: number;
  tokenX?: number;
  tokenY?: number;
} = {}): SceneRenderModel {
  return toRenderModelFromRecord(
    makeTestScene({
      id,
      grid: { cols: 24, rows: 24, unit: 'ft', size: 5 },
      primitives: [
        {
          id: 'sp_floor',
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: floorX,
          y: floorX,
          w: 6,
          h: 6,
        },
      ],
      tokens: [tokenAt(tokenX, tokenY)],
    }),
  );
}

function showScene(scene: SceneRenderModel) {
  return render(
    createElement(SceneSvg, {
      scene,
      fit: 'content',
      fitAspect: 4 / 3,
    }),
  );
}

function sceneViewBox(): string {
  return screen.getByTestId('display-scene').getAttribute('viewBox') ?? '';
}

describe('SceneSvg: гибридный viewBox', () => {
  it('токен внутри → кадр по статике; выход → расширение; возврат → без сжатия; сброс при смене id/статики', () => {
    const initial = model();
    const view = showScene(initial);
    // Пол 6×6 (360..600) + токен внутри: кадр 332×332, вписан в 4:3 → 442,67×332.
    expect(sceneViewBox()).toBe('258.67 314 442.67 332');

    view.rerender(
      createElement(SceneSvg, {
        scene: model({ tokenX: 10, tokenY: 10 }),
        fit: 'content',
        fitAspect: 4 / 3,
      }),
    );
    expect(sceneViewBox()).toBe('258.67 314 442.67 332');

    // Токен выходит далеко за статику — кадр расширяется.
    view.rerender(
      createElement(SceneSvg, {
        scene: model({ tokenX: 20, tokenY: 20 }),
        fit: 'content',
        fitAspect: 4 / 3,
      }),
    );
    const expanded = sceneViewBox();
    expect(expanded).not.toBe('258.67 314 442.67 332');
    const [ex, ey, ew, eh] = expanded.split(' ').map(Number);
    // Токен (квадрат 800..840 + кольцо/подпись) внутри расширенного кадра.
    expect(ex).toBeLessThan(800 - 40);
    expect(ey).toBeLessThan(800 - 40);
    expect(ex + ew).toBeGreaterThan(840 + 40);
    expect(ey + eh).toBeGreaterThan(850 + 40);

    // Возврат внутрь не сжимает кадр.
    view.rerender(
      createElement(SceneSvg, {
        scene: model({ tokenX: 11, tokenY: 11 }),
        fit: 'content',
        fitAspect: 4 / 3,
      }),
    );
    expect(sceneViewBox()).toBe(expanded);

    // Смена id сцены (та же геометрия) — сброс к базовому кадру.
    view.rerender(
      createElement(SceneSvg, {
        scene: model({ id: 'sc_BBBBBBBBBB', tokenX: 11, tokenY: 11 }),
        fit: 'content',
        fitAspect: 4 / 3,
      }),
    );
    expect(sceneViewBox()).toBe('258.67 314 442.67 332');

    // Смена статики (пол сдвинут на клетку) — сброс к новому базовому кадру.
    view.rerender(
      createElement(SceneSvg, {
        scene: model({ floorX: 8, tokenX: 11, tokenY: 11 }),
        fit: 'content',
        fitAspect: 4 / 3,
      }),
    );
    expect(sceneViewBox()).toBe('218.67 274 442.67 332');
  });

  it('смена rev без смены статики кадр не сбрасывает', () => {
    const view = showScene(model({ tokenX: 20, tokenY: 20 }));
    const expanded = sceneViewBox();
    const next = { ...model({ tokenX: 11, tokenY: 11 }), rev: 7 };
    view.rerender(
      createElement(SceneSvg, {
        scene: next,
        fit: 'content',
        fitAspect: 4 / 3,
      }),
    );
    expect(sceneViewBox()).toBe(expanded);
  });
});
