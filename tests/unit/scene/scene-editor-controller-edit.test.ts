// @vitest-environment jsdom
import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addPrimitive,
  applyNumericTransform,
  makeLabel,
  makeRect,
  moveVertexHandle,
  parseSceneValue,
  primitiveBounds,
  sceneWithinLimits,
  updatePolylineWidth,
  updateShapeDash,
  type ScenePrimitive,
} from '@/lib/scene';

import { saveFromEditor } from '@tests/support/scene-draft-editor';
import {
  getServer,
  makeTestScene,
  mockApi,
  putScene,
  rectIn,
  renderController,
  resetHarness,
  SCENE_A_ID,
  SCENE_B_ID,
  TEST_SCENE_GRID,
} from '@tests/support/scene-editor-harness';
import {
  STROKE_WIDTH_IDS as ID,
  STROKE_WIDTH_IDS_LIST as IDS,
  shapeById,
  shapeWidth,
  strokeWidthShapes,
} from '@tests/support/scene-stroke-width-fixtures';

const { toastMock, stableT } = vi.hoisted(() => ({
  toastMock: vi.fn(),
  stableT: (key: string) => key,
}));
const toastResult = { toast: toastMock, dismiss: vi.fn() };
const viewportFlags = { isSmallScreen: false, isTabletScreen: false };

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: stableT }),
}));
vi.mock('@/hooks/use-toast', () => ({
  useToast: () => toastResult,
}));
vi.mock('@/hooks/use-viewport-flags', () => ({
  useViewportFlags: () => viewportFlags,
}));

