// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SceneCanvas } from '@/components/scene/scene-canvas';
import {
  handleToleranceFor,
  hitTransformHandle,
  resizeHandleList,
  transformOverlayFor,
} from '@/components/scene/scene-canvas-handles';
import type { SceneSelection } from '@/components/scene/scene-editor-types';
import { addToken, makeToken, type SceneRecord } from '@/lib/scene';

import { TEST_SCENE_GRID } from '@tests/support/scene-fixtures';
import {
  frameFor,
  renderTransformCanvas,
  stubTransformCanvas,
} from '@tests/support/scene-transform-canvas';
import { A, B, C, rect, sceneWith, select } from '@tests/support/transform-ops';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE CANVAS TRANSFORM OVERLAY ─────────────────────────────
 * Рамка и ручки в DOM и чистый гейтинг: ориентированная рамка одиночной
 * фигуры, мировой AABB группы, 4 угла с `data-corner`, ручка поворота с
 * подписью, индикатор угла только во время поворота. Ручки есть только в
 * «Выборе» и только у одиночной фигуры вне группы либо у полной группы.
 */

const GROUP_ID = 'grp_AAAAAAAAAA';

function groupedScene(): SceneRecord {
  return sceneWith(
    rect(A, 2, 2, 2, 2),
    { ...rect(B, 6, 2, 2, 2), groupId: GROUP_ID },
    { ...rect(C, 8, 2, 2, 2), groupId: GROUP_ID },
  );
}

beforeEach(() => {
  stubTransformCanvas();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('hitTransformHandle: попадание в ручки', () => {
  it('углы и поворот: точное попадание, допуск мыши и тача', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 4));
    const frame = frameFor(scene, select(A));
    expect(hitTransformHandle(frame, { x: 2, y: 2 })).toBe('nw');
    expect(hitTransformHandle(frame, { x: 6, y: 2 })).toBe('ne');
    expect(hitTransformHandle(frame, { x: 6, y: 6 })).toBe('se');
    expect(hitTransformHandle(frame, { x: 2, y: 6 })).toBe('sw');
    expect(hitTransformHandle(frame, { x: 4, y: 1.4 })).toBe('rotate');
    // Чуть мимо ручки поворота — всё ещё поворот.
    expect(hitTransformHandle(frame, { x: 4.3, y: 1.6 })).toBe('rotate');
    // 0.5 клетки от угла — за допуском мыши (0.45), но в зоне тача/пера (0.6).
    expect(hitTransformHandle(frame, { x: 2.5, y: 2 })).toBeNull();
    expect(handleToleranceFor('mouse')).toBe(0.45);
    expect(handleToleranceFor('touch')).toBe(0.6);
    expect(handleToleranceFor('pen')).toBe(0.6);
    expect(
      hitTransformHandle(frame, { x: 2.55, y: 2 }, handleToleranceFor('touch')),
    ).toBe('nw');
    expect(
      hitTransformHandle(frame, { x: 2.55, y: 2 }, handleToleranceFor('mouse')),
    ).toBeNull();
  });

  it('поворот приоритетнее угла, когда ручка поворота рядом с углом', () => {
    const frame = {
      kind: 'single' as const,
      corners: {
        nw: { x: 1, y: 1 },
        ne: { x: 3, y: 1 },
        se: { x: 3, y: 3 },
        sw: { x: 1, y: 3 },
      },
      rotateHandle: { x: 1.25, y: 1.15 },
      center: { x: 2, y: 2 },
    };
    // Точка в 0.35 от угла nw и в 0.18 от поворота: обе в допуске.
    expect(hitTransformHandle(frame, { x: 1.15, y: 1.1 })).toBe('rotate');
    expect(resizeHandleList(frame).map((item) => item.corner)).toEqual([
      'nw',
      'ne',
      'se',
      'sw',
    ]);
    expect(resizeHandleList(frame)[2].point).toEqual({ x: 3, y: 3 });
  });
});

