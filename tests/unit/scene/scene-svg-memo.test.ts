// @vitest-environment jsdom
import { createElement } from 'react';

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SceneSvg } from '@/components/scene/scene-svg';
import { createTokenMotionStore, toRenderModelFromRecord } from '@/lib/scene';
import * as sceneLib from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

vi.mock('@/lib/scene', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/scene')>();
  return { ...actual, primitiveBounds: vi.fn(actual.primitiveBounds) };
});

afterEach(() => cleanup());

/**
 * ─── LANDMARK: SCENE SVG MEMO ─────────────────────────────────────────────
 * На ТВ плоская карта и скос перерисовываются на каждом 304-пульсе (меняется
 * только `sync`), хотя модель сцены и вид стабильны. `SceneSvg` мемоизирован
 * так же, как `DioramaSvg`: при тех же пропсах SVG не пересобирается, а новая
 * сцена или смена вида — пересобирают. `primitiveBounds` зовётся на каждой
 * отрисовке (подпись зоны), поэтому по её вызовам видно факт рендера.
 */
describe('мемоизация SceneSvg', () => {
  it('не пересобирает разметку при тех же пропсах и пересобирает при смене сцены или вида', () => {
    const model = toRenderModelFromRecord(
      makeTestScene({
        primitives: [
          {
            id: 'sp_floor',
            kind: 'rect',
            role: 'floor',
            opacity: 1,
            x: 1,
            y: 1,
            w: 4,
            h: 3,
            label: 'Hall',
          },
        ],
      }),
    );
    const spy = vi.mocked(sceneLib.primitiveBounds);
    const tokenMotion = createTokenMotionStore();
    const { rerender } = render(
      createElement(SceneSvg, { scene: model, view: 'flat', tokenMotion }),
    );
    expect(spy).toHaveBeenCalledTimes(1);

    // Батч движения не меняет пропсы рендерера и не пересобирает разметку.
    act(() => {
      tokenMotion.publish({
        tokens: [
          {
            tokenId: 'tk_missing',
            fromX: 0,
            fromY: 0,
            fromSize: 1,
            durationMs: 180,
          },
        ],
      });
    });
    expect(spy).toHaveBeenCalledTimes(1);

    // Тот же объект сцены, тот же вид: memo не пускает перерисовку.
    rerender(
      createElement(SceneSvg, { scene: model, view: 'flat', tokenMotion }),
    );
    expect(spy).toHaveBeenCalledTimes(1);

    // Новый серверный payload (новая ссылка сцены) — разметка пересобирается.
    const next = { ...model, rev: 2 };
    rerender(
      createElement(SceneSvg, { scene: next, view: 'flat', tokenMotion }),
    );
    expect(spy).toHaveBeenCalledTimes(2);

    // Сменился вид ТВ (скос) — тоже перерисовка.
    rerender(
      createElement(SceneSvg, { scene: next, view: 'skew', tokenMotion }),
    );
    expect(spy).toHaveBeenCalledTimes(3);
  });
});
