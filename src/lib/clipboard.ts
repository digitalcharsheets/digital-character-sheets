/**
 * ─── LANDMARK: CLIPBOARD COPY ─────────────────────────────────────────────
 * Копирование текста в буфер обмена для клиентских компонентов.
 *
 * `navigator.clipboard` — secure-context API: по `http://<LAN-IP>:3000` его
 * просто нет, и кнопка «Скопировать» падала с тостом, хотя браузер умеет
 * legacy-копирование. Поэтому сначала пробуем Clipboard API (если доступен и
 * не отказал), а затем — временный `textarea` (readonly) + `execCommand`.
 * Helper не бросает наружу: результат копирования — `boolean`, чтобы
 * вызывающий код сам решил, показывать ошибку и выделять поле вручную.
 */

function restoreFocus(previous: HTMLElement | null): void {
  if (!previous || !previous.isConnected) return;
  try {
    previous.focus({ preventScroll: true });
  } catch {
    // Элемент могли убрать или заблокировать во время копирования: фокус
    // не критичен для результата.
  }
}

function fallbackCopy(text: string): boolean {
  if (
    typeof document === 'undefined' ||
    !document.body ||
    typeof document.execCommand !== 'function'
  ) {
    return false;
  }

  const previous =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  // readonly не даёт мобильной клавиатуре всплыть на время копирования;
  // aria-hidden скрывает технический элемент от скринридеров.
  textarea.readOnly = true;
  textarea.setAttribute('aria-hidden', 'true');
  // Элемент обязан быть в DOM, но не должен влиять на раскладку и скролл.
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '0';
  textarea.style.width = '1px';
  textarea.style.height = '1px';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  document.body.appendChild(textarea);

  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    // iOS Safari игнорирует select() у readonly-поля без явного диапазона.
    textarea.setSelectionRange(0, text.length);
    return document.execCommand('copy') === true;
  } catch {
    return false;
  } finally {
    textarea.remove();
    restoreFocus(previous);
  }
}

/**
 * Скопировать строку. Возвращает `true`, если сработал хотя бы один способ:
 * Clipboard API или legacy-fallback (работает на HTTP/LAN).
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  const clipboard =
    typeof navigator === 'undefined' ? undefined : navigator.clipboard;
  if (clipboard && typeof clipboard.writeText === 'function') {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // Нет разрешения, документ не в фокусе или insecure context — ниже
      // пробуем legacy-путь, который как раз и нужен на HTTP.
    }
  }

  try {
    return fallbackCopy(text);
  } catch {
    return false;
  }
}
