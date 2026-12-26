// @vitest-environment jsdom
import { createElement } from 'react';

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { SceneSvg } from '@/components/scene/scene-svg';
import {
  createTokenMotionStore,
  dioramaTokenMotionOffset,
  toRenderModelFromRecord,
  type SceneRecord,
  type SceneToken,
  type SceneTokenMotion,
  type TokenMotionSpec,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

const MOVER_ID = 'tk_move00001';
const NEIGHBOUR_ID = 'tk_neigh0001';

interface FakeAnimationRecord {
  element: Element;
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  progress: number;
  cancelled: boolean;
  finish: () => void;
}

let records: FakeAnimationRecord[] = [];
let originalAnimate: typeof Element.prototype.animate | undefined;

beforeEach(() => {
  records = [];
  originalAnimate = Element.prototype.animate;
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    writable: true,
    value: function animate(
      this: Element,
      keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
      options?: number | KeyframeAnimationOptions,
    ) {
      let resolveFinished: (animation: Animation) => void = () => undefined;
      const finished = new Promise<Animation>((resolve) => {
        resolveFinished = resolve;
      });
      const record: FakeAnimationRecord = {
        element: this,
        keyframes: Array.isArray(keyframes) ? (keyframes as Keyframe[]) : [],
        options:
          typeof options === 'number'
            ? { duration: options }
            : { ...(options ?? {}) },
        progress: 0,
        cancelled: false,
        finish: () => undefined,
      };
      const animation = {
        finished,
        cancel: () => {
          record.cancelled = true;
          resolveFinished(animation as unknown as Animation);
        },
        effect: {
          getComputedTiming: () => ({
            progress: record.progress,
          }),
        },
      } as unknown as Animation;
      record.finish = () => {
        record.progress = 1;
        resolveFinished(animation);
      };
      records.push(record);
      return animation;
    },
  });
});

afterEach(() => {
  cleanup();
  if (originalAnimate) Element.prototype.animate = originalAnimate;
  else Reflect.deleteProperty(Element.prototype, 'animate');
  Reflect.deleteProperty(window, 'matchMedia');
  vi.restoreAllMocks();
});

function tokenAt(
  id: string,
  x: number,
  y: number,
  label: string,
  size: 1 | 2 | 3 = 1,
): SceneToken {
  return {
    id,
    kind: 'enemy',
    label,
    x,
    y,
    size,
    visible: true,
    showHp: false,
  };
}

function scene(tokens: SceneToken[]): SceneRecord {
  return makeTestScene({ tokens });
}

function batch(
  spec: Partial<TokenMotionSpec> = {},
  extra: Partial<SceneTokenMotion> = {},
): SceneTokenMotion {
  return {
    tokens: [
      {
        tokenId: MOVER_ID,
        fromX: 2,
        fromY: 2,
        fromSize: 1,
        durationMs: 285,
        ...spec,
      },
    ],
    ...extra,
  };
}

function sceneModel(tokens: SceneToken[]) {
  return toRenderModelFromRecord(scene(tokens));
}

function recordsOn(element: Element): FakeAnimationRecord[] {
  return records.filter((record) => record.element === element);
}

function elementByToken(
  container: HTMLElement,
  attribute: string,
  id: string,
): Element {
  const element = container.querySelector(`[${attribute}="${id}"]`);
  if (!element) throw new Error(`нет элемента ${attribute}=${id}`);
  return element;
}

function renderFlatScene(): {
  store: ReturnType<typeof createTokenMotionStore>;
  container: HTMLElement;
} {
  const store = createTokenMotionStore();
  const model = sceneModel([
    tokenAt(MOVER_ID, 5, 2, 'Long mover label'),
    tokenAt(NEIGHBOUR_ID, 4.5, 2, 'Long neighbour label'),
  ]);
  const { container } = render(
    createElement(SceneSvg, {
      scene: model,
      tokenMotion: store,
      view: 'flat',
    }),
  );
  return { store, container };
}