beforeEach(() => {
  resetHarness();
  toastMock.mockReset();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('роль на подписи', () => {
  it('смешанное выделение: роль меняется у фигуры, но не у label', async () => {
    const rect = makeRect(
      TEST_SCENE_GRID,
      { x: 2, y: 2 },
      { x: 4, y: 4 },
      'floor',
    )!;
    const label = makeLabel(TEST_SCENE_GRID, { x: 10, y: 3 }, 'Bridge');
    putScene(
      addPrimitive(
        addPrimitive(makeTestScene({ id: SCENE_A_ID, name: 'A' }), rect),
        label,
      ),
    );
    mockApi();
    const { result } = await renderController();
    act(() => {
      result.current.setSelection({
        kind: 'primitive',
        ids: [rect.id, label.id],
      });
    });
    act(() => {
      result.current.applySelectionRole('water');
    });
    const primitives = result.current.scene!.primitives;
    expect(primitives.find((item) => item.id === rect.id)).toMatchObject({
      role: 'water',
    });
    const labelAfter = primitives.find((item) => item.id === label.id)!;
    expect('role' in labelAfter).toBe(false);

    // Без `role` пунктир и его шаг не должны попадать в подпись.
    act(() => {
      result.current.mutate(
        updateShapeDash(result.current.scene!, label.id, true),
      );
    });
    const labelDashed = result.current.scene!.primitives.find(
      (item) => item.id === label.id,
    )!;
    expect('dash' in labelDashed).toBe(false);
    expect('dashSpacing' in labelDashed).toBe(false);
  });
});

describe('буфер обмена между сценами', () => {
  it('копия из 24×16 в 8×8 сдвигается внутрь сетки и остаётся валидной', async () => {
    putScene(
      rectIn(
        makeTestScene({ id: SCENE_A_ID, name: 'A' }),
        {
          x: 20,
          y: 2,
        },
        { x: 22, y: 4 },
      ),
    );
    putScene(
      makeTestScene({
        id: SCENE_B_ID,
        name: 'B',
        grid: { cols: 8, rows: 8, unit: 'ft', size: 5 },
      }),
    );
    mockApi();
    const { result } = await renderController();
    const rectId = result.current.scene!.primitives[0].id;
    act(() => {
      result.current.setSelection({ kind: 'primitive', ids: [rectId] });
    });
    act(() => {
      result.current.copySelection();
    });

    act(() => {
      result.current.openViewer(SCENE_B_ID);
    });
    await vi.waitFor(() => expect(result.current.scene?.id).toBe(SCENE_B_ID));
    act(() => {
      result.current.pasteClipboard();
    });
    const pasted = result.current.scene!.primitives;
    expect(pasted).toHaveLength(1);
    const bounds = primitiveBounds(pasted[0]);
    expect(bounds).toEqual({ x: 6, y: 2, w: 2, h: 2 });
    expect(() =>
      parseSceneValue(result.current.scene, null, false, {
        lenientGeometry: true,
      }),
    ).not.toThrow();
    expect(sceneWithinLimits(result.current.scene!)).toBe(true);
    expect(result.current.selection).toMatchObject({
      kind: 'primitive',
      ids: [pasted[0].id],
    });
  });

  it('контур шире сетки назначения не вставляется и не искажается', async () => {
    putScene(
      rectIn(
        makeTestScene({ id: SCENE_A_ID, name: 'A' }),
        {
          x: 2,
          y: 2,
        },
        { x: 11, y: 4 },
      ),
    );
    putScene(
      makeTestScene({
        id: SCENE_B_ID,
        name: 'B',
        grid: { cols: 8, rows: 8, unit: 'ft', size: 5 },
      }),
    );
    mockApi();
    const { result } = await renderController();
    const rectId = result.current.scene!.primitives[0].id;
    act(() => {
      result.current.setSelection({ kind: 'primitive', ids: [rectId] });
    });
    act(() => {
      result.current.copySelection();
    });
    act(() => {
      result.current.openViewer(SCENE_B_ID);
    });
    await vi.waitFor(() => expect(result.current.scene?.id).toBe(SCENE_B_ID));
    act(() => {
      result.current.pasteClipboard();
    });
    expect(result.current.scene?.primitives).toHaveLength(0);
    expect(toastMock).toHaveBeenLastCalledWith({
      variant: 'destructive',
      title: 'scenes.actionLimit',
    });
    expect(getServer().scenes[SCENE_A_ID].primitives).toHaveLength(1);
  });
});

/**
 * Толщина обводки/стен v11: инспектор зовёт `updatePolylineWidth` для
 * rect/ellipse/polygon/замкнутой arc; значение переживает undo/redo, PATCH,
 * правку вершин, resize/rotate (не масштабируется матрицей), копирование и
 * дублирование. Проверяем через контроллер — тот же путь, что у панели.
 */
describe('толщина обводки v11 в редакторе', () => {
  const DEFAULT_IDS: Set<string> = new Set(IDS);

  function widthScene(role: 'wall' | 'door' | 'floor' = 'wall'): void {
    putScene(
      makeTestScene({
        id: SCENE_A_ID,
        name: 'A',
        primitives: strokeWidthShapes(role),
      }),
    );
  }

  function widths(result: {
    current: { scene: { primitives: ScenePrimitive[] } | null };
  }): Array<number | undefined> {
    return result.current.scene!.primitives.map(shapeWidth);
  }

  it('правка толщины всех четырёх форм: undo/redo, шаг 0.05 и PATCH', async () => {
    widthScene();
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    for (const id of IDS) {
      act(() => {
        result.current.mutate(
          updatePolylineWidth(result.current.scene!, id, 1.22),
        );
      });
    }
    expect(result.current.undo).toHaveLength(4);
    expect(widths(result)).toEqual([1.2, 1.2, 1.2, 1.2]);

    // Один undo снимает толщину последней фигуры, redo возвращает.
    act(() => result.current.undoEdit());
    expect(widths(result)).toEqual([1.2, 1.2, 1.2, undefined]);
    act(() => result.current.redoEdit());
    expect(widths(result)).toEqual([1.2, 1.2, 1.2, 1.2]);

    await saveFromEditor(result);
    expect(patchCalls).toHaveLength(1);
    const saved = patchCalls[0].body.primitives as Array<{
      id: string;
      width?: number;
    }>;
    expect(saved.map((primitive) => primitive.width)).toEqual([
      1.2, 1.2, 1.2, 1.2,
    ]);
    expect(saved.map((primitive) => primitive.id)).toEqual([...IDS]);
  });

  it('вершины polygon и замкнутой arc: width сохраняется, strict-валидация проходит', async () => {
    widthScene();
    mockApi();
    const { result } = await renderController();
    act(() => {
      result.current.mutate(
        updatePolylineWidth(result.current.scene!, ID.polygon, 0.8),
      );
    });
    act(() => {
      result.current.mutate(
        updatePolylineWidth(result.current.scene!, ID.arc, 0.6),
      );
    });
    const movedPolygon = moveVertexHandle(
      result.current.scene!,
      ID.polygon,
      'poly:0:0',
      { x: 3, y: 8 },
    );
    expect(movedPolygon).not.toBe(result.current.scene);
    act(() => result.current.mutate(movedPolygon));
    const movedArc = moveVertexHandle(
      result.current.scene!,
      ID.arc,
      'arc:center',
      { x: 16, y: 10 },
    );
    expect(movedArc).not.toBe(result.current.scene);
    act(() => result.current.mutate(movedArc));

    expect(shapeById(result.current.scene!, ID.polygon)).toMatchObject({
      kind: 'polygon',
      width: 0.8,
      points: [
        { x: 3, y: 8 },
        { x: 6, y: 8 },
        { x: 6, y: 11 },
        { x: 2, y: 11 },
      ],
    });
    expect(shapeById(result.current.scene!, ID.arc)).toMatchObject({
      kind: 'arc',
      closed: true,
      cx: 16,
      cy: 10,
      width: 0.6,
    });
    expect(result.current.undo).toHaveLength(4);
    expect(() =>
      parseSceneValue(result.current.scene, null, false),
    ).not.toThrow();
  });

  it('resize/rotate: матрица меняет геометрию, но width не масштабируется', async () => {
    widthScene();
    mockApi();
    const { result } = await renderController();
    act(() => {
      result.current.mutate(
        updatePolylineWidth(result.current.scene!, ID.rect, 1.2),
      );
    });
    const selection = { kind: 'primitive' as const, ids: [ID.rect] };
    const rotated = applyNumericTransform(result.current.scene!, selection, {
      angle: 30,
      scaleX: 100,
      scaleY: 100,
      skewX: 0,
    });
    if (!rotated.ok) throw new Error('поворот не применился');
    act(() => result.current.mutate(rotated.scene));
    const afterRotate = shapeById(result.current.scene!, ID.rect);
    expect(afterRotate.matrix).toBeDefined();
    expect(afterRotate.width).toBe(1.2);

    const scaled = applyNumericTransform(result.current.scene!, selection, {
      angle: 30,
      scaleX: 150,
      scaleY: 80,
      skewX: 0,
    });
    if (!scaled.ok) throw new Error('масштаб не применился');
    act(() => result.current.mutate(scaled.scene));
    const afterScale = shapeById(result.current.scene!, ID.rect);
    expect(afterScale.width).toBe(1.2);
    // Размер в клетках вырос, а толщина осталась той же.
    expect(primitiveBounds(afterScale).w).toBeGreaterThan(4);
  });

  it('дублирование и копирование переносят width всех четырёх форм', async () => {
    widthScene();
    mockApi();
    const { result } = await renderController();
    for (const id of IDS) {
      act(() => {
        result.current.mutate(
          updatePolylineWidth(result.current.scene!, id, 1.2),
        );
      });
    }
    act(() => {
      result.current.setSelection({ kind: 'primitive', ids: [...IDS] });
    });
    act(() => result.current.duplicateSelection());
    expect(result.current.scene!.primitives).toHaveLength(8);
    expect(
      result.current.scene!.primitives.every(
        (primitive) => shapeWidth(primitive) === 1.2,
      ),
    ).toBe(true);

    // Выделение после дублирования — копии; copy/paste добавляет ещё четыре.
    act(() => result.current.copySelection());
    await act(async () => {
      await result.current.pasteClipboard();
    });
    expect(result.current.scene!.primitives).toHaveLength(12);
    const copied = result.current.scene!.primitives.filter(
      (primitive) => !DEFAULT_IDS.has(primitive.id),
    );
    expect(copied).toHaveLength(8);
    expect(copied.every((primitive) => shapeWidth(primitive) === 1.2)).toBe(
      true,
    );
  });
});
