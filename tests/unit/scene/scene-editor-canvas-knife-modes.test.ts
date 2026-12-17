// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  KnifeWindowSize,
  SceneSelection,
} from '@/components/scene/scene-editor-types';
import { useSceneSelectionActions } from '@/components/scene/use-scene-selection-actions';
import {
  addPrimitive,
  isClosedPrimitive,
  makeLabel,
  makePolyline,
  makeRect,
  type KnifeMode,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

const { knife, toastMock } = vi.hoisted(() => ({
  knife: {
    isKnifeEligible: vi.fn(),
    crossed: vi.fn(),
    split: vi.fn(),
  },
  toastMock: vi.fn(),
}));

// Моки языка/тоста локальные: `@/`-импорты (use-scene-selection-actions)
// вычисляются раньше `@tests`-хелперов, поэтому общий support-модуль здесь
// не успел бы зарегистрировать vi.mock.
vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));
vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: toastMock, dismiss: vi.fn() }),
}));
vi.mock('@/lib/scene', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/scene')>();
  return {
    ...actual,
    isKnifeEligible: knife.isKnifeEligible,
    knifePrimitiveIdsCrossedBySegment: knife.crossed,
    splitClosedPrimitivesByLine: knife.split,
  };
});

/**
 * ─── LANDMARK: SCENE KNIFE MODES ──────────────────────────────────────────
 * Режимы ножа на уровне контроллера: `applyKnife` передаёт ядру выбранный
 * режим и ширину проёма, а цели выбирает по `isKnifeEligible` — в «Разрезать»
 * это замкнутые фигуры и любые стены, в «Окно» — стены и заливки (замкнутые
 * фигуры, кроме `door`). Неподходящие участники выделения (дверь, метка)
 * игнорируются; при пустом выделении берутся пересечённые отрезком. Ядро
 * замокано, чтобы отдельно проверить аргументы, выбор целей и тосты no-op;
 * отмена при геометрическом сбое — в `scene-editor-canvas-knife-failure`.
 */

const FLOOR: ScenePrimitive = {
  ...makeRect(TEST_SCENE_GRID, { x: 1, y: 1 }, { x: 3, y: 3 }, 'floor')!,
  id: 'sp_FLOOR00001',
};
const WALL: ScenePrimitive = {
  ...makePolyline(
    [
      { x: 4, y: 2 },
      { x: 4, y: 10 },
    ],
    'wall',
  ),
  id: 'sp_WALL000001',
};
const WALL_B: ScenePrimitive = {
  ...makePolyline(
    [
      { x: 8, y: 2 },
      { x: 8, y: 10 },
    ],
    'wall',
  ),
  id: 'sp_WALL000002',
};
const LABEL: ScenePrimitive = {
  ...makeLabel(TEST_SCENE_GRID, { x: 2, y: 2 }, 'Note'),
  id: 'sp_LABEL00001',
};
const DOOR: ScenePrimitive = {
  ...makeRect(TEST_SCENE_GRID, { x: 9, y: 2 }, { x: 12, y: 6 }, 'door')!,
  id: 'sp_DOOR000001',
};

const A: ScenePoint = { x: 1, y: 5 };
const B: ScenePoint = { x: 12, y: 5 };

function sceneWith(...primitives: ScenePrimitive[]): SceneRecord {
  let next = makeTestScene();
  for (const primitive of primitives) next = addPrimitive(next, primitive);
  return next;
}

function renderActions(
  scene: SceneRecord,
  selection: SceneSelection,
  options: { knifeMode?: KnifeMode; knifeWindowSize?: KnifeWindowSize } = {},
) {
  const setSelection = vi.fn();
  const mutate = vi.fn();
  const rendered = renderHook(() =>
    useSceneSelectionActions({
      scene,
      selection,
      setSelection,
      mutate,
      ...options,
    }),
  );
  return { ...rendered, setSelection, mutate };
}

beforeEach(() => {
  knife.isKnifeEligible.mockReset();
  knife.crossed.mockReset();
  knife.split.mockReset();
  toastMock.mockReset();
  // Семантика контракта: split — замкнутые фигуры и любые стены; window —
  // стены и заливки (замкнутые фигуры, кроме `door`); открытые не-стены,
  // двери и метки не режутся.
  knife.isKnifeEligible.mockImplementation(
    (primitive: ScenePrimitive, mode?: KnifeMode) => {
      if (primitive.kind === 'label') return false;
      if (primitive.role === 'wall') return true;
      const closed = isClosedPrimitive(primitive);
      if (mode === 'window') return primitive.role !== 'door' && closed;
      return closed;
    },
  );
  knife.crossed.mockReturnValue([]);
  knife.split.mockImplementation(
    (source: SceneRecord, ids: string[], _a: ScenePoint, _b: ScenePoint) => ({
      scene: {
        ...source,
        primitives: source.primitives.filter(
          (primitive) => !ids.includes(primitive.id),
        ),
      },
      createdIds: ids.map((id) => `${id}_part`),
      cutIds: ids,
    }),
  );
});

