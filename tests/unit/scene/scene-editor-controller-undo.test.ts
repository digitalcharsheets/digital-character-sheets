// @vitest-environment jsdom
import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addPrimitive,
  addVertexAt,
  deleteVertexHandle,
  makeRect,
  moveVertexHandle,
  nudgeVertexHandle,
  parseSceneValue,
  setPathArcFlags,
  updateWallMode,
  type ScenePrimitive,
} from '@/lib/scene';

import {
  arcPrimitive,
  pathPrimitive,
  polygonPrimitive,
} from '@tests/support/scene-affine-fixtures';
import {
  getServer,
  makeTestScene,
  mockApi,
  putScene,
  renderController,
  resetHarness,
  SCENE_A_ID,
  TEST_SCENE_GRID,
} from '@tests/support/scene-editor-harness';

const { toastMock, stableT } = vi.hoisted(() => ({
  toastMock: vi.fn(),
  // Стабильная ссылка: в приложении t меняется только вместе с провайдером
  // языка, а новый t на каждый рендер перезапускал бы loadScene.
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

describe('StrictMode: undo/redo', () => {
  it('одна мутация добавляет один шаг undo, undo/redo не дублируются', async () => {
    mockApi();
    const { result } = await renderController();
    const edited = addPrimitive(
      getServer().scenes[SCENE_A_ID],
      makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 4, y: 4 }, 'floor')!,
    );

    act(() => {
      result.current.mutate(edited);
    });
    expect(result.current.undo).toHaveLength(1);
    expect(result.current.scene?.primitives).toHaveLength(1);

    act(() => {
      result.current.undoEdit();
    });
    expect(result.current.scene?.primitives).toHaveLength(0);
    expect(result.current.undo).toHaveLength(0);
    expect(result.current.redo).toHaveLength(1);

    act(() => {
      result.current.redoEdit();
    });
    expect(result.current.scene?.primitives).toHaveLength(1);
    expect(result.current.redo).toHaveLength(0);
    expect(result.current.undo).toHaveLength(1);
  });

  it('несколько мутаций подряд ставят по одному шагу каждая', async () => {
    mockApi();
    const { result } = await renderController();
    const base = getServer().scenes[SCENE_A_ID];
    const first = addPrimitive(
      base,
      makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 4, y: 4 }, 'floor')!,
    );
    const second = addPrimitive(
      first,
      makeRect(TEST_SCENE_GRID, { x: 6, y: 6 }, { x: 8, y: 8 }, 'floor')!,
    );

    act(() => {
      result.current.mutate(first);
    });
    act(() => {
      result.current.mutate(second);
    });
    expect(result.current.undo).toHaveLength(2);
    expect(result.current.scene?.primitives).toHaveLength(2);

    act(() => {
      result.current.undoEdit();
    });
    expect(result.current.scene?.primitives).toHaveLength(1);
    expect(result.current.undo).toHaveLength(1);
    expect(result.current.redo).toHaveLength(1);

    act(() => {
      result.current.undoEdit();
    });
    expect(result.current.scene?.primitives).toHaveLength(0);
    expect(result.current.redo).toHaveLength(2);
  });

  it('undo после разрезки/замены примитивов убирает из выделения исчезнувшие id', async () => {
    mockApi();
    const { result } = await renderController();
    const rect = makeRect(
      TEST_SCENE_GRID,
      { x: 2, y: 2 },
      { x: 4, y: 4 },
      'floor',
    )!;
    const withRect = addPrimitive(
      makeTestScene({ id: SCENE_A_ID, name: 'A' }),
      rect,
    );
    act(() => result.current.mutate(withRect));
    // Имитация ножа: прямоугольник заменён двумя новыми частями, они выбраны.
    const cut = {
      ...withRect,
      primitives: [
        { ...rect, id: 'sp_BBBBBBBBBB' },
        { ...rect, id: 'sp_CCCCCCCCCC' },
      ],
    };
    act(() => {
      result.current.mutate(cut);
      result.current.setSelection({
        kind: 'primitive',
        ids: ['sp_BBBBBBBBBB', 'sp_CCCCCCCCCC'],
      });
    });
    act(() => result.current.undoEdit());
    expect(result.current.scene?.primitives).toHaveLength(1);
    expect(result.current.selection).toBeNull();
  });

  it('undo сохраняет выделение, если его объекты остались в снимке', async () => {
    mockApi();
    const { result } = await renderController();
    const rect = makeRect(
      TEST_SCENE_GRID,
      { x: 2, y: 2 },
      { x: 4, y: 4 },
      'floor',
    )!;
    const first = addPrimitive(
      makeTestScene({ id: SCENE_A_ID, name: 'A' }),
      rect,
    );
    const second = addPrimitive(
      first,
      makeRect(TEST_SCENE_GRID, { x: 6, y: 6 }, { x: 8, y: 8 }, 'floor')!,
    );
    act(() => {
      result.current.mutate(first);
      result.current.setSelection({ kind: 'primitive', ids: [rect.id] });
    });
    const selected = result.current.selection;
    act(() => result.current.mutate(second));
    act(() => result.current.undoEdit());
    expect(result.current.selection).toBe(selected);
    act(() => result.current.redoEdit());
    expect(result.current.selection).toBe(selected);
  });

  it('после undo и новой правки redo очищается', async () => {
    mockApi();
    const { result } = await renderController();
    const base = makeTestScene({ id: SCENE_A_ID, name: 'A' });
    const first = addPrimitive(
      base,
      makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 4, y: 4 }, 'floor')!,
    );
    const other = addPrimitive(
      base,
      makeRect(TEST_SCENE_GRID, { x: 6, y: 6 }, { x: 8, y: 8 }, 'floor')!,
    );

    act(() => {
      result.current.mutate(first);
    });
    act(() => {
      result.current.undoEdit();
    });
    expect(result.current.redo).toHaveLength(1);
    act(() => {
      result.current.mutate(other);
    });
    expect(result.current.redo).toHaveLength(0);
    expect(result.current.undo).toHaveLength(1);
  });
});

