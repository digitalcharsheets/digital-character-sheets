// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ScenePropertiesPanel } from '@/components/scene/properties/properties-panel';

import { arc, lPath, point, rect } from '@tests/support/curve-ops-shapes';
import { makeTestScene } from '@tests/support/scene-fixtures';
import { panelProps, selection } from '@tests/support/scene-properties-props';

/**
 * ─── LANDMARK: BOOLEAN UI (v7 CURVES) ─────────────────────────────────────
 * Инспектор v7: временный Boolean с `arc`/`path` показывает превью `path`
 * (evenodd) и подписывает базу как «Дуга»; одиночный выбор `arc`/`path`
 * читает `contours`/`width` и не падает на отсутствии `points`/`closed`.
 */

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

/** Полукруг r=4 (x 4…12, y 8…12); прямоугольник 6…10 × 8…11 внутри него. */
const HALF = arc({
  cx: 8,
  cy: 8,
  rx: 4,
  ry: 4,
  start: 0,
  end: 180,
  closed: true,
});
const INNER = rect(6, 8, 4, 3, 'floor');

describe('ScenePropertiesPanel: временный Boolean с arc', () => {
  it('превью arc + rect рисует path с evenodd, база подписана как «Дуга»', () => {
    const tempScene = makeTestScene({ primitives: [HALF, INNER] });
    render(
      createElement(
        ScenePropertiesPanel,
        panelProps({
          targetScene: tempScene,
          value: selection(HALF.id, INNER.id),
        }),
      ),
    );
    const options = screen.getAllByTestId('boolean-base-option');
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveTextContent(
      '1. scenes.kindArc · scenes.roleWater',
    );
    // Оба результата — временный path: заливка evenodd, контуры L.
    const merge = screen.getByTestId('boolean-preview-merge');
    expect(merge).not.toHaveAttribute('data-empty', 'true');
    expect(
      merge.querySelector(
        '[data-primitive-kind="path"] path[fill-rule="evenodd"]',
      ),
    ).not.toBeNull();
    // Вычитание внутреннего прямоугольника даёт дырку, а не пустоту.
    const subtract = screen.getByTestId('boolean-preview-subtract');
    expect(subtract).not.toHaveAttribute('data-empty', 'true');
    expect(
      subtract.querySelector(
        '[data-primitive-kind="path"] path[fill-rule="evenodd"]',
      ),
    ).not.toBeNull();
    expect(screen.getByTestId('boolean-apply-merge')).toBeEnabled();
    expect(screen.getByTestId('boolean-apply-subtract')).toBeEnabled();
  });
});

describe('ScenePropertiesPanel: чтение v7 path/arc', () => {
  it('вид, счётчик якорей и поле толщины работают без points/closed', () => {
    const fillPath = lPath([[point(2, 2), point(8, 2), point(8, 8)]], {
      role: 'floor',
    });
    const wallPath = lPath([[point(2, 2), point(8, 2), point(8, 8)]], {
      role: 'wall',
      width: 0.5,
    });
    // Тот же полукруг, но открытая стена-дуга с толщиной из модели.
    const openArc = arc({
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 4,
      start: 0,
      end: 180,
      closed: false,
      role: 'wall',
      width: 0.4,
    });
    const inspectorScene = makeTestScene({
      primitives: [HALF, fillPath, wallPath, openArc],
    });
    const { rerender } = render(
      createElement(
        ScenePropertiesPanel,
        panelProps({
          targetScene: inspectorScene,
          value: selection(HALF.id),
        }),
      ),
    );
    // Закрытая дуга: вид «Дуга», счётчика вершин и толщины нет.
    expect(screen.getByText('scenes.kindArc')).toBeInTheDocument();
    expect(screen.queryByText('scenes.pointsCount')).toBeNull();
    expect(screen.queryByLabelText('scenes.strokeWidth')).toBeNull();

    // Заливка path: счётчик якорей есть, толщина не нужна.
    rerender(
      createElement(
        ScenePropertiesPanel,
        panelProps({
          targetScene: inspectorScene,
          value: selection(fillPath.id),
        }),
      ),
    );
    expect(screen.getByText('scenes.toolCurve')).toBeInTheDocument();
    expect(screen.getByText('scenes.pointsCount')).toBeInTheDocument();
    expect(screen.queryByLabelText('scenes.strokeWidth')).toBeNull();

    // Закрытая стена-path: толщина видима (рисуется обводкой).
    rerender(
      createElement(
        ScenePropertiesPanel,
        panelProps({
          targetScene: inspectorScene,
          value: selection(wallPath.id),
        }),
      ),
    );
    expect(screen.getByLabelText('scenes.strokeWidth')).toHaveValue(0.5);

    // Открытая дуга-стена: толщина берётся из модели.
    rerender(
      createElement(
        ScenePropertiesPanel,
        panelProps({
          targetScene: inspectorScene,
          value: selection(openArc.id),
        }),
      ),
    );
    expect(screen.getByText('scenes.kindArc')).toBeInTheDocument();
    expect(screen.getByLabelText('scenes.strokeWidth')).toHaveValue(0.4);
  });
});
