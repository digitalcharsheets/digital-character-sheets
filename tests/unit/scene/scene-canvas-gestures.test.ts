// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useSpacePan } from '@/components/scene/scene-canvas-gestures';

/**
 * ─── LANDMARK: SPACE PAN TARGETS ──────────────────────────────────────────
 * Пробел как временная «рука» включается только с канваса (или его
 * неинтерактивного потомка) либо с `body` после клика по карте. Поля,
 * кнопки, меню и диалоги Space не перехватывают: иначе кнопка не нажалась бы,
 * а поле не ввело бы пробел.
 */

function key(
  type: 'keydown' | 'keyup',
  target: EventTarget,
  code = 'Space',
): KeyboardEvent {
  const event = new KeyboardEvent(type, {
    bubbles: true,
    cancelable: true,
    code,
    key: ' ',
  });
  target.dispatchEvent(event);
  return event;
}

interface Fixtures {
  canvas: HTMLDivElement;
  object: HTMLDivElement;
  canvasButton: HTMLButtonElement;
  canvasInput: HTMLInputElement;
  canvasMenuItem: HTMLButtonElement;
  canvasMenu: HTMLDivElement;
  outsideButton: HTMLButtonElement;
  outsideInput: HTMLInputElement;
  dialog: HTMLDivElement;
}

function buildFixtures(): Fixtures {
  const canvas = document.createElement('div');
  canvas.setAttribute('data-testid', 'scene-canvas');
  canvas.setAttribute('role', 'application');
  document.body.appendChild(canvas);

  const object = document.createElement('div');
  object.setAttribute('data-token-id', 'tk_1');
  canvas.appendChild(object);

  const canvasButton = document.createElement('button');
  canvasButton.type = 'button';
  canvas.appendChild(canvasButton);

  const canvasInput = document.createElement('input');
  canvas.appendChild(canvasInput);

  const canvasMenu = document.createElement('div');
  canvasMenu.setAttribute('role', 'menu');
  canvasMenu.setAttribute('data-scene-context-menu', '');
  canvas.appendChild(canvasMenu);

  const canvasMenuItem = document.createElement('button');
  canvasMenuItem.type = 'button';
  canvasMenuItem.setAttribute('role', 'menuitem');
  canvasMenu.appendChild(canvasMenuItem);

  const outsideButton = document.createElement('button');
  outsideButton.type = 'button';
  document.body.appendChild(outsideButton);

  const outsideInput = document.createElement('input');
  document.body.appendChild(outsideInput);

  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'alertdialog');
  document.body.appendChild(dialog);

  return {
    canvas,
    object,
    canvasButton,
    canvasInput,
    canvasMenuItem,
    canvasMenu,
    outsideButton,
    outsideInput,
    dialog,
  };
}

let fixtures: Fixtures;

beforeEach(() => {
  fixtures = buildFixtures();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('useSpacePan: откуда Space включает панораму', () => {
  it('body (после клика по карте) включает «руку», keyup снимает', () => {
    fixtures.canvasMenu.remove();
    fixtures.dialog.remove();
    const { result } = renderHook(() => useSpacePan());
    let down!: KeyboardEvent;
    act(() => {
      down = key('keydown', document.body);
    });
    expect(down.defaultPrevented).toBe(true);
    expect(result.current).toBe(true);
    act(() => {
      key('keyup', document.body);
    });
    expect(result.current).toBe(false);
  });

  it('сам канвас и его неинтерактивный потомок включают «руку»', () => {
    const { result } = renderHook(() => useSpacePan());
    for (const target of [fixtures.canvas, fixtures.object]) {
      let down!: KeyboardEvent;
      act(() => {
        down = key('keydown', target);
      });
      expect(down.defaultPrevented).toBe(true);
      expect(result.current).toBe(true);
      act(() => {
        key('keyup', target);
      });
      expect(result.current).toBe(false);
    }
  });

  it('кнопка, поле и пункт меню внутри канваса Space не перехватывают', () => {
    const { result } = renderHook(() => useSpacePan());
    for (const target of [
      fixtures.canvasButton,
      fixtures.canvasInput,
      fixtures.canvasMenuItem,
      fixtures.canvasMenu,
    ]) {
      let down!: KeyboardEvent;
      act(() => {
        down = key('keydown', target);
      });
      expect(down.defaultPrevented).toBe(false);
      expect(result.current).toBe(false);
    }
  });

  it('кнопка, поле и диалог вне канваса Space не перехватывают', () => {
    const { result } = renderHook(() => useSpacePan());
    for (const target of [
      fixtures.outsideButton,
      fixtures.outsideInput,
      fixtures.dialog,
    ]) {
      let down!: KeyboardEvent;
      act(() => {
        down = key('keydown', target);
      });
      expect(down.defaultPrevented).toBe(false);
      expect(result.current).toBe(false);
    }
  });

  it('открытые меню/диалог забирают Space даже при фокусе на body', () => {
    const { result } = renderHook(() => useSpacePan());
    fixtures.canvasMenu.remove();
    fixtures.dialog.remove();

    // Без оверлеев body включает «руку».
    let down!: KeyboardEvent;
    act(() => {
      down = key('keydown', document.body);
    });
    expect(down.defaultPrevented).toBe(true);
    expect(result.current).toBe(true);
    act(() => {
      key('keyup', document.body);
    });

    // Открытое контекстное меню канваса.
    fixtures.canvas.appendChild(fixtures.canvasMenu);
    act(() => {
      down = key('keydown', document.body);
    });
    expect(down.defaultPrevented).toBe(false);
    expect(result.current).toBe(false);

    // Открытый диалог (конфликт/несохранённый черновик).
    fixtures.canvasMenu.remove();
    document.body.appendChild(fixtures.dialog);
    act(() => {
      down = key('keydown', document.body);
    });
    expect(down.defaultPrevented).toBe(false);
    expect(result.current).toBe(false);
  });

  it('enabled=false (read-only ведение) не перехватывает Space', () => {
    const { result } = renderHook(() => useSpacePan(false));
    let down!: KeyboardEvent;
    act(() => {
      down = key('keydown', document.body);
    });
    expect(down.defaultPrevented).toBe(false);
    expect(result.current).toBe(false);
  });
});
