'use client';

import { useEffect, useState, type PointerEvent } from 'react';

import type { SceneView } from './scene-editor-types';

/**
 * ─── LANDMARK: SCENE CANVAS GESTURES ──────────────────────────────────────
 * Жесты канваса, общие для редактора и экрана ведения: пробел как временная
 * «рука» и начало панорамы с захватом указателя. Вынесены, чтобы run-режим
 * и редактор одинаково понимали панораму и не держали две копии обработчика.
 */

/** Пробел включает панорамирование, только когда фокус не в поле ввода. */
export function useSpacePan(enabled = true): boolean {
  const [spacePressed, setSpacePressed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const isTyping = (target: EventTarget | null) => target !== document.body;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || isTyping(event.target)) return;
      event.preventDefault();
      setSpacePressed(true);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [enabled]);
  return spacePressed;
}

export interface PanDrag {
  kind: 'pan';
  startClientX: number;
  startClientY: number;
  panX: number;
  panY: number;
}

/** Начать панораму с захватом указателя; возвращает состояние drag-а. */
export function beginPan(
  event: PointerEvent<HTMLDivElement>,
  view: SceneView,
): PanDrag {
  event.preventDefault();
  event.currentTarget.setPointerCapture(event.pointerId);
  return {
    kind: 'pan',
    startClientX: event.clientX,
    startClientY: event.clientY,
    panX: view.panX,
    panY: view.panY,
  };
}
