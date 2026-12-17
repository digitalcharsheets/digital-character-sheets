// @vitest-environment jsdom
import { createElement } from 'react';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  BooleanPreview,
  computeBooleanResult,
  isEmptyBooleanResult,
} from '@/components/scene/properties/boolean-preview';
import { ScenePropertiesPanel } from '@/components/scene/properties/properties-panel';
import {
  canBoolean as canBooleanOp,
  makeEllipse,
  makePolyline,
  makeRect,
  primitiveIdsOf,
  type SceneRecord,
  type SceneSelection,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene,
} from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: BOOLEAN UI ─────────────────────────────────────────────────
 * Инспектор показывает базу вычитания и два превью результата. Тесты держат
 * контракт: база по умолчанию — нижняя выбранная, смена базы меняет превью и
 * аргумент `onBoolean`, пустой результат блокирует «Вычесть», а выбор базы
 * сбрасывается при смене выделения/сцены.
 */

vi.mock('next/link', async () => {
  const { LinkMock } = await import('@tests/support/next-link');
  return { default: LinkMock };
});

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

function rect(
  x: number,
  y: number,
  w: number,
  h: number,
  role: 'floor' | 'wall' | 'water' = 'floor',
): SceneShapePrimitive {
  return makeRect(GRID, { x, y }, { x: x + w, y: y + h }, role)!;
}

// Квадрат 5…15, круг 6…14 строго внутри него и чужой прямоугольник 1…4.
const square = rect(5, 1, 10, 10, 'floor');
const circle = makeEllipse(GRID, { x: 6, y: 2 }, { x: 14, y: 10 }, 'water')!;
const extra = rect(1, 1, 3, 3, 'wall');
const scene = makeTestScene({ primitives: [square, circle, extra] });
const reorderedScene = makeTestScene({
  ...scene,
  id: 'sc_BBBBBBBBBB',
  primitives: [circle, square, extra],
});

function selection(...ids: string[]): SceneSelection {
  return { kind: 'primitive', ids };
}

function panelProps({
  targetScene = scene,
  value,
  readOnly = false,
  onBoolean = vi.fn(),
}: {
  targetScene?: SceneRecord;
  value: SceneSelection;
  readOnly?: boolean;
  onBoolean?: (kind: 'merge' | 'subtract', baseId?: string) => void;
}) {
  return {
    scene: targetScene,
    partyId: 'p_TEST',
    selection: value,
    readOnly,
    roster: [],
    onSceneChange: vi.fn(),
    onDeleteSelection: vi.fn(),
    onBoolean,
    canBoolean: canBooleanOp(targetScene, primitiveIdsOf(value)),
    onDuplicate: vi.fn(),
    onApplyRole: vi.fn(),
    onMoveLayer: vi.fn(),
  };
}

describe('BooleanPreview', () => {
  it('рисует результат через SceneSvg и не показывает selection', () => {
    render(
      createElement(BooleanPreview, {
        scene,
        kind: 'merge',
        baseId: square.id,
        selectedIds: [square.id, circle.id],
      }),
    );
    const preview = screen.getByTestId('boolean-preview-merge');
    expect(preview).toHaveAttribute('data-kind', 'merge');
    expect(preview).not.toHaveAttribute('data-empty', 'true');
    expect(within(preview).getByTestId('display-scene')).toBeInTheDocument();
    expect(within(preview).queryByTestId('primitive-selection')).toBeNull();
    expect(within(preview).queryByTestId('token-selection')).toBeNull();
    expect(within(preview).queryByTestId('scene-resize-handle')).toBeNull();
    expect(within(preview).queryByRole('button')).toBeNull();
    // Превью показывает только изменяемый элемент (новый полигон), а не
    // чужой прямоугольник и не всю сцену; рамок выделения нет.
    expect(preview.querySelectorAll('[data-primitive-id]')).toHaveLength(1);
    const svg = within(preview).getByTestId('display-scene');
    expect(svg.getAttribute('viewBox')).not.toBe('0 0 960 640');
    expect(svg.getAttribute('viewBox')).toBe('176 16 448 448');
  });

  it('пустой результат показывает сообщение и data-empty', () => {
    render(
      createElement(BooleanPreview, {
        scene,
        kind: 'subtract',
        baseId: circle.id,
        selectedIds: [square.id, circle.id],
      }),
    );
    const preview = screen.getByTestId('boolean-preview-subtract');
    expect(preview).toHaveAttribute('data-empty', 'true');
    expect(preview).toHaveAttribute('data-base-id', circle.id);
    expect(
      within(preview).getByText('scenes.booleanPreviewEmpty'),
    ).toBeInTheDocument();
    expect(within(preview).queryByTestId('display-scene')).toBeNull();
  });

  it('пустота считается по новым полигонам, а не по чужим фигурам сцены', () => {
    const empty = computeBooleanResult(scene, 'subtract', circle.id, [
      square.id,
      circle.id,
    ]);
    expect(empty).not.toBeNull();
    // Чужой `extra` остаётся в записи, но новых полигонов нет.
    expect(empty!.primitives.length).toBeGreaterThan(0);
    expect(isEmptyBooleanResult(scene, empty)).toBe(true);

    const nonEmpty = computeBooleanResult(scene, 'subtract', square.id, [
      square.id,
      circle.id,
    ]);
    expect(isEmptyBooleanResult(scene, nonEmpty)).toBe(false);
    expect(isEmptyBooleanResult(scene, null)).toBe(true);
  });
});