describe('vertex editing: один шаг undo на действие', () => {
  const PID = 'sp_VERTEX0001';

  function polygonScene() {
    return addPrimitive(
      makeTestScene({ id: SCENE_A_ID, name: 'A' }),
      polygonPrimitive({ id: PID, holes: [] }),
    );
  }

  function pointsOf(result: {
    current: { scene: { primitives: ScenePrimitive[] } | null };
  }): { x: number; y: number }[] {
    const shape = result.current.scene!.primitives[0];
    if (shape.kind !== 'polygon') throw new Error('polygon');
    return shape.points;
  }

  it('drag/add/delete/nudge: каждый mutate — один undo; no-op даёт ту же ссылку', async () => {
    putScene(polygonScene());
    mockApi();
    const { result } = await renderController();
    const start = result.current.scene!;

    // Перенос вершины (итог drag): один mutate — один шаг undo.
    const moved = moveVertexHandle(start, PID, 'poly:0:0', { x: 4, y: 2 });
    expect(moved).not.toBe(start);
    act(() => result.current.mutate(moved));
    expect(result.current.undo).toHaveLength(1);
    expect(pointsOf(result)[0]).toEqual({ x: 4, y: 2 });
    expect(result.current.saveController.dirty).toBe(true);

    // Повтор в ту же точку — no-op (та же ссылка): UI не зовёт mutate.
    const current = result.current.scene!;
    expect(moveVertexHandle(current, PID, 'poly:0:0', { x: 4, y: 2 })).toBe(
      current,
    );

    // Добавление, удаление и сдвиг стрелками — ещё по одному шагу.
    const added = addVertexAt(current, PID, { x: 5, y: 2 });
    expect(added).not.toBe(current);
    act(() => result.current.mutate(added));
    expect(result.current.undo).toHaveLength(2);
    expect(pointsOf(result)).toHaveLength(5);

    const deleted = deleteVertexHandle(result.current.scene!, PID, 'poly:0:1');
    expect(deleted).not.toBe(result.current.scene);
    act(() => result.current.mutate(deleted));
    expect(result.current.undo).toHaveLength(3);
    expect(pointsOf(result)).toHaveLength(4);

    const nudged = nudgeVertexHandle(
      result.current.scene!,
      PID,
      'poly:0:0',
      0.5,
      0,
    );
    expect(nudged).not.toBe(result.current.scene);
    act(() => result.current.mutate(nudged));
    expect(result.current.undo).toHaveLength(4);
    expect(pointsOf(result)[0]).toEqual({ x: 4.5, y: 2 });

    // Undo откатывает ровно одно действие (сдвиг), затем удаление.
    act(() => result.current.undoEdit());
    expect(pointsOf(result)[0]).toEqual({ x: 4, y: 2 });
    expect(pointsOf(result)).toHaveLength(4);
    act(() => result.current.undoEdit());
    expect(pointsOf(result)).toHaveLength(5);
    act(() => result.current.redoEdit());
    expect(pointsOf(result)).toHaveLength(4);
    expect(result.current.redo).toHaveLength(1);
  });

  it('path A и arc: флаг/удаление — один шаг; сохранение проходит strict', async () => {
    const arcPath = addPrimitive(
      makeTestScene({ id: SCENE_A_ID, name: 'A' }),
      pathPrimitive({
        id: PID,
        contours: [
          {
            closed: false,
            start: { x: 2, y: 6 },
            segments: [
              { type: 'L', x: 8, y: 6 },
              {
                type: 'A',
                rx: 3,
                ry: 2,
                rotation: 0,
                largeArc: false,
                sweep: true,
                x: 11,
                y: 6,
              },
            ],
          },
        ],
      }),
    );
    putScene(arcPath);
    const { patchCalls } = mockApi();
    const { result } = await renderController();

    const toggled = setPathArcFlags(result.current.scene!, PID, 0, 1, {
      largeArc: true,
    });
    expect(toggled).not.toBe(result.current.scene);
    act(() => result.current.mutate(toggled));
    expect(result.current.undo).toHaveLength(1);
    const shape = result.current.scene!.primitives[0];
    if (shape.kind !== 'path') throw new Error('path');
    const segment = shape.contours[0].segments[1];
    if (segment.type !== 'A') throw new Error('A');
    expect(segment.largeArc).toBe(true);

    // A-сегмент проходит строгий разбор сервера и уходит в PATCH.
    let saved = false;
    await act(async () => {
      saved = await result.current.saveNow();
    });
    expect(saved).toBe(true);
    expect(patchCalls).toHaveLength(1);
    const body = patchCalls[0].body.primitives as ScenePrimitive[];
    expect(body[0]).toMatchObject({
      kind: 'path',
      contours: [{ segments: [{ type: 'L' }, { type: 'A', largeArc: true }] }],
    });
    expect(() =>
      parseSceneValue(getServer().scenes[SCENE_A_ID], null, true),
    ).not.toThrow();

    // Undo возвращает флаг; тот же флаг повторно — no-op.
    act(() => result.current.undoEdit());
    const restored = result.current.scene!.primitives[0];
    if (restored.kind !== 'path') throw new Error('path');
    const restoredSegment = restored.contours[0].segments[1];
    if (restoredSegment.type !== 'A') throw new Error('A');
    expect(restoredSegment.largeArc).toBe(false);
    expect(
      setPathArcFlags(result.current.scene!, PID, 0, 1, { largeArc: false }),
    ).toBe(result.current.scene);

    // У arc удалять нечего: ops возвращает тот же scene, шага undo нет.
    const arc = sceneWithArc();
    const noop = deleteVertexHandle(arc, 'sp_ARC0000001', 'arc:center');
    expect(noop).toBe(arc);
  });

  function sceneWithArc() {
    return addPrimitive(
      makeTestScene({ id: SCENE_A_ID, name: 'A' }),
      arcPrimitive({ id: 'sp_ARC0000001' }),
    );
  }
});

describe('StrictMode: undo/redo режима стены', () => {
  it('смена wallMode входит в undo/redo одним шагом', async () => {
    mockApi();
    const { result } = await renderController();
    const wall = {
      ...makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 4, y: 4 }, 'wall')!,
      wallMode: 'line' as const,
    };
    const withWall = addPrimitive(getServer().scenes[SCENE_A_ID], wall);
    const area = updateWallMode(withWall, wall.id, 'area');
    act(() => result.current.mutate(withWall));
    act(() => result.current.mutate(area));
    act(() => result.current.undoEdit());
    expect(result.current.scene?.primitives[0]).toMatchObject({
      wallMode: 'line',
    });
    act(() => result.current.redoEdit());
    expect(result.current.scene?.primitives[0]).toMatchObject({
      wallMode: 'area',
    });
  });
});
