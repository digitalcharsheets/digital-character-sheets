// @vitest-environment jsdom
import { createElement, useState } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ScenePropertiesPanel } from '@/components/scene/properties/properties-panel';
import {
  makeEllipse,
  makePolyline,
  makeRect,
  type ScenePrimitive,
  type SceneRecord,
} from '@/lib/scene';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene,
} from '@tests/support/scene-fixtures';
import { panelProps, selection } from '@tests/support/scene-properties-props';

const { stableT } = vi.hoisted(() => ({
  stableT: (key: string) => key,
}));

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: stableT }),
}));

afterEach(cleanup);

function shapeScene(primitives: ScenePrimitive[]): SceneRecord {
  return makeTestScene({ primitives });
}

function wallRect(wallMode: 'line' | 'area', id: string) {
  return {
    ...makeRect(GRID, { x: 2, y: 2 }, { x: 6, y: 5 }, 'wall')!,
    id,
    wallMode,
  };
}

function StatefulPanel({
  initial,
  targetId,
}: {
  initial: SceneRecord;
  targetId: string;
}) {
  const [scene, setScene] = useState(initial);
  return createElement(ScenePropertiesPanel, {
    ...panelProps({
      targetScene: scene,
      value: selection(targetId),
    }),
    onSceneChange: setScene,
  });
}

describe('ScenePropertiesPanel: режим стены', () => {
  it('одиночная area: активна площадь, width скрыт; line возвращает width', () => {
    const area = wallRect('area', 'sp_wall_mode_area');
    render(
      createElement(StatefulPanel, {
        initial: shapeScene([area]),
        targetId: area.id,
      }),
    );
    expect(screen.getByTestId('scene-wall-mode-area')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.queryByLabelText('scenes.strokeWidth')).toBeNull();
    fireEvent.click(screen.getByTestId('scene-wall-mode-line'));
    expect(screen.getByTestId('scene-wall-mode-line')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByLabelText('scenes.strokeWidth')).toBeInTheDocument();
  });

  it('смешанный выбор: обе кнопки off и подсказка; клик ставит один режим всем', () => {
    const line = wallRect('line', 'sp_wm_line');
    const area = {
      ...makeEllipse(GRID, { x: 8, y: 2 }, { x: 12, y: 5 }, 'wall')!,
      id: 'sp_wm_area',
      wallMode: 'area' as const,
    };
    const onChange = vi.fn();
    render(
      createElement(ScenePropertiesPanel, {
        ...panelProps({
          targetScene: shapeScene([line, area]),
          value: selection(line.id, area.id),
        }),
        onSceneChange: onChange,
      }),
    );
    expect(screen.getByTestId('scene-wall-mode-line')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByTestId('scene-wall-mode-area')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByTestId('scene-wall-mode-mixed')).toHaveTextContent(
      'scenes.wallModeMixed',
    );
    fireEvent.click(screen.getByTestId('scene-wall-mode-area'));
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0] as SceneRecord;
    expect(
      next.primitives.map((primitive) =>
        primitive.kind !== 'label' && 'wallMode' in primitive
          ? primitive.wallMode
          : null,
      ),
    ).toEqual(['area', 'area']);
  });

  it('readOnly: режим disabled; открытая стена не показывает контрол', () => {
    const area = wallRect('area', 'sp_wm_readonly');
    render(
      createElement(
        ScenePropertiesPanel,
        panelProps({
          targetScene: shapeScene([area]),
          value: selection(area.id),
          readOnly: true,
        }),
      ),
    );
    expect(screen.getByTestId('scene-wall-mode-line')).toBeDisabled();
    expect(screen.getByTestId('scene-wall-mode-area')).toBeDisabled();
    cleanup();

    const open = makePolyline(
      [
        { x: 2, y: 14 },
        { x: 8, y: 14 },
      ],
      'wall',
    );
    render(
      createElement(
        ScenePropertiesPanel,
        panelProps({
          targetScene: shapeScene([open]),
          value: selection(open.id),
        }),
      ),
    );
    expect(screen.queryByTestId('scene-wall-mode')).toBeNull();
  });
});

describe('Boolean: line-стена', () => {
  it('в смешанном выборе Boolean недоступен и показана причина', () => {
    const wall = wallRect('line', 'sp_wm_boolean_line');
    const floor = makeRect(GRID, { x: 2, y: 8 }, { x: 6, y: 12 }, 'floor')!;
    render(
      createElement(
        ScenePropertiesPanel,
        panelProps({
          targetScene: shapeScene([wall, floor]),
          value: selection(wall.id, floor.id),
        }),
      ),
    );
    expect(screen.queryByTestId('boolean-controls')).toBeNull();
    expect(screen.getByText('scenes.booleanLineWallHint')).toBeInTheDocument();
    expect(screen.queryByText('scenes.booleanHint')).toBeNull();
  });
});