afterEach(() => {
  cleanup();
});

describe('нож: режим split', () => {
  it('выбранная замкнутая фигура режется с опциями по умолчанию, пересечённые не ищутся', () => {
    const scene = sceneWith(FLOOR, WALL);
    const { result, setSelection, mutate } = renderActions(scene, {
      kind: 'primitive',
      ids: [FLOOR.id],
    });
    act(() => result.current.applyKnife(A, B));
    expect(knife.isKnifeEligible).toHaveBeenCalledWith(FLOOR, 'split');
    expect(knife.crossed).not.toHaveBeenCalled();
    expect(knife.split).toHaveBeenCalledWith(scene, [FLOOR.id], A, B, {
      mode: 'split',
      windowSize: 1,
    });
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(setSelection).toHaveBeenCalledWith({
      kind: 'primitive',
      ids: [`${FLOOR.id}_part`],
    });
  });

  it('выбранная открытая стена тоже цель: режутся все подходящие участники', () => {
    const scene = sceneWith(FLOOR, WALL, WALL_B);
    const { result, setSelection } = renderActions(scene, {
      kind: 'primitive',
      ids: [WALL.id, WALL_B.id],
    });
    act(() => result.current.applyKnife(A, B));
    expect(knife.crossed).not.toHaveBeenCalled();
    expect(knife.split).toHaveBeenCalledWith(
      scene,
      [WALL.id, WALL_B.id],
      A,
      B,
      { mode: 'split', windowSize: 1 },
    );
    expect(setSelection).toHaveBeenCalledWith({
      kind: 'primitive',
      ids: [`${WALL.id}_part`, `${WALL_B.id}_part`],
    });
  });

  it('без подходящих целей в выделении берутся пересечённые отрезком', () => {
    const scene = sceneWith(FLOOR, WALL);
    knife.crossed.mockReturnValue([WALL.id]);
    const { result } = renderActions(scene, {
      kind: 'token',
      id: 'tk_NONE000001',
    });
    act(() => result.current.applyKnife(A, B));
    expect(knife.crossed).toHaveBeenCalledWith(scene, A, B, {
      mode: 'split',
    });
    expect(knife.split).toHaveBeenCalledWith(scene, [WALL.id], A, B, {
      mode: 'split',
      windowSize: 1,
    });
  });

  it('неподходящая выбранная метка не блокирует пересечённую стену', () => {
    const scene = sceneWith(LABEL, WALL);
    knife.crossed.mockReturnValue([WALL.id]);
    const { result } = renderActions(scene, {
      kind: 'primitive',
      ids: [LABEL.id],
    });
    act(() => result.current.applyKnife(A, B));
    expect(knife.isKnifeEligible).toHaveBeenCalledWith(LABEL, 'split');
    expect(knife.crossed).toHaveBeenCalledWith(scene, A, B, {
      mode: 'split',
    });
    expect(knife.split).toHaveBeenCalledWith(scene, [WALL.id], A, B, {
      mode: 'split',
      windowSize: 1,
    });
  });

  it('null от ядра даёт тост knifeNothing и не меняет сцену', () => {
    const scene = sceneWith(WALL);
    knife.crossed.mockReturnValue([WALL.id]);
    knife.split.mockReturnValue(null);
    const { result, setSelection, mutate } = renderActions(scene, null);
    act(() => result.current.applyKnife(A, B));
    expect(toastMock).toHaveBeenCalledWith({ title: 'scenes.knifeNothing' });
    expect(mutate).not.toHaveBeenCalled();
    expect(setSelection).not.toHaveBeenCalled();
  });
});

