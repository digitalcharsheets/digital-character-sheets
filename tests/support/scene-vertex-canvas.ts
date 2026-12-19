import { fireEvent, screen } from '@testing-library/react';

import {
  describeVertexHandles,
  type SceneRecord,
  type VertexHandle,
} from '@/lib/scene';

/**
 * ─── LANDMARK: VERTEX CANVAS TEST HELPERS ─────────────────────────────────
 * Общие помощники DOM-тестов ручек вершин: поиск ручки по id в дескрипторе
 * ops, DOM-кнопка ручки и её экранная позиция (стили `left/top` в координатах
 * контейнера), а также шпион `window`-keydown, регистрируемый после канваса —
 * так проверяется, что обработанные ручкой клавиши не доходят до шорткатов
 * редактора (они регистрируются в эффекте родителя позже).
 */

/** Ручка по id из `describeVertexHandles` (ошибка теста, если её нет). */
export function vertexHandle(
  scene: SceneRecord,
  primitiveId: string,
  handleId: string,
): VertexHandle {
  const primitive = scene.primitives.find((item) => item.id === primitiveId);
  if (!primitive) throw new Error(`primitive ${primitiveId} not found`);
  const handle = describeVertexHandles(primitive).handles.find(
    (item) => item.id === handleId,
  );
  if (!handle) throw new Error(`handle ${handleId} not found`);
  return handle;
}

/** DOM-кнопка ручки по `data-handle-id`; `null` — ручки нет на экране. */
export function handleButton(handleId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `[data-testid="scene-vertex-handle"][data-handle-id="${handleId}"]`,
  );
}

/** Все кнопки ручек в порядке DOM. */
export function handleButtons(): HTMLElement[] {
  return Array.from(
    screen.queryAllByTestId('scene-vertex-handle'),
  ) as HTMLElement[];
}

/** Экранная позиция ручки (стили кнопки в координатах контейнера). */
export function handlePosition(handleId: string): {
  left: number;
  top: number;
} {
  const element = handleButton(handleId);
  if (!element) throw new Error(`handle button ${handleId} not found`);
  return {
    left: Number.parseFloat(element.style.left),
    top: Number.parseFloat(element.style.top),
  };
}

/**
 * Слушатель `window`-keydown, добавленный после монтирования канваса:
 * имитирует шорткаты редактора (они ставятся в эффекте родителя, то есть
 * позже слушателей канваса). Возвращает список дошедших событий.
 */
export function addLateKeySpy(): {
  events: KeyboardEvent[];
  stop: () => void;
} {
  const events: KeyboardEvent[] = [];
  const listener = (event: KeyboardEvent) => {
    events.push(event);
  };
  window.addEventListener('keydown', listener);
  return {
    events,
    stop: () => window.removeEventListener('keydown', listener),
  };
}

/**
 * Нажать клавишу на `document.body` (всплывает до window, как в редакторе).
 * `fireEvent` оборачивает событие в `act`, поэтому состояние ручки/превью
 * успевает примениться до проверок.
 */
export function pressKey(key: string, init: KeyboardEventInit = {}): void {
  fireEvent.keyDown(document.body, {
    key,
    code: init.code ?? key,
    ...init,
  });
}
