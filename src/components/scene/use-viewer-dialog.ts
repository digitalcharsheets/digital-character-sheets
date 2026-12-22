'use client';

import { useEffect, useRef, type RefObject } from 'react';

/**
 * ─── LANDMARK: VIEWER DIALOG LIFECYCLE ────────────────────────────────────
 * Общее поведение полноэкранных просмотров (сцена, локация у мастера и
 * игрока): блокировка прокрутки body, фокус на кнопке закрытия, Esc и
 * focus trap внутри слоя, возврат фокуса на элемент-источник. Один хук на
 * все просмотры, чтобы три копии эффекта не расходились в мелочах (порядок
 * Esc, «поверх сцены», возврат фокуса на уже удалённую карточку).
 *
 * `skipWhenSceneViewer` — для локации: сцена, открытая поверх, сама держит
 * Esc/Tab, иначе слой закрылся бы вместе с ней.
 */
export function useViewerDialog({
  rootRef,
  initialFocusRef,
  onClose,
  skipWhenSceneViewer = false,
}: {
  rootRef: RefObject<HTMLElement | null>;
  initialFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  skipWhenSceneViewer?: boolean;
}): void {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof Element ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    initialFocusRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        skipWhenSceneViewer &&
        document.querySelector('[data-testid="scene-viewer"]')
      ) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !rootRef.current) return;
      const items = Array.from(
        rootRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
      if (items.length === 0) return;
      const current = document.activeElement;
      const index = items.indexOf(current as HTMLElement);
      if (event.shiftKey && (index <= 0 || current === rootRef.current)) {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (
        !event.shiftKey &&
        (index === -1 || index === items.length - 1)
      ) {
        event.preventDefault();
        items[0].focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      // Карточка под просмотром могла исчезнуть (переход в обзор) — тогда
      // фокус не возвращаем; сцена поверх уже вернула его своей плитке.
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, [initialFocusRef, onCloseRef, rootRef, skipWhenSceneViewer]);
}
