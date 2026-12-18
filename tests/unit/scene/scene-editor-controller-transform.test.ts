// @vitest-environment jsdom
import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addPrimitive,
  makeRect,
  parseSceneValue,
  resetPrimitiveTransform,
  rotateTarget,
  transformTarget,
  type ScenePrimitive,
  type SceneRecord,
  type SceneSelection,
} from '@/lib/scene';

import {
  getServer,
  makeTestScene,
  mockApi,
  putScene,
  renderController,
  resetHarness,
  SCENE_A_ID,
  storedDraft,
  TEST_SCENE_GRID,
} from '@tests/support/scene-editor-harness';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * Контроллер редактора и трансформация: один `mutate` на жест/применение
 * даёт один шаг undo, undo/redo возвращают матрицу и локальную форму, сброс —
 * отдельный шаг, а `matrix` доезжает до черновика, PATCH и строгого разбора.
 */

const ROTATED_MATRIX = [0, 1, -1, 0, 7.5, -0.5];

function installRectScene(): { scene: SceneRecord; rectId: string } {
  const rect = makeRect(
    TEST_SCENE_GRID,
    { x: 2, y: 2 },
    { x: 6, y: 5 },
    'floor',
  )!;
  const scene = addPrimitive(
    makeTestScene({ id: SCENE_A_ID, name: 'A' }),
    rect,
  );
  putScene(scene);
  return { scene, rectId: rect.id };
}

const selectionOf = (id: string): SceneSelection => ({
  kind: 'primitive',
  ids: [id],
});

beforeEach(() => {
  resetHarness();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('контроллер: transform и undo/redo', () => {
  it('поворот — один шаг undo; undo/redo возвращают локальную форму и матрицу', async () => {
    mockApi();
    const { scene, rectId } = installRectScene();
    const { result } = await renderController();
    const rotated = rotateTarget(
      scene,
      transformTarget(scene, selectionOf(rectId))!,
      90,
    );
    expect(rotated).not.toBe(scene);

    act(() => result.current.mutate(rotated));
    expect(result.current.undo).toHaveLength(1);
    expect(result.current.scene?.primitives[0].matrix).toEqual(ROTATED_MATRIX);

    act(() => result.current.undoEdit());
    expect(result.current.scene?.primitives[0].matrix).toBeUndefined();
    expect(result.current.scene?.primitives[0]).toMatchObject({
      kind: 'rect',
      x: 2,
      y: 2,
      w: 4,
      h: 3,
    });
    expect(result.current.undo).toHaveLength(0);
    expect(result.current.redo).toHaveLength(1);

    act(() => result.current.redoEdit());
    expect(result.current.scene?.primitives[0].matrix).toEqual(ROTATED_MATRIX);
    expect(result.current.undo).toHaveLength(1);
    expect(result.current.redo).toHaveLength(0);
  });

  it('сброс трансформации — отдельный шаг undo, снимает только matrix', async () => {
    mockApi();
    const { scene, rectId } = installRectScene();
    const { result } = await renderController();
    const rotated = rotateTarget(
      scene,
      transformTarget(scene, selectionOf(rectId))!,
      90,
    );
    act(() => result.current.mutate(rotated));

    const reset = resetPrimitiveTransform(rotated, rectId);
    expect(reset).not.toBe(rotated);
    act(() => result.current.mutate(reset));
    expect(result.current.undo).toHaveLength(2);
    expect(result.current.scene?.primitives[0].matrix).toBeUndefined();

    act(() => result.current.undoEdit());
    // Откат сброса возвращает матрицу, откат поворота — локальную форму.
    expect(result.current.scene?.primitives[0].matrix).toEqual(ROTATED_MATRIX);
    act(() => result.current.undoEdit());
    expect(result.current.scene?.primitives[0].matrix).toBeUndefined();
    expect(result.current.redo).toHaveLength(2);
  });
});

describe('контроллер: сохранение и черновик с matrix', () => {
  it('PATCH и строгий разбор сохраняют matrix', async () => {
    const { patchCalls } = mockApi();
    const { scene, rectId } = installRectScene();
    const { result } = await renderController();
    const rotated = rotateTarget(
      scene,
      transformTarget(scene, selectionOf(rectId))!,
      90,
    );
    act(() => {
      result.current.mutate(rotated);
      result.current.setEditorOpen(true);
    });

    let saved = false;
    await act(async () => {
      saved = await result.current.saveNow();
    });
    expect(saved).toBe(true);
    expect(patchCalls).toHaveLength(1);
    const bodyPrimitives = patchCalls[0].body.primitives as ScenePrimitive[];
    expect(bodyPrimitives[0].matrix).toEqual(ROTATED_MATRIX);
    expect(result.current.scene?.primitives[0].matrix).toEqual(ROTATED_MATRIX);
    expect(result.current.saveController.dirty).toBe(false);

    // Сервер сохранил матрицу; строгий разбор v8 её принимает.
    const parsed = parseSceneValue(getServer().scenes[SCENE_A_ID], null, true);
    expect(parsed.primitives[0].matrix).toEqual(ROTATED_MATRIX);
  });

  it('размонтирование с несохранённой трансформацией пишет черновик с matrix', async () => {
    mockApi();
    const { scene, rectId } = installRectScene();
    const { result, unmount } = await renderController();
    const rotated = rotateTarget(
      scene,
      transformTarget(scene, selectionOf(rectId))!,
      90,
    );
    act(() => result.current.mutate(rotated));
    expect(result.current.saveController.dirty).toBe(true);

    unmount();
    const draft = storedDraft(SCENE_A_ID);
    expect(draft?.primitives[0].matrix).toEqual(ROTATED_MATRIX);
  });
});
