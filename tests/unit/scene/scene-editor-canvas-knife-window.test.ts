// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addPrimitive,
  makePolyline,
  makeRect,
  type SceneRecord,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';
import {
  knifePointerDrag as pointerDrag,
  renderKnife,
  stubKnifeCanvas,
} from '@tests/support/scene-knife-harness';

const { toastMock } = vi.hoisted(() => ({ toastMock: vi.fn() }));
vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));
vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: toastMock, dismiss: vi.fn() }),
}));

/**
 * ─── LANDMARK: SCENE KNIFE WINDOW ─────────────────────────────────────────
 * Нож по стенам на настоящем `SceneCanvas`: в «Разрезать» открытая стена
 * делится на открытые части; в «Окно» проём вырезается только в стенах —
 * выбранных, а без выделения в пересечённых отрезком. Не-стены в «Окне» не
 * режутся и не дают ложного разреза; пустой проём даёт тост `scenes.knifeNothing`.
 */

const RECT_A = {
  ...makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 8, y: 8 }, 'floor')!,
  id: 'sp_AAAAAAAAAA',
};
const WALL_A = {
  ...makePolyline(
    [
      { x: 4, y: 2 },
      { x: 4, y: 10 },
    ],
    'wall',
  ),
  id: 'sp_WWWWWWWWWW',
};
const WALL_B = {
  ...makePolyline(
    [
      { x: 8, y: 2 },
      { x: 8, y: 10 },
    ],
    'wall',
  ),
  id: 'sp_XXXXXXXXXX',
};

beforeEach(() => {
  stubKnifeCanvas();
  toastMock.mockReset();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function add(...primitives: SceneRecord['primitives'][number][]): SceneRecord {
  let scene = makeTestScene();
  for (const primitive of primitives) {
    scene = addPrimitive(scene, primitive);
  }
  return scene;
}

describe('нож: открытые стены и режим «Окно»', () => {
  it('split: выбранная открытая стена режется на открытые части', () => {
    renderKnife(add(WALL_A), { kind: 'primitive', ids: [WALL_A.id] });
    pointerDrag([1, 5], [7, 5]);
    expect(
      document.querySelectorAll('[data-primitive-kind="polyline"]'),
    ).toHaveLength(2);
    expect(
      document.querySelector(`[data-primitive-id="${WALL_A.id}"]`),
    ).toBeNull();
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(2);
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('window: выбранная стена получает проём, пол в выделении игнорируется', () => {
    renderKnife(
      add(RECT_A, WALL_A),
      { kind: 'primitive', ids: [RECT_A.id, WALL_A.id] },
      { knifeMode: 'window', knifeWindowSize: 2 },
    );
    pointerDrag([1, 5], [7, 5]);
    // Пол не режется, стена распалась на две части вокруг проёма.
    expect(
      document.querySelectorAll('[data-primitive-kind="rect"]'),
    ).toHaveLength(1);
    expect(
      document.querySelector(`[data-primitive-id="${RECT_A.id}"]`),
    ).not.toBeNull();
    expect(
      document.querySelectorAll('[data-primitive-kind="polyline"]'),
    ).toHaveLength(2);
    expect(
      document.querySelector(`[data-primitive-id="${WALL_A.id}"]`),
    ).toBeNull();
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(2);
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('window: выбранная стена режется, даже если отрезок задел соседнюю', () => {
    renderKnife(
      add(WALL_A, WALL_B),
      { kind: 'primitive', ids: [WALL_A.id] },
      { knifeMode: 'window' },
    );
    pointerDrag([1, 5], [12, 5]);
    // WALL_A → две части, WALL_B остаётся целой: выбор важнее пересечения.
    expect(
      document.querySelectorAll('[data-primitive-kind="polyline"]'),
    ).toHaveLength(3);
    expect(
      document.querySelector(`[data-primitive-id="${WALL_B.id}"]`),
    ).not.toBeNull();
    expect(
      document.querySelector(`[data-primitive-id="${WALL_A.id}"]`),
    ).toBeNull();
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(2);
  });

  it('window: без выделения проём ищется по пересечённым стенам', () => {
    renderKnife(add(RECT_A, WALL_A), null, { knifeMode: 'window' });
    pointerDrag([1, 5], [7, 5]);
    expect(
      document.querySelectorAll('[data-primitive-kind="rect"]'),
    ).toHaveLength(1);
    expect(
      document.querySelectorAll('[data-primitive-kind="polyline"]'),
    ).toHaveLength(2);
    expect(
      document.querySelector(`[data-primitive-id="${WALL_A.id}"]`),
    ).toBeNull();
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(2);
  });

  it('window: не-стена не режется и даёт тост knifeNothing', () => {
    renderKnife(
      add(RECT_A),
      { kind: 'primitive', ids: [RECT_A.id] },
      { knifeMode: 'window' },
    );
    pointerDrag([5, 0.5], [5, 9.5]);
    expect(toastMock).toHaveBeenCalledWith({ title: 'scenes.knifeNothing' });
    expect(
      document.querySelectorAll('[data-primitive-kind="rect"]'),
    ).toHaveLength(1);
    expect(
      document.querySelectorAll('[data-primitive-kind="polygon"]'),
    ).toHaveLength(0);
  });
});