describe('нож: режим window', () => {
  it('выбранная стена режется с mode=window и выбранной шириной проёма', () => {
    const scene = sceneWith(FLOOR, WALL);
    const { result, setSelection } = renderActions(
      scene,
      { kind: 'primitive', ids: [WALL.id] },
      { knifeMode: 'window', knifeWindowSize: 2 },
    );
    act(() => result.current.applyKnife(A, B));
    expect(knife.isKnifeEligible).toHaveBeenCalledWith(WALL, 'window');
    expect(knife.crossed).not.toHaveBeenCalled();
    expect(knife.split).toHaveBeenCalledWith(scene, [WALL.id], A, B, {
      mode: 'window',
      windowSize: 2,
    });
    expect(setSelection).toHaveBeenCalledWith({
      kind: 'primitive',
      ids: [`${WALL.id}_part`],
    });
  });

  it('выбранная заливка (пол) режется щелью: пересечённые не ищутся', () => {
    const scene = sceneWith(FLOOR, WALL);
    knife.crossed.mockReturnValue([WALL.id]);
    const { result } = renderActions(
      scene,
      { kind: 'primitive', ids: [FLOOR.id] },
      { knifeMode: 'window', knifeWindowSize: 3 },
    );
    act(() => result.current.applyKnife(A, B));
    expect(knife.isKnifeEligible).toHaveBeenCalledWith(FLOOR, 'window');
    expect(knife.crossed).not.toHaveBeenCalled();
    expect(knife.split).toHaveBeenCalledWith(scene, [FLOOR.id], A, B, {
      mode: 'window',
      windowSize: 3,
    });
  });

  it('при выбранных стене и заливке режутся обе цели', () => {
    const scene = sceneWith(FLOOR, WALL, WALL_B);
    const { result } = renderActions(
      scene,
      { kind: 'primitive', ids: [FLOOR.id, WALL.id] },
      { knifeMode: 'window', knifeWindowSize: 1 },
    );
    act(() => result.current.applyKnife(A, B));
    expect(knife.crossed).not.toHaveBeenCalled();
    expect(knife.split).toHaveBeenCalledWith(scene, [FLOOR.id, WALL.id], A, B, {
      mode: 'window',
      windowSize: 1,
    });
  });

  it('дверь не цель «Окна»: берутся пересечённые отрезком стены', () => {
    const scene = sceneWith(DOOR, WALL);
    knife.crossed.mockReturnValue([WALL.id]);
    const { result } = renderActions(
      scene,
      { kind: 'primitive', ids: [DOOR.id] },
      { knifeMode: 'window', knifeWindowSize: 2 },
    );
    act(() => result.current.applyKnife(A, B));
    expect(knife.isKnifeEligible).toHaveBeenCalledWith(DOOR, 'window');
    expect(knife.crossed).toHaveBeenCalledWith(scene, A, B, {
      mode: 'window',
    });
    expect(knife.split).toHaveBeenCalledWith(scene, [WALL.id], A, B, {
      mode: 'window',
      windowSize: 2,
    });
  });

  it('без выделения проём ищется по пересечённым стенам', () => {
    const scene = sceneWith(FLOOR, WALL, WALL_B);
    knife.crossed.mockReturnValue([WALL.id]);
    const { result } = renderActions(scene, null, {
      knifeMode: 'window',
      knifeWindowSize: 2,
    });
    act(() => result.current.applyKnife(A, B));
    expect(knife.crossed).toHaveBeenCalledWith(scene, A, B, {
      mode: 'window',
    });
    expect(knife.split).toHaveBeenCalledWith(scene, [WALL.id], A, B, {
      mode: 'window',
      windowSize: 2,
    });
  });

  it('стена не пересечена: null от ядра даёт тост и не мутирует сцену', () => {
    const scene = sceneWith(WALL);
    knife.split.mockReturnValue(null);
    const { result, setSelection, mutate } = renderActions(scene, null, {
      knifeMode: 'window',
      knifeWindowSize: 1,
    });
    act(() => result.current.applyKnife(A, B));
    expect(toastMock).toHaveBeenCalledWith({ title: 'scenes.knifeNothing' });
    expect(mutate).not.toHaveBeenCalled();
    expect(setSelection).not.toHaveBeenCalled();
  });

  it('пустой createdIds снимает выделение, а не оставляет его пустым', () => {
    const scene = sceneWith(WALL);
    knife.crossed.mockReturnValue([WALL.id]);
    knife.split.mockReturnValue({
      scene: sceneWith(),
      createdIds: [],
      cutIds: [WALL.id],
    });
    const { result, setSelection, mutate } = renderActions(scene, null, {
      knifeMode: 'window',
      knifeWindowSize: 1,
    });
    act(() => result.current.applyKnife(A, B));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(setSelection).toHaveBeenCalledWith(null);
  });

  it('failure: geometry даёт тост knifeGeometryFailed, сцена и выделение не меняются', () => {
    const scene = sceneWith(FLOOR);
    knife.split.mockReturnValue({
      scene,
      createdIds: [],
      cutIds: [],
      failure: 'geometry',
    });
    const { result, setSelection, mutate } = renderActions(
      scene,
      { kind: 'primitive', ids: [FLOOR.id] },
      { knifeMode: 'window', knifeWindowSize: 2 },
    );
    act(() => result.current.applyKnife(A, B));
    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'scenes.knifeGeometryFailed',
    });
    // Это не no-op: тост «ничего не пересечено» не показывается.
    expect(toastMock).not.toHaveBeenCalledWith({
      title: 'scenes.knifeNothing',
    });
    expect(mutate).not.toHaveBeenCalled();
    expect(setSelection).not.toHaveBeenCalled();
  });
});