describe('ScenePropertiesPanel: булевы операции с явной базой', () => {
  it('по умолчанию база — нижняя выбранная; оба превью показывают результат', () => {
    const onBoolean = vi.fn();
    render(
      createElement(
        ScenePropertiesPanel,
        panelProps({ value: selection(square.id, circle.id), onBoolean }),
      ),
    );

    expect(screen.getByText('scenes.booleanBase')).toBeInTheDocument();
    expect(screen.getByText('scenes.booleanBaseHint')).toBeInTheDocument();
    const options = screen.getAllByTestId('boolean-base-option');
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveAttribute('data-base-id', square.id);
    expect(options[0]).toHaveAttribute('aria-pressed', 'true');
    expect(options[0]).toHaveTextContent(
      '1. scenes.toolRect · scenes.roleFloor',
    );
    expect(options[1]).toHaveAttribute('data-base-id', circle.id);
    expect(options[1]).toHaveAttribute('aria-pressed', 'false');

    const merge = screen.getByTestId('boolean-preview-merge');
    expect(merge).not.toHaveAttribute('data-empty', 'true');
    expect(within(merge).getByTestId('display-scene')).toBeInTheDocument();

    const subtract = screen.getByTestId('boolean-preview-subtract');
    expect(subtract).toHaveAttribute('data-base-id', square.id);
    expect(subtract).not.toHaveAttribute('data-empty', 'true');
    // Квадрат минус круг: дырка рисуется evenodd-путём.
    expect(
      subtract.querySelector(
        '[data-primitive-kind="polygon"] path[fill-rule="evenodd"]',
      ),
    ).not.toBeNull();

    expect(screen.getByTestId('boolean-apply-merge')).toBeEnabled();
    expect(screen.getByTestId('boolean-apply-subtract')).toBeEnabled();
  });

  it('переключение базы меняет превью «Вычесть» и передаёт baseId в onBoolean', () => {
    const onBoolean = vi.fn();
    render(
      createElement(
        ScenePropertiesPanel,
        panelProps({ value: selection(square.id, circle.id), onBoolean }),
      ),
    );
    const options = screen.getAllByTestId('boolean-base-option');

    fireEvent.click(options[1]);
    expect(options[1]).toHaveAttribute('aria-pressed', 'true');
    expect(options[0]).toHaveAttribute('aria-pressed', 'false');

    const subtract = screen.getByTestId('boolean-preview-subtract');
    expect(subtract).toHaveAttribute('data-empty', 'true');
    expect(subtract).toHaveAttribute('data-base-id', circle.id);
    expect(
      within(subtract).getByText('scenes.booleanPreviewEmpty'),
    ).toBeInTheDocument();
    expect(within(subtract).queryByTestId('display-scene')).toBeNull();
    expect(screen.getByTestId('boolean-apply-subtract')).toBeDisabled();

    // Объединение от выбора базы не зависит и остаётся доступным.
    const merge = screen.getByTestId('boolean-preview-merge');
    expect(merge).not.toHaveAttribute('data-empty', 'true');
    expect(within(merge).getByTestId('display-scene')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('boolean-apply-merge'));
    expect(onBoolean).toHaveBeenLastCalledWith('merge', circle.id);

    // Клик по disabled-кнопке не применяет пустое вычитание.
    fireEvent.click(screen.getByTestId('boolean-apply-subtract'));
    expect(onBoolean).toHaveBeenCalledTimes(1);

    // Возвращаем квадрат базой: вычитание снова доступно и уходит с baseId.
    fireEvent.click(options[0]);
    const restored = screen.getByTestId('boolean-preview-subtract');
    expect(restored).toHaveAttribute('data-base-id', square.id);
    expect(restored).not.toHaveAttribute('data-empty', 'true');
    expect(within(restored).getByTestId('display-scene')).toBeInTheDocument();
    expect(screen.getByTestId('boolean-apply-subtract')).toBeEnabled();
    fireEvent.click(screen.getByTestId('boolean-apply-subtract'));
    expect(onBoolean).toHaveBeenLastCalledWith('subtract', square.id);
  });

  it('смена selection и сцены сбрасывает базу на нижнюю выбранную', () => {
    const { rerender } = render(
      createElement(
        ScenePropertiesPanel,
        panelProps({ value: selection(square.id, circle.id) }),
      ),
    );
    // Выбираем круг базой (не дефолт).
    fireEvent.click(screen.getAllByTestId('boolean-base-option')[1]);
    expect(screen.getAllByTestId('boolean-base-option')[1]).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Расширили выделение — ключ набора изменился, база снова нижняя (квадрат).
    rerender(
      createElement(
        ScenePropertiesPanel,
        panelProps({ value: selection(square.id, circle.id, extra.id) }),
      ),
    );
    let options = screen.getAllByTestId('boolean-base-option');
    expect(options).toHaveLength(3);
    expect(options[0]).toHaveAttribute('data-base-id', square.id);
    expect(options[0]).toHaveAttribute('aria-pressed', 'true');
    expect(options[1]).toHaveAttribute('aria-pressed', 'false');

    // Явно закрепляем квадрат базой, затем меняем сцену (порядок фигур другой,
    // id те же). Дефолт новой сцены — круг, он и должен стать базой.
    fireEvent.click(options[0]);
    rerender(
      createElement(
        ScenePropertiesPanel,
        panelProps({
          targetScene: reorderedScene,
          value: selection(square.id, circle.id, extra.id),
        }),
      ),
    );
    options = screen.getAllByTestId('boolean-base-option');
    expect(options[0]).toHaveAttribute('data-base-id', circle.id);
    expect(options[0]).toHaveAttribute('aria-pressed', 'true');
    expect(options[1]).toHaveAttribute('data-base-id', square.id);
    expect(options[1]).toHaveAttribute('aria-pressed', 'false');
    // Круг первым: вычитание из него квадрата пусто.
    expect(screen.getByTestId('boolean-preview-subtract')).toHaveAttribute(
      'data-empty',
      'true',
    );
  });

  it('readOnly отключает выбор базы и кнопки, но превью остаются', () => {
    render(
      createElement(
        ScenePropertiesPanel,
        panelProps({ value: selection(square.id, circle.id), readOnly: true }),
      ),
    );
    for (const option of screen.getAllByTestId('boolean-base-option')) {
      expect(option).toBeDisabled();
    }
    expect(screen.getByTestId('boolean-apply-merge')).toBeDisabled();
    expect(screen.getByTestId('boolean-apply-subtract')).toBeDisabled();
    expect(
      within(screen.getByTestId('boolean-preview-merge')).getByTestId(
        'display-scene',
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('boolean-preview-subtract')).getByTestId(
        'display-scene',
      ),
    ).toBeInTheDocument();
  });

  it('без двух замкнутых фигур остаются прежние disabled-кнопки и подсказка', () => {
    const line = makePolyline(
      [
        { x: 1, y: 1 },
        { x: 4, y: 4 },
      ],
      'wall',
    );
    const lineScene = makeTestScene({ primitives: [square, line] });
    render(
      createElement(
        ScenePropertiesPanel,
        panelProps({
          targetScene: lineScene,
          value: selection(square.id, line.id),
        }),
      ),
    );
    expect(screen.queryByTestId('boolean-base')).toBeNull();
    expect(screen.queryByTestId('boolean-preview-merge')).toBeNull();
    expect(screen.queryByTestId('boolean-preview-subtract')).toBeNull();
    expect(screen.getByTestId('boolean-apply-merge')).toBeDisabled();
    expect(screen.getByTestId('boolean-apply-subtract')).toBeDisabled();
    expect(screen.getByText('scenes.booleanHint')).toBeInTheDocument();
  });
});