describe('движение токенов в рендерере SceneSvg', () => {
  it('подаёт WAAPI старт старой позиции на токен и подпись', () => {
    const { store, container } = renderFlatScene();
    expect(records).toHaveLength(0);

    act(() => {
      store.publish(batch());
    });

    const tokenRecord = recordsOn(
      elementByToken(container, 'data-token-id', MOVER_ID),
    );
    expect(tokenRecord).toHaveLength(1);
    expect(tokenRecord[0].keyframes).toEqual([
      { transform: 'translate(-120px, 0px)' },
      { transform: 'translate(0px, 0px)' },
    ]);
    expect(tokenRecord[0].options).toMatchObject({
      duration: 285,
      easing: 'ease-out',
      fill: 'none',
    });

    const labelElements = Array.from(
      container.querySelectorAll(`[data-token-label-for="${MOVER_ID}"]`),
    );
    expect(labelElements.length).toBeGreaterThanOrEqual(2);
    for (const label of labelElements) {
      const labelRecords = recordsOn(label);
      expect(labelRecords, `подпись ${label.tagName}`).toHaveLength(1);
      expect(labelRecords[0].keyframes[0]).toEqual({
        transform: 'translate(-120px, 0px)',
      });
    }
  });

  it('ghost-копия движущегося токена получает тот же старт', () => {
    const { store, container } = renderFlatScene();
    act(() => {
      store.publish({
        tokens: [
          {
            tokenId: NEIGHBOUR_ID,
            fromX: 2,
            fromY: 2,
            fromSize: 1,
            durationMs: 285,
          },
        ],
      });
    });
    const ghost = container.querySelector(
      `[data-ghost-token-id="${NEIGHBOUR_ID}"]`,
    );
    expect(ghost, 'задний токен получил ghost-копию').not.toBeNull();
    const regular = elementByToken(container, 'data-token-id', NEIGHBOUR_ID);
    expect(recordsOn(regular)).toHaveLength(1);
    expect(recordsOn(ghost!)).toHaveLength(1);
    expect(recordsOn(ghost!)[0].keyframes[0]).toEqual(
      recordsOn(regular)[0].keyframes[0],
    );
    expect(recordsOn(regular)[0].keyframes[0]).toEqual({
      transform: 'translate(-100px, 0px)',
    });
  });

  it('при новом payload продолжает путь от текущей видимой точки', () => {
    const store = createTokenMotionStore();
    const model = sceneModel([
      tokenAt(MOVER_ID, 5, 2, 'Long mover label'),
      tokenAt(NEIGHBOUR_ID, 4.5, 2, 'Long neighbour label'),
    ]);
    const { container, rerender } = render(
      createElement(SceneSvg, {
        scene: model,
        tokenMotion: store,
        view: 'flat',
      }),
    );
    act(() => {
      store.publish(batch());
    });
    const firstRecords = [...records];
    for (const record of firstRecords) record.progress = 0.5;

    // Новый payload сдвинул токен ещё на две клетки; старая анимация ещё
    // шла на половине пути.
    const next = sceneModel([
      tokenAt(MOVER_ID, 7, 2, 'Long mover label'),
      tokenAt(NEIGHBOUR_ID, 4.5, 2, 'Long neighbour label'),
    ]);
    rerender(
      createElement(SceneSvg, {
        scene: next,
        tokenMotion: store,
        view: 'flat',
      }),
    );
    act(() => {
      store.publish(
        batch({ fromX: 5, fromY: 2, fromSize: 1, durationMs: 250 }),
      );
    });

    for (const record of firstRecords) {
      expect(record.cancelled, 'старая анимация отменена').toBe(true);
    }
    const latest = recordsOn(
      elementByToken(container, 'data-token-id', MOVER_ID),
    ).at(-1);
    expect(latest, 'новый старт после прерванного движения').toBeDefined();
    expect(latest?.keyframes[0]).toEqual({
      transform: 'translate(-140px, 0px)',
    });
    expect(latest?.options.duration).toBe(250);
  });

  it('reset отменяет активные анимации, размонтирование — тоже', () => {
    const store = createTokenMotionStore();
    const model = sceneModel([tokenAt(MOVER_ID, 5, 2, 'Mover')]);
    const { unmount } = render(
      createElement(SceneSvg, {
        scene: model,
        tokenMotion: store,
        view: 'flat',
      }),
    );
    act(() => {
      store.publish(batch());
    });
    expect(records.length).toBeGreaterThan(0);

    act(() => {
      store.publish({ tokens: [], reset: true });
    });
    expect(records.every((record) => record.cancelled)).toBe(true);

    records = [];
    act(() => {
      store.publish(batch());
    });
    expect(records.length).toBeGreaterThan(0);
    unmount();
    expect(records.every((record) => record.cancelled)).toBe(true);
  });

  it('при prefers-reduced-motion не запускает переезд', () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn(() => ({
        matches: true,
        media: '(prefers-reduced-motion: reduce)',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
    const store = createTokenMotionStore();
    const model = sceneModel([tokenAt(MOVER_ID, 5, 2, 'Mover')]);
    render(
      createElement(SceneSvg, {
        scene: model,
        tokenMotion: store,
        view: 'flat',
      }),
    );
    act(() => {
      store.publish(batch());
    });
    expect(records).toHaveLength(0);
  });
});

describe('движение токенов в рендерере DioramaSvg', () => {
  it('сдвигает стендик, подпись и выноску в изометрическом смещении', () => {
    const store = createTokenMotionStore();
    const model = sceneModel([
      tokenAt(MOVER_ID, 5, 2, 'Long mover label'),
      tokenAt(NEIGHBOUR_ID, 4.5, 2, 'Long neighbour label'),
    ]);
    const { container } = render(
      createElement(DioramaSvg, {
        scene: model,
        tokenMotion: store,
        // Mover в focused-слое: движение обязано работать и для него.
        turnTokenId: MOVER_ID,
      }),
    );
    const offset = dioramaTokenMotionOffset(
      {
        tokenId: MOVER_ID,
        fromX: 2,
        fromY: 2,
        fromSize: 1,
        durationMs: 285,
      },
      { x: 5, y: 2, size: 1 },
    );
    act(() => {
      store.publish(batch());
    });

    const tokenRecord = recordsOn(
      elementByToken(container, 'data-token-id', MOVER_ID),
    );
    expect(tokenRecord).toHaveLength(1);
    expect(tokenRecord[0].keyframes[0]).toEqual({
      transform: `translate(${offset.x}px, ${offset.y}px)`,
    });

    const label = elementByToken(container, 'data-token-label-for', MOVER_ID);
    expect(recordsOn(label)).toHaveLength(1);
    const leader = container.querySelector(`[data-leader-for="${MOVER_ID}"]`);
    if (leader) {
      expect(recordsOn(leader)).toHaveLength(1);
      expect(recordsOn(leader)[0].keyframes[0]).toEqual(
        tokenRecord[0].keyframes[0],
      );
    }
  });
});
