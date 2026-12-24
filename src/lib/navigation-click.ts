/**
 * Обычный клик левой кнопкой без модификаторов. Только такой клик по
 * back-ссылке перехватывается приложением; Ctrl/Cmd/Shift/Alt и средняя
 * кнопка должны работать как обычная ссылка (новая вкладка/окно).
 */
export function isPlainLeftClick(event: {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
}): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    !event.defaultPrevented
  );
}
