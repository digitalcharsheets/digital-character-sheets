// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addPrimitive,
  makeEllipse,
  makeLabel,
  makePolyline,
  makeRect,
  type SceneRecord,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';
import { toastMock } from '@tests/support/scene-knife-canvas-mocks';
import {
  knifePointerDrag as pointerDrag,
  renderKnife,
  stubKnifeCanvas,
} from '@tests/support/scene-knife-harness';

/**
 * ─── LANDMARK: SCENE KNIFE WINDOW ─────────────────────────────────────────
 * Нож в режиме «Окно» на настоящем `SceneCanvas`: в стене вырезается проём,
 * в заливке — щель шириной `windowSize`; выбранные подходящие цели важнее
 * пересечённых, неподходящие (дверь, метка, открытая не-стена) игнорируются.
 * Заливки теперь тоже цели «Окна»: пол/круг режутся щелью (path/polygon), а
 * не остаются нетронутыми. Пустой проём даёт тост `scenes.knifeNothing`.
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
const DOOR = {
  ...makeRect(TEST_SCENE_GRID, { x: 2, y: 10 }, { x: 8, y: 14 }, 'door')!,
  id: 'sp_DDDDDDDDDD',
};
const CIRCLE = {
  ...makeEllipse(TEST_SCENE_GRID, { x: 5, y: 5 }, { x: 11, y: 11 }, 'water')!,
  id: 'sp_CCCCCCCCCC',
};
const LABEL = makeLabel(TEST_SCENE_GRID, { x: 12, y: 12 }, 'Note');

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

function count(kind: string): number {
  return document.querySelectorAll(`[data-primitive-kind="${kind}"]`).length;
}

describe('нож: открытые стены и режим «Окно»', () => {
  it('split: выбранная открытая стена режется на открытые части', () => {
    renderKnife(add(WALL_A), { kind: 'primitive', ids: [WALL_A.id] });
    pointerDrag([1, 5], [7, 5]);
    expect(count('polyline')).toBe(2);
    expect(
      document.querySelector(`[data-primitive-id="${WALL_A.id}"]`),
    ).toBeNull();
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(2);
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('window: выбранная стена получает проём, пол в выделении тоже режется щелью', () => {
    renderKnife(
      add(RECT_A, WALL_A),
      { kind: 'primitive', ids: [RECT_A.id, WALL_A.id] },
      { knifeMode: 'window', knifeWindowSize: 2 },
    );
    pointerDrag([1, 5], [7, 5]);
    // Стена распалась на две части вокруг проёма; пол получил вырез-щель
    // (один polygon с выемкой), исходных rect/polyline-стены больше нет.
    expect(count('rect')).toBe(0);
    expect(count('polygon')).toBe(1);
    expect(count('polyline')).toBe(2);
    expect(
      document.querySelector(`[data-primitive-id="${WALL_A.id}"]`),
    ).toBeNull();
    expect(
      document.querySelector(`[data-primitive-id="${RECT_A.id}"]`),
    ).toBeNull();
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(3);
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('window: выбранная заливка режется щелью, пересечённая стена не трогается', () => {
    renderKnife(
      add(RECT_A, WALL_A),
      { kind: 'primitive', ids: [RECT_A.id] },
      {
        knifeMode: 'window',
        knifeWindowSize: 2,
      },
    );
    pointerDrag([1, 5], [7, 5]);
    // Выбор важнее пересечения: режется только пол, стена остаётся целой.
    expect(count('polygon')).toBe(1);
    expect(count('polyline')).toBe(1);
    expect(
      document.querySelector(`[data-primitive-id="${WALL_A.id}"]`),
    ).not.toBeNull();
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(1);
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
    expect(count('polyline')).toBe(3);
    expect(
      document.querySelector(`[data-primitive-id="${WALL_B.id}"]`),
    ).not.toBeNull();
    expect(
      document.querySelector(`[data-primitive-id="${WALL_A.id}"]`),
    ).toBeNull();
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(2);
  });

  it('window: без выделения проём ищется по пересечённым стене и заливке', () => {
    renderKnife(add(RECT_A, WALL_A), null, { knifeMode: 'window' });
    pointerDrag([1, 5], [7, 5]);
    expect(count('rect')).toBe(0);
    expect(count('polygon')).toBe(1);
    expect(count('polyline')).toBe(2);
    expect(
      document.querySelector(`[data-primitive-id="${WALL_A.id}"]`),
    ).toBeNull();
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(3);
  });

  it('window: заливка-круг режется щелью на две части path (строгие дуги)', () => {
    renderKnife(add(CIRCLE), null, { knifeMode: 'window', knifeWindowSize: 2 });
    // Горизонтальная полоса через центр круга (8,8): верхняя и нижняя части.
    pointerDrag([2, 8], [14, 8]);
    expect(count('path')).toBe(2);
    expect(count('ellipse')).toBe(0);
    expect(count('polygon')).toBe(0);
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(2);
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('window: дверь, метка и открытая не-стена не режутся и дают тост knifeNothing', () => {
    const decor = makePolyline(
      [
        { x: 10, y: 12 },
        { x: 14, y: 12 },
      ],
      'decor',
    );
    renderKnife(
      add(DOOR, LABEL, decor),
      { kind: 'primitive', ids: [DOOR.id] },
      {
        knifeMode: 'window',
        knifeWindowSize: 2,
      },
    );
    pointerDrag([5, 9], [5, 15]);
    expect(toastMock).toHaveBeenCalledWith({ title: 'scenes.knifeNothing' });
    expect(count('rect')).toBe(1);
    expect(count('polygon')).toBe(0);
    expect(count('path')).toBe(0);
    expect(count('label')).toBe(1);
    // Выделение не меняется: дверь осталась выбранной, тост — только про
    // «ничего не задето», без отмены сцены.
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(1);
  });
});