describe('transformOverlayFor: где ручки есть, а где нет', () => {
  it('одиночная фигура и полная группа получают цель; рамка/ids согласованы', () => {
    const scene = groupedScene();
    const single = transformOverlayFor(scene, select(A), { tool: 'select' });
    expect(single?.target.kind).toBe('single');
    expect(single?.ids).toEqual([A]);
    expect(single?.frame.kind).toBe('single');
    expect(single?.frame.corners.nw).toEqual({ x: 2, y: 2 });

    const group = transformOverlayFor(scene, select(B, C), { tool: 'select' });
    expect(group?.target.kind).toBe('group');
    expect(group?.ids).toEqual([B, C]);
    expect(group?.frame.kind).toBe('group');
    // Мировой AABB группы: x 6…10, y 2…4, ручка поворота над верхом.
    expect(group?.frame.corners).toEqual({
      nw: { x: 6, y: 2 },
      ne: { x: 10, y: 2 },
      se: { x: 10, y: 4 },
      sw: { x: 6, y: 4 },
    });
    expect(group?.frame.rotateHandle).toEqual({ x: 8, y: 1.4 });
  });

  it('участник группы, множество, смешанное, readOnly и не-«Выбор» — без ручек', () => {
    const scene = addToken(
      groupedScene(),
      makeToken(
        TEST_SCENE_GRID,
        { x: 12, y: 12 },
        { label: 'Mira', kind: 'pc' },
      ),
    );
    const tokenId = scene.tokens[0].id;
    expect(
      transformOverlayFor(scene, select(B), { tool: 'select' }),
    ).toBeNull();
    expect(
      transformOverlayFor(scene, select(A, B), { tool: 'select' }),
    ).toBeNull();
    expect(
      transformOverlayFor(scene, select(B, C, A), { tool: 'select' }),
    ).toBeNull();
    expect(
      transformOverlayFor(
        scene,
        { kind: 'mixed', primitiveIds: [A], tokenIds: [tokenId] },
        { tool: 'select' },
      ),
    ).toBeNull();
    expect(
      transformOverlayFor(
        scene,
        { kind: 'token', id: tokenId },
        { tool: 'select' },
      ),
    ).toBeNull();
    expect(transformOverlayFor(scene, null, { tool: 'select' })).toBeNull();
    expect(
      transformOverlayFor(scene, select(A), { tool: 'select', readOnly: true }),
    ).toBeNull();
    expect(
      transformOverlayFor(scene, select(A), { tool: 'select', runMode: true }),
    ).toBeNull();
    for (const tool of ['hand', 'marquee', 'knife', 'rect'] as const) {
      expect(transformOverlayFor(scene, select(A), { tool })).toBeNull();
    }
  });
});

describe('SceneCanvas: оверлей трансформации', () => {
  it('одиночная фигура в «Выборе»: ориентированная рамка, 4 угла и поворот', () => {
    const scene = sceneWith(rect(A, 2, 2, 2, 2));
    renderTransformCanvas(scene, { selection: select(A) });
    expect(screen.queryAllByTestId('primitive-selection')).toHaveLength(0);
    const frame = screen.getByTestId('scene-transform-frame');
    expect(frame.getAttribute('points')).toBe('80,80 160,80 160,160 80,160');
    const handles = screen.getAllByTestId('scene-resize-handle');
    expect(handles).toHaveLength(4);
    expect(handles.map((handle) => handle.getAttribute('data-corner'))).toEqual(
      ['nw', 'ne', 'se', 'sw'],
    );
    const rotate = screen.getByTestId('scene-rotate-handle');
    expect(rotate.getAttribute('aria-label')).toBe('scenes.rotateHandle');
    const circle = rotate.querySelector('circle')!;
    expect(Number(circle.getAttribute('cx'))).toBe(120);
    expect(Number(circle.getAttribute('cy'))).toBe(56);
    expect(screen.queryByTestId('scene-transform-angle')).toBeNull();
  });

  it('у участника группы, множества и смешанного выделения ручек нет', () => {
    const base = addToken(
      groupedScene(),
      makeToken(
        TEST_SCENE_GRID,
        { x: 12, y: 12 },
        { label: 'Mira', kind: 'pc' },
      ),
    );
    const tokenId = base.tokens[0].id;
    const cases: { selection: SceneSelection; selections: number }[] = [
      { selection: select(B), selections: 1 },
      { selection: select(A, B), selections: 2 },
      {
        selection: { kind: 'mixed', primitiveIds: [A], tokenIds: [tokenId] },
        selections: 1,
      },
    ];
    for (const item of cases) {
      renderTransformCanvas(base, { selection: item.selection });
      expect(screen.queryAllByTestId('scene-transform-frame')).toHaveLength(0);
      expect(screen.queryAllByTestId('scene-resize-handle')).toHaveLength(0);
      expect(screen.queryAllByTestId('scene-rotate-handle')).toHaveLength(0);
      expect(screen.getAllByTestId('primitive-selection')).toHaveLength(
        item.selections,
      );
      cleanup();
    }
  });

  it('readOnly и инструменты кроме «Выбора» оставляют прежнюю рамку без ручек', () => {
    const scene = sceneWith(rect(A, 2, 2, 2, 2));
    const variants: Partial<Parameters<typeof SceneCanvas>[0]>[] = [
      { readOnly: true },
      { tool: 'hand' },
      { tool: 'marquee' },
      { tool: 'knife' },
    ];
    for (const overrides of variants) {
      renderTransformCanvas(scene, { selection: select(A), ...overrides });
      expect(screen.queryAllByTestId('scene-transform-frame')).toHaveLength(0);
      expect(screen.queryAllByTestId('scene-resize-handle')).toHaveLength(0);
      expect(screen.getAllByTestId('primitive-selection')).toHaveLength(1);
      cleanup();
    }
  });
});
