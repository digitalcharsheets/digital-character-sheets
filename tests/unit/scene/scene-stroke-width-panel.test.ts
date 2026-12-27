// @vitest-environment jsdom
import { createElement, useState } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  editableStrokeWidth,
  visibleStrokeWidth,
} from '@/components/scene/properties/fields';
import { ScenePropertiesPanel } from '@/components/scene/properties/properties-panel';
import {
  makeEllipse,
  makeLabel,
  makePolygon,
  makePolyline,
  makeRect,
  type SceneArcPrimitive,
  type ScenePathPrimitive,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { arc, lPath, point } from '@tests/support/curve-ops-shapes';
import {
  TEST_SCENE_GRID as GRID,
  makeTestScene,
} from '@tests/support/scene-fixtures';
import { panelProps, selection } from '@tests/support/scene-properties-props';

/**
 * ─── LANDMARK: STROKE WIDTH PANEL ─────────────────────────────────────────
 * Инспектор v11: поле толщины (`scenes.strokeWidth`, 0.1…2, шаг 0.05)
 * показывается у rect/ellipse/polygon/замкнутой arc ровно там, где обводка
 * видима (`surfaceStyle(...).strokeWidth`): `wall`/`door`/`hazard`, `dash` и
 * открытые контуры. Заливка без обводки поле скрывает, но сохранённый
 * `width` остаётся в модели; значение уходит в `updatePolylineWidth` ядра
 * (клэмп и шаг 0.05), readOnly блокирует ввод, групповой выбор поле не
 * показывает.
 */

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

function rect(
  role: ScenePrimitiveRole = 'wall',
  width?: number,
): SceneShapePrimitive {
  const shape = makeRect(GRID, point(2, 2), point(6, 5), role)!;
  const mode = role === 'wall' ? { wallMode: 'line' as const } : {};
  return width === undefined
    ? { ...shape, ...mode }
    : { ...shape, ...mode, width };
}

function ellipse(
  role: ScenePrimitiveRole = 'wall',
  width?: number,
): SceneShapePrimitive {
  const shape = makeEllipse(GRID, point(8, 2), point(12, 5), role)!;
  const mode = role === 'wall' ? { wallMode: 'line' as const } : {};
  return width === undefined
    ? { ...shape, ...mode }
    : { ...shape, ...mode, width };
}

function polygon(
  role: ScenePrimitiveRole = 'wall',
  width?: number,
): SceneShapePrimitive {
  const shape = makePolygon(
    [point(2, 8), point(6, 8), point(6, 11), point(2, 11)],
    role,
  );
  const mode = role === 'wall' ? { wallMode: 'line' as const } : {};
  return width === undefined
    ? { ...shape, ...mode }
    : { ...shape, ...mode, width };
}

function closedArc(
  role: ScenePrimitiveRole = 'wall',
  width?: number,
): SceneArcPrimitive {
  return arc({
    cx: 8,
    cy: 10,
    rx: 3,
    ry: 2,
    start: 0,
    end: 180,
    closed: true,
    role,
    ...(role === 'wall' ? { wallMode: 'line' as const } : {}),
    ...(width === undefined ? {} : { width }),
  });
}

function openArc(
  role: ScenePrimitiveRole = 'wall',
  width?: number,
): SceneArcPrimitive {
  return arc({
    cx: 16,
    cy: 4,
    rx: 3,
    ry: 2,
    start: 0,
    end: 180,
    closed: false,
    role,
    ...(width === undefined ? {} : { width }),
  });
}

function closedPath(
  role: ScenePrimitiveRole = 'floor',
  width?: number,
): ScenePathPrimitive {
  return lPath([[point(14, 8), point(19, 8), point(19, 12), point(14, 12)]], {
    role,
    ...(role === 'wall' ? { wallMode: 'line' as const } : {}),
    ...(width === undefined ? {} : { width }),
  });
}

function polyline(
  role: ScenePrimitiveRole = 'wall',
  width?: number,
): SceneShapePrimitive {
  const shape = makePolyline([point(2, 14), point(8, 14)], role);
  return width === undefined ? shape : { ...shape, width };
}

function shapeScene(primitives: ScenePrimitive[]): SceneRecord {
  return makeTestScene({ primitives });
}

function renderPanel(scene: SceneRecord, selectedId: string, readOnly = false) {
  return render(
    createElement(
      ScenePropertiesPanel,
      panelProps({
        targetScene: scene,
        value: selection(selectedId),
        readOnly,
      }),
    ),
  );
}

function StatefulPanel({
  initial,
  targetId,
  onChange,
}: {
  initial: SceneRecord;
  targetId: string;
  onChange?: (scene: SceneRecord) => void;
}) {
  const [scene, setScene] = useState(initial);
  return createElement(ScenePropertiesPanel, {
    ...panelProps({
      targetScene: scene,
      value: selection(targetId),
    }),
    onSceneChange: (next: SceneRecord) => {
      onChange?.(next);
      setScene(next);
    },
  });
}

describe('editableStrokeWidth: видимость поля по обводке', () => {
  it('rect/ellipse/polygon/замкнутая arc: wall, door, hazard и dash видны', () => {
    for (const shape of [rect(), ellipse(), polygon(), closedArc()]) {
      expect(editableStrokeWidth(shape), `${shape.kind}: wall`).toBe(true);
      expect(
        editableStrokeWidth({ ...shape, role: 'door' }),
        `${shape.kind}: door`,
      ).toBe(true);
      expect(
        editableStrokeWidth({ ...shape, role: 'hazard' }),
        `${shape.kind}: hazard`,
      ).toBe(true);
      expect(
        editableStrokeWidth({ ...shape, role: 'floor', dash: true }),
        `${shape.kind}: dash`,
      ).toBe(true);
      expect(
        editableStrokeWidth({ ...shape, role: 'floor' }),
        `${shape.kind}: заливка без обводки`,
      ).toBe(false);
    }
  });

  it('polyline, открытая arc и path с открытым контуром видны всегда; метка — нет', () => {
    expect(editableStrokeWidth(polyline('floor'))).toBe(true);
    expect(editableStrokeWidth(openArc('floor'))).toBe(true);
    expect(editableStrokeWidth(closedPath('floor'))).toBe(false);
    expect(editableStrokeWidth(closedPath('wall'))).toBe(true);
    expect(editableStrokeWidth(closedPath('hazard'))).toBe(true);
    expect(editableStrokeWidth(closedPath('floor', 0.5))).toBe(false);
    expect(editableStrokeWidth({ ...closedPath('floor'), dash: true })).toBe(
      true,
    );
    expect(editableStrokeWidth(makeLabel(GRID, point(2, 2), 'Meta'))).toBe(
      false,
    );
  });

  it('visibleStrokeWidth: дефолты роли — стена 0.24, дверь 0.2, явный width важнее', () => {
    expect(visibleStrokeWidth(rect('wall'))).toBe(0.24);
    expect(visibleStrokeWidth(rect('door'))).toBe(0.2);
    expect(visibleStrokeWidth(rect('wall', 1.2))).toBe(1.2);
    expect(visibleStrokeWidth(closedArc('wall', 0.65))).toBe(0.65);
  });
});

describe('ScenePropertiesPanel: поле толщины у новых фигур v11', () => {
  it.each([
    ['rect', rect('wall', 1.2)],
    ['ellipse', ellipse('wall', 1.2)],
    ['polygon', polygon('wall', 1.2)],
    ['замкнутая arc', closedArc('wall', 1.2)],
  ])('%s: поле видно, значение 1.2, min/max/step', (_name, shape) => {
    renderPanel(shapeScene([shape]), shape.id);
    const input = screen.getByLabelText('scenes.strokeWidth');
    expect(input).toHaveValue(1.2);
    expect(input).toHaveAttribute('min', '0.1');
    expect(input).toHaveAttribute('max', '2');
    expect(input).toHaveAttribute('step', '0.05');
    expect(screen.getByRole('spinbutton', { name: 'scenes.strokeWidth' })).toBe(
      input,
    );
  });

  it('без явного width: стена 0.24, дверь 0.2 — как рисует рендер', () => {
    const wall = rect('wall');
    const door = rect('door');
    const scene = shapeScene([wall, door]);
    const view = renderPanel(scene, wall.id);
    expect(screen.getByLabelText('scenes.strokeWidth')).toHaveValue(0.24);
    view.rerender(
      createElement(
        ScenePropertiesPanel,
        panelProps({ targetScene: scene, value: selection(door.id) }),
      ),
    );
    expect(screen.getByLabelText('scenes.strokeWidth')).toHaveValue(0.2);
  });

  it('заливка без обводки скрывает поле, но сохранённый width остаётся в модели', () => {
    const floor = rect('floor', 1.2);
    const scene = shapeScene([floor]);
    const view = renderPanel(scene, floor.id);
    expect(screen.queryByLabelText('scenes.strokeWidth')).toBeNull();
    // Смена роли на стену показывает то же сохранённое значение.
    const wall = { ...floor, role: 'wall' as const, wallMode: 'line' as const };
    const wallScene = shapeScene([wall]);
    view.rerender(
      createElement(
        ScenePropertiesPanel,
        panelProps({ targetScene: wallScene, value: selection(wall.id) }),
      ),
    );
    expect(screen.getByLabelText('scenes.strokeWidth')).toHaveValue(1.2);
  });

  it('dash и hazard включают поле у заливки; закрытый path-заливка — скрыт', () => {
    const dashed = { ...polygon('water'), dash: true };
    const hazard = ellipse('hazard');
    const fillPath = closedPath('water');
    const scene = shapeScene([dashed, hazard, fillPath]);
    const view = renderPanel(scene, dashed.id);
    expect(screen.getByLabelText('scenes.strokeWidth')).toHaveValue(0.24);
    view.rerender(
      createElement(
        ScenePropertiesPanel,
        panelProps({ targetScene: scene, value: selection(hazard.id) }),
      ),
    );
    expect(screen.getByLabelText('scenes.strokeWidth')).toHaveValue(0.24);
    view.rerender(
      createElement(
        ScenePropertiesPanel,
        panelProps({ targetScene: scene, value: selection(fillPath.id) }),
      ),
    );
    expect(screen.queryByLabelText('scenes.strokeWidth')).toBeNull();
  });

  it('изменение значения идёт через updatePolylineWidth: шаг 0.05 и клэмп 0.1…2', () => {
    const shape = rect('wall');
    const scene = shapeScene([shape]);
    const onChange = vi.fn();
    render(
      createElement(StatefulPanel, {
        initial: scene,
        targetId: shape.id,
        onChange,
      }),
    );
    const input = screen.getByLabelText('scenes.strokeWidth');
    fireEvent.change(input, { target: { value: '1.22' } });
    expect(input).toHaveValue(1.2);
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        primitives: [expect.objectContaining({ id: shape.id, width: 1.2 })],
      }),
    );
    fireEvent.change(input, { target: { value: '0.37' } });
    expect(input).toHaveValue(0.35);
    fireEvent.change(input, { target: { value: '99' } });
    expect(input).toHaveValue(2);
    fireEvent.change(input, { target: { value: '0.01' } });
    expect(input).toHaveValue(0.1);
  });

  it('readOnly: поле disabled и показывает сохранённое значение', () => {
    const shape = ellipse('wall', 1.2);
    const scene = shapeScene([shape]);
    renderPanel(scene, shape.id, true);
    const input = screen.getByLabelText('scenes.strokeWidth');
    expect(input).toBeDisabled();
    expect(input).toHaveValue(1.2);
    // В обычном режиме то же поле активно — блокирует именно readOnly.
    cleanup();
    renderPanel(scene, shape.id, false);
    expect(screen.getByLabelText('scenes.strokeWidth')).toBeEnabled();
  });

  it('групповой выбор прячет одиночное поле толщины', () => {
    const first = rect('wall', 1.2);
    const second = polygon('wall', 0.8);
    const scene = shapeScene([first, second]);
    render(
      createElement(
        ScenePropertiesPanel,
        panelProps({
          targetScene: scene,
          value: selection(first.id, second.id),
        }),
      ),
    );
    expect(screen.queryByLabelText('scenes.strokeWidth')).toBeNull();
    expect(screen.getByText('scenes.roleLabel')).toBeInTheDocument();
  });
});
