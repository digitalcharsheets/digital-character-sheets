// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ScenePropertiesPanel } from '@/components/scene/properties/properties-panel';
import { SceneTransformPanel } from '@/components/scene/properties/transform-panel';
import {
  groupPrimitives,
  makePolyline,
  type SceneRecord,
  type SceneSelection,
} from '@/lib/scene';

import { panelProps, selection } from '@tests/support/scene-properties-props';
import { A, B, polygon, rect, sceneWith } from '@tests/support/transform-ops';

vi.mock('next/link', async () => {
  const { LinkMock } = await import('@tests/support/next-link');
  return { default: LinkMock };
});

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

/**
 * Секция «Трансформация»: поля из декомпозиции матрицы, применение и ошибки
 * `invalid`/`bounds`, сброс, группа с нейтральными относительными полями,
 * read-only и отсутствие секции у одиночного участника группы/множественного
 * выделения. Интеграционная часть проверяет вставку в `ScenePropertiesPanel`.
 */

const ROTATED_MATRIX = [0, 1, -1, 0, 7.5, -0.5] as const;
const rotatedRectScene = () =>
  sceneWith({
    ...rect(A, 2, 2, 4, 3),
    matrix: [...ROTATED_MATRIX],
  });

const groupScene = () => {
  const scene = sceneWith(rect(A, 10, 7, 2, 2), rect(B, 12, 7, 2, 2));
  return groupPrimitives(scene, [A, B])!;
};

function renderTransformPanel(
  scene: SceneRecord,
  value: SceneSelection,
  readOnly = false,
) {
  const onSceneChange = vi.fn();
  const element = () =>
    createElement(SceneTransformPanel, {
      scene,
      selection: value,
      readOnly,
      onSceneChange,
    });
  const view = render(element());
  return { ...view, onSceneChange, element };
}

const field = (testId: string) =>
  screen.getByTestId(testId) as HTMLInputElement;

afterEach(cleanup);

