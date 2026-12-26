// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ScenePropertiesPanel } from '@/components/scene/properties/properties-panel';
import { makeEllipse } from '@/lib/scene';

import { arc, lPath, point, rect } from '@tests/support/curve-ops-shapes';
import {
  TEST_SCENE_GRID as GRID,
  makeTestScene,
} from '@tests/support/scene-fixtures';
import { panelProps, selection } from '@tests/support/scene-properties-props';

/**
 * ─── LANDMARK: BOOLEAN UI (v7 CURVES) ─────────────────────────────────────
 * Инспектор v7: превью точного Boolean с `arc`/`path` показывает strict
 * `arc`/`ellipse`/`path` (evenodd) и режет кадр по точным границам
 * результата; база подписана видом фигуры («Дуга», «Эллипс»). Одиночный
 * выбор `arc`/`path` читает `contours`/`width` и не падает на отсутствии
 * `points`/`closed`.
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

describe('ScenePropertiesPanel: Boolean с arc на точном CSG', () => {
  it('превью arc + rect: merge — arc, subtract — path с evenodd, crop по дуге', () => {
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
    // Объединение полукруга с прямоугольником внутри — та же дуга: маппинг
    // отдаёт строгий `arc`, а не `path` из L.
    const merge = screen.getByTestId('boolean-preview-merge');
    expect(merge).not.toHaveAttribute('data-empty', 'true');
    expect(merge.querySelector('[data-primitive-kind="arc"]')).not.toBeNull();
    expect(merge.querySelector('[data-primitive-kind="path"]')).toBeNull();
    // Crop по точным границам дуги: x 4…12, y 8…12 плюс 0.6 клетки запаса.
    expect(
      within(merge).getByTestId('display-scene').getAttribute('viewBox'),
    ).toBe('136 296 368 208');
    // Вычитание внутреннего прямоугольника открывает выемку к хорде:
    // граница с дугой → `path` с `A`, заливка evenodd.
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

  it('превью ellipse + rect: merge — ellipse, subtract — path с A, crop по эллипсу', () => {
    const ellipse = makeEllipse(GRID, point(4, 4), point(12, 12), 'water')!;
    const cut = rect(6, 6, 2, 2, 'floor');
    const scene = makeTestScene({ primitives: [ellipse, cut] });
    render(
      createElement(
        ScenePropertiesPanel,
        panelProps({
          targetScene: scene,
          value: selection(ellipse.id, cut.id),
        }),
      ),
    );
    const options = screen.getAllByTestId('boolean-base-option');
    expect(options[0]).toHaveTextContent(
      '1. scenes.toolEllipse · scenes.roleWater',
    );
    // Круг r=4 с внутренним квадратом: объединение — круг, bbox на 0.5 →
    // строгий `ellipse`; crop 4…12 × 4…12 плюс 0.6 клетки запаса.
    const merge = screen.getByTestId('boolean-preview-merge');
    expect(merge).not.toHaveAttribute('data-empty', 'true');
    expect(
      merge.querySelector('[data-primitive-kind="ellipse"]'),
    ).not.toBeNull();
    const mergeView = within(merge)
      .getByTestId('display-scene')
      .getAttribute('viewBox');
    expect(mergeView).toBe('136 136 368 368');
    // Круг минус внутренний квадрат: дырка + дуги → `path` с evenodd.
    const subtract = screen.getByTestId('boolean-preview-subtract');
    expect(subtract).not.toHaveAttribute('data-empty', 'true');
    expect(
      subtract.querySelector(
        '[data-primitive-kind="path"] path[fill-rule="evenodd"]',
      ),
    ).not.toBeNull();
    expect(
      within(subtract).getByTestId('display-scene').getAttribute('viewBox'),
    ).toBe('136 136 368 368');
  });
});

describe('ScenePropertiesPanel: чтение v7 path/arc', () => {
  it('вид, счётчик якорей и поле толщины работают без points/closed', () => {
    const fillPath = lPath([[point(2, 2), point(8, 2), point(8, 8)]], {
      role: 'floor',
    });
    const wallPath = lPath([[point(2, 2), point(8, 2), point(8, 8)]], {
      role: 'wall',
      wallMode: 'line',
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
    // Замкнутая дуга-стена: с v11 `width` у неё допустим и видим как обводка.
    const wallClosedArc = {
      ...arc({
        cx: 8,
        cy: 8,
        rx: 4,
        ry: 4,
        start: 0,
        end: 180,
        closed: true,
        role: 'wall',
        width: 0.6,
      }),
      wallMode: 'line' as const,
    };
    const inspectorScene = makeTestScene({
      primitives: [HALF, fillPath, wallPath, openArc, wallClosedArc],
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
    // Закрытая дуга-заливка: вид «Дуга», счётчика вершин нет, обводки нет —
    // поле толщины скрыто (width у заливки на картинку не влияет).
    expect(screen.getByText('scenes.kindArc')).toBeInTheDocument();
    expect(screen.queryByText('scenes.pointsCount')).toBeNull();
    expect(screen.queryByLabelText('scenes.strokeWidth')).toBeNull();

    // Та же замкнутая дуга, но стена: толщина видима и читается из модели.
    rerender(
      createElement(
        ScenePropertiesPanel,
        panelProps({
          targetScene: inspectorScene,
          value: selection(wallClosedArc.id),
        }),
      ),
    );
    expect(screen.getByLabelText('scenes.strokeWidth')).toHaveValue(0.6);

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
