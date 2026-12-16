// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { toRenderModelFromRecord } from '@/lib/scene';
import * as sceneLib from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

vi.mock('@/lib/scene', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/scene')>();
  return { ...actual, dioramaObjects: vi.fn(actual.dioramaObjects) };
});

afterEach(() => cleanup());

/**
 * 304-опрос каждые 2,5 с меняет только `sync`/пульс «В эфире», а сцена и её
 * модель остаются теми же. `DioramaSvg` мемоизирован, поэтому проекция не
 * пересобирается; при новой сцене или смене хода — пересобирается.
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
    const { rerender } = render(
      createElement(DioramaSvg, { scene: model, turnTokenId: null }),
    );
    expect(spy).toHaveBeenCalledTimes(1);

    // Тот же объект сцены и тот же ход: memo не пускает перерисовку.
    rerender(createElement(DioramaSvg, { scene: model, turnTokenId: null }));
    expect(spy).toHaveBeenCalledTimes(1);

    // Новый серверный payload (новая ссылка сцены) — проекция пересобирается.
    const next = { ...model, rev: 2 };
    rerender(createElement(DioramaSvg, { scene: next, turnTokenId: null }));
    expect(spy).toHaveBeenCalledTimes(2);

    // Сменился активный ход — тоже перерисовка (кольцо хода).
    rerender(createElement(DioramaSvg, { scene: next, turnTokenId: 'tk_a' }));
    expect(spy).toHaveBeenCalledTimes(3);
  });
});