describe('SceneTransformPanel: одиночная фигура', () => {
  it('identity: нейтральные поля, reset выключен, Apply создаёт матрицу', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3));
    const { onSceneChange } = renderTransformPanel(scene, selection(A));
    expect(screen.getByTestId('scene-transform-panel')).toBeVisible();
    expect(field('scene-transform-angle').value).toBe('0');
    expect(field('scene-transform-scale-x').value).toBe('100');
    expect(field('scene-transform-scale-y').value).toBe('100');
    expect(field('scene-transform-skew-x').value).toBe('0');
    expect(screen.getByTestId('scene-transform-reset')).toBeDisabled();

    fireEvent.change(field('scene-transform-angle'), {
      target: { value: '90' },
    });
    expect(onSceneChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('scene-transform-apply'));
    expect(onSceneChange).toHaveBeenCalledTimes(1);
    const next = onSceneChange.mock.calls[0][0] as SceneRecord;
    expect(next.primitives[0].matrix).toEqual([...ROTATED_MATRIX]);
    expect(screen.queryByTestId('scene-transform-error')).toBeNull();
  });

  it('после применения поля берутся из новой матрицы; сброс снимает matrix', () => {
    const scene = rotatedRectScene();
    const { onSceneChange, rerender } = renderTransformPanel(
      scene,
      selection(A),
    );
    expect(field('scene-transform-angle').value).toBe('90');
    expect(field('scene-transform-scale-x').value).toBe('100');
    expect(screen.getByTestId('scene-transform-reset')).toBeEnabled();

    fireEvent.click(screen.getByTestId('scene-transform-reset'));
    expect(onSceneChange).toHaveBeenCalledTimes(1);
    const reset = onSceneChange.mock.calls[0][0] as SceneRecord;
    expect(reset.primitives[0].matrix).toBeUndefined();
    expect(reset.primitives[0]).toMatchObject({ x: 2, y: 2, w: 4, h: 3 });

    // Новый сценарий: применить угол и получить новую сцену без перезагрузки.
    const fresh = sceneWith(rect(A, 2, 2, 4, 3));
    rerender(
      createElement(SceneTransformPanel, {
        scene: fresh,
        selection: selection(A),
        readOnly: false,
        onSceneChange,
      }),
    );
    fireEvent.change(field('scene-transform-angle'), {
      target: { value: '90' },
    });
    fireEvent.click(screen.getByTestId('scene-transform-apply'));
    const applied = onSceneChange.mock.calls[1][0] as SceneRecord;
    // Повторный рендер с применённой сценой: поля синхронизируются.
    rerender(
      createElement(SceneTransformPanel, {
        scene: applied,
        selection: selection(A),
        readOnly: false,
        onSceneChange,
      }),
    );
    expect(field('scene-transform-angle').value).toBe('90');
    expect(screen.getByTestId('scene-transform-reset')).toBeEnabled();
  });

  it('нечисловые/нулевые поля — invalid без onSceneChange', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3));
    const { onSceneChange } = renderTransformPanel(scene, selection(A));

    fireEvent.change(field('scene-transform-scale-x'), {
      target: { value: '0' },
    });
    fireEvent.click(screen.getByTestId('scene-transform-apply'));
    expect(onSceneChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('scene-transform-error')).toHaveTextContent(
      'scenes.transformInvalid',
    );
    expect(screen.getByTestId('scene-transform-error')).toHaveAttribute(
      'role',
      'alert',
    );

    // Правка поля снимает ошибку; пустая строка снова даёт invalid.
    fireEvent.change(field('scene-transform-scale-x'), {
      target: { value: '100' },
    });
    expect(screen.queryByTestId('scene-transform-error')).toBeNull();
    fireEvent.change(field('scene-transform-angle'), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByTestId('scene-transform-apply'));
    expect(screen.getByTestId('scene-transform-error')).toHaveTextContent(
      'scenes.transformInvalid',
    );
    expect(onSceneChange).not.toHaveBeenCalled();
  });

  it('выход за холст — bounds без onSceneChange; поля остаются для правки', () => {
    const scene = sceneWith(rect(A, 2, 0.5, 6, 3));
    const { onSceneChange } = renderTransformPanel(scene, selection(A));
    fireEvent.change(field('scene-transform-angle'), {
      target: { value: '90' },
    });
    fireEvent.click(screen.getByTestId('scene-transform-apply'));
    expect(onSceneChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('scene-transform-error')).toHaveTextContent(
      'scenes.transformOutOfBounds',
    );
    expect(field('scene-transform-angle').value).toBe('90');
  });

  it('read-only: поля и кнопки выключены, секция видна', () => {
    const scene = rotatedRectScene();
    const { onSceneChange } = renderTransformPanel(scene, selection(A), true);
    expect(screen.getByTestId('scene-transform-panel')).toBeVisible();
    for (const testId of [
      'scene-transform-angle',
      'scene-transform-scale-x',
      'scene-transform-scale-y',
      'scene-transform-skew-x',
    ]) {
      expect(field(testId)).toBeDisabled();
    }
    expect(screen.getByTestId('scene-transform-apply')).toBeDisabled();
    expect(screen.getByTestId('scene-transform-reset')).toBeDisabled();
    fireEvent.click(screen.getByTestId('scene-transform-apply'));
    expect(onSceneChange).not.toHaveBeenCalled();
  });
});

