// @vitest-environment jsdom
import { createElement } from 'react';

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { createTokenMotionStore, toRenderModelFromRecord } from '@/lib/scene';
import * as sceneLib from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

vi.mock('@/lib/scene', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/scene')>();
  return { ...actual, dioramaObjects: vi.fn(actual.dioramaObjects) };
});

afterEach(() => cleanup());

/**
 * Повторный payload (304 или тот же кадр) меняет только `sync`/пульс
 * «В эфире», а сцена и её модель остаются теми же. `DioramaSvg` мемоизирован,
 * поэтому проекция не пересобирается; при новой сцене или смене хода —
 * пересобирается.
 */
describe('мемоизация DioramaSvg', () => {
  it('не пересобирает проекцию при том же scene/turnTokenId и пересобирает при изменении', () => {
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
          },
        ],
      }),
    );
    const spy = vi.mocked(sceneLib.dioramaObjects);
    const tokenMotion = createTokenMotionStore();
    const { rerender } = render(
      createElement(DioramaSvg, {
        scene: model,
        turnTokenId: null,
        tokenMotion,
      }),
    );
    expect(spy).toHaveBeenCalledTimes(1);

    // Батч движения не меняет пропсы рендерера и не пересобирает проекцию.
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

    // Тот же объект сцены и тот же ход: memo не пускает перерисовку.
    rerender(
      createElement(DioramaSvg, {
        scene: model,
        turnTokenId: null,
        tokenMotion,
      }),
    );
    expect(spy).toHaveBeenCalledTimes(1);

    // Новый серверный payload (новая ссылка сцены) — проекция пересобирается.
    const next = { ...model, rev: 2 };
    rerender(
      createElement(DioramaSvg, {
        scene: next,
        turnTokenId: null,
        tokenMotion,
      }),
    );
    expect(spy).toHaveBeenCalledTimes(2);

    // Сменился активный ход — тоже перерисовка (кольцо хода).
    rerender(
      createElement(DioramaSvg, {
        scene: next,
        turnTokenId: 'tk_a',
        tokenMotion,
      }),
    );
    expect(spy).toHaveBeenCalledTimes(3);
  });
});
