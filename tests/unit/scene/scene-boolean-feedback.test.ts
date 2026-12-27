// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { booleanFailureToastKey } from '@/components/scene/boolean-feedback';
import {
  BooleanPreview,
  computeBooleanResult,
} from '@/components/scene/properties/boolean-preview';
import { ScenePropertiesPanel } from '@/components/scene/properties/properties-panel';
import { makeEllipse } from '@/lib/scene';

import { rect } from '@tests/support/curve-ops-shapes';
import {
  TEST_SCENE_GRID as GRID,
  makeTestScene,
} from '@tests/support/scene-fixtures';
import { panelProps, selection } from '@tests/support/scene-properties-props';

/**
 * ─── LANDMARK: BOOLEAN FEEDBACK & PREVIEW MEMO ────────────────────────────
 * Причина отказа точного CSG (`invalid_operands|degenerate|numeric|limit`)
 * превращается в ключ тоста: невалидные операнды — прежнее «нечего
 * объединять», геометрический сбой и превышение лимитов — свои тексты.
 * Панель считает merge/subtract один раз на изменение входа и передаёт
 * готовый результат в превью, поэтому точный CSG не запускается трижды за
 * рендер; без пропа `result` превью считает результат само.
 */

const { booleanOperationSpy } = vi.hoisted(() => ({
  booleanOperationSpy: vi.fn(),
}));

vi.mock('@/lib/scene', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/scene')>();
  booleanOperationSpy.mockImplementation(actual.booleanOperation);
  return {
    ...actual,
    booleanOperation: (...args: Parameters<typeof actual.booleanOperation>) =>
      booleanOperationSpy(...args),
  };
});

vi.mock('next/link', async () => {
  const { LinkMock } = await import('@tests/support/next-link');
  return { default: LinkMock };
});

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(() => {
  cleanup();
  booleanOperationSpy.mockClear();
});

const square = rect(5, 1, 10, 10, 'floor');
const circle = makeEllipse(GRID, { x: 6, y: 2 }, { x: 14, y: 10 }, 'water')!;
const scene = makeTestScene({ primitives: [square, circle] });

describe('причина отказа → ключ тоста', () => {
  it('маппит все четыре причины rich API', () => {
    expect(booleanFailureToastKey('invalid_operands')).toBe(
      'scenes.booleanFailed',
    );
    expect(booleanFailureToastKey('degenerate')).toBe(
      'scenes.booleanFailedGeometry',
    );
    expect(booleanFailureToastKey('numeric')).toBe(
      'scenes.booleanFailedGeometry',
    );
    expect(booleanFailureToastKey('limit')).toBe('scenes.booleanFailedLimit');
    expect(booleanFailureToastKey('line_wall')).toBe(
      'scenes.booleanFailedLineWall',
    );
  });

  it('computeBooleanResult возвращает null на невалидных операндах', () => {
    // Круг внутри квадрата: вычитание пустое, но это валидный результат.
    expect(
      computeBooleanResult(scene, 'subtract', circle.id, [
        square.id,
        circle.id,
      ]),
    ).not.toBeNull();
    // Открытая фигура (полилиния) не операнд: rich API отказывает, превью null.
    const open = makeEllipse(GRID, { x: 1, y: 1 }, { x: 3, y: 3 }, 'water')!;
    expect(
      computeBooleanResult(
        makeTestScene({ primitives: [square, open] }),
        'merge',
        square.id,
        [square.id, 'sp_MISSING0001'],
      ),
    ).toBeNull();
  });
});

describe('мемоизация превью', () => {
  it('панель считает merge и subtract один раз и не пересчитывает на ререндер', () => {
    const first = render(
      createElement(
        ScenePropertiesPanel,
        panelProps({
          targetScene: scene,
          value: selection(square.id, circle.id),
        }),
      ),
    );
    // Оба превью и проверка пустоты вычитания используют один и тот же
    // результат: два вызова rich API (merge + subtract), не три.
    expect(booleanOperationSpy).toHaveBeenCalledTimes(2);
    expect(
      booleanOperationSpy.mock.calls.map(
        (call) => (call[1] as { kind: string }).kind,
      ),
    ).toEqual(['merge', 'subtract']);

    // Новые объекты выделения/пропсов, но те же id, сцена и база: ключ
    // мемоизации прежний, точный CSG повторно не запускается.
    first.rerender(
      createElement(
        ScenePropertiesPanel,
        panelProps({
          targetScene: scene,
          value: selection(square.id, circle.id),
        }),
      ),
    );
    expect(booleanOperationSpy).toHaveBeenCalledTimes(2);
  });

  it('превью с готовым result не считает операцию само', () => {
    const computed = computeBooleanResult(scene, 'merge', square.id, [
      square.id,
      circle.id,
    ]);
    booleanOperationSpy.mockClear();
    const { rerender } = render(
      createElement(BooleanPreview, {
        scene,
        kind: 'merge',
        baseId: square.id,
        selectedIds: [square.id, circle.id],
        result: computed,
      }),
    );
    expect(booleanOperationSpy).not.toHaveBeenCalled();
    const preview = screen.getByTestId('boolean-preview-merge');
    expect(preview).not.toHaveAttribute('data-empty', 'true');
    expect(within(preview).getByTestId('display-scene')).toBeInTheDocument();

    // Готовый `null` — отказ операции: превью пустое, без пересчёта.
    rerender(
      createElement(BooleanPreview, {
        scene,
        kind: 'merge',
        baseId: square.id,
        selectedIds: [square.id, circle.id],
        result: null,
      }),
    );
    expect(booleanOperationSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('boolean-preview-merge')).toHaveAttribute(
      'data-empty',
      'true',
    );
  });
});