describe('SceneTransformPanel: группа', () => {
  it('нейтральные поля, подсказка «относительно», Reset скрыт', () => {
    const scene = groupScene();
    const { onSceneChange } = renderTransformPanel(scene, selection(A, B));
    expect(screen.getByTestId('scene-transform-panel')).toBeVisible();
    expect(screen.getByText('scenes.transformGroupHint')).toBeInTheDocument();
    expect(field('scene-transform-angle').value).toBe('0');
    expect(field('scene-transform-scale-x').value).toBe('100');
    expect(field('scene-transform-scale-y').value).toBe('100');
    expect(field('scene-transform-skew-x').value).toBe('0');
    expect(screen.queryByTestId('scene-transform-reset')).toBeNull();

    // Нейтраль — identity: Apply не вызывает onSceneChange (нет пустого undo).
    fireEvent.click(screen.getByTestId('scene-transform-apply'));
    expect(onSceneChange).not.toHaveBeenCalled();

    fireEvent.change(field('scene-transform-angle'), {
      target: { value: '90' },
    });
    fireEvent.change(field('scene-transform-scale-x'), {
      target: { value: '200' },
    });
    fireEvent.change(field('scene-transform-scale-y'), {
      target: { value: '200' },
    });
    fireEvent.click(screen.getByTestId('scene-transform-apply'));
    expect(onSceneChange).toHaveBeenCalledTimes(1);
    const next = onSceneChange.mock.calls[0][0] as SceneRecord;
    const groupId = scene.primitives[0].groupId;
    for (const primitive of next.primitives) {
      expect(primitive.matrix).toEqual([0, 2, -2, 0, 28, -16]);
      expect(primitive.groupId).toBe(groupId);
    }
  });
});

describe('SceneTransformPanel: нет цели — секции нет', () => {
  it('одиночный участник группы, двое без группы, mixed и пустое выделение', () => {
    const grouped = groupScene();
    const plain = sceneWith(rect(A, 10, 7, 2, 2), rect(B, 12, 7, 2, 2));
    const cases: [SceneRecord, SceneSelection][] = [
      [grouped, selection(A)],
      [plain, selection(A, B)],
      [plain, null],
      [
        plain,
        { kind: 'mixed', primitiveIds: [A], tokenIds: ['tk_AAAAAAAAAA'] },
      ],
    ];
    for (const [scene, value] of cases) {
      renderTransformPanel(scene, value);
      expect(screen.queryByTestId('scene-transform-panel')).toBeNull();
      cleanup();
    }
    // Полная группа — секция есть.
    renderTransformPanel(grouped, selection(A, B));
    expect(screen.getByTestId('scene-transform-panel')).toBeVisible();
  });
});

describe('ScenePropertiesPanel: вставка секции «Трансформация»', () => {
  it('одиночная фигура — секция есть, Apply меняет сцену один раз', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3), rect(B, 8, 2, 2, 2));
    const props = panelProps({ targetScene: scene, value: selection(A) });
    render(createElement(ScenePropertiesPanel, props));
    expect(screen.getByTestId('scene-transform-panel')).toBeVisible();
    fireEvent.change(field('scene-transform-angle'), {
      target: { value: '90' },
    });
    fireEvent.click(screen.getByTestId('scene-transform-apply'));
    expect(props.onSceneChange).toHaveBeenCalledTimes(1);
    const next = props.onSceneChange.mock.calls[0][0] as SceneRecord;
    expect(next.primitives.find((item) => item.id === A)?.matrix).toEqual([
      ...ROTATED_MATRIX,
    ]);
  });

  it('одиночный участник группы — секции нет; полная группа — есть', () => {
    const scene = sceneWith(rect(A, 10, 7, 2, 2), rect(B, 12, 7, 2, 2));
    const grouped = groupPrimitives(scene, [A, B])!;
    const solo = panelProps({ targetScene: grouped, value: selection(A) });
    render(createElement(ScenePropertiesPanel, solo));
    expect(screen.queryByTestId('scene-transform-panel')).toBeNull();
    cleanup();

    // Группа rect + polyline: canBoolean = false, секция всё равно доступна.
    const mixedGroup = groupPrimitives(
      sceneWith(polygon(A, 10, 6, 2, 2), {
        ...makePolyline(
          [
            { x: 12, y: 6 },
            { x: 14, y: 8 },
          ],
          'wall',
        ),
        id: B,
      }),
      [A, B],
    )!;
    const props = panelProps({
      targetScene: mixedGroup,
      value: selection(A, B),
    });
    render(createElement(ScenePropertiesPanel, props));
    expect(screen.getByTestId('scene-transform-panel')).toBeVisible();
    expect(screen.getByText('scenes.transformGroupHint')).toBeInTheDocument();
    expect(screen.queryByTestId('scene-transform-reset')).toBeNull();
  });
});
