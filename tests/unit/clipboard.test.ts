// @vitest-environment jsdom
/**
 * Копирование ссылок на HTTP/LAN: `navigator.clipboard` доступен только в
 * secure context, поэтому helper обязан уметь legacy-fallback через
 * `textarea` (readonly) + `document.execCommand('copy')`, убирать временный
 * элемент и возвращать фокус на прежнее место.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { copyTextToClipboard } from '@/lib/clipboard';

type ClipboardStub = { writeText: (text: string) => Promise<void> };

const originalClipboard = Object.getOwnPropertyDescriptor(
  navigator,
  'clipboard',
);
const originalExecCommand = Object.getOwnPropertyDescriptor(
  document,
  'execCommand',
);

function setClipboard(value: ClipboardStub | undefined): void {
  Object.defineProperty(navigator, 'clipboard', {
    value,
    configurable: true,
    writable: true,
  });
}

function setExecCommand(
  value: ((command: string) => boolean) | undefined,
): void {
  Object.defineProperty(document, 'execCommand', {
    value,
    configurable: true,
    writable: true,
  });
}

function makeCopyButton(): HTMLButtonElement {
  document.body.innerHTML = '<button id="copy">Copy</button>';
  const button = document.getElementById('copy') as HTMLButtonElement;
  button.focus();
  return button;
}

beforeEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
  setExecCommand(undefined);
});

afterEach(() => {
  if (originalClipboard) {
    Object.defineProperty(navigator, 'clipboard', originalClipboard);
  } else {
    Reflect.deleteProperty(navigator, 'clipboard');
  }
  if (originalExecCommand) {
    Object.defineProperty(document, 'execCommand', originalExecCommand);
  } else {
    Reflect.deleteProperty(document, 'execCommand');
  }
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('copyTextToClipboard', () => {
  it('использует Clipboard API, когда он доступен', async () => {
    const writeText = vi.fn(async () => undefined);
    setClipboard({ writeText });
    const execCommand = vi.fn(() => true);
    setExecCommand(execCommand);
    const button = makeCopyButton();

    await expect(copyTextToClipboard('https://example.test/x')).resolves.toBe(
      true,
    );

    expect(writeText).toHaveBeenCalledWith('https://example.test/x');
    expect(execCommand).not.toHaveBeenCalled();
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('на HTTP без Clipboard API копирует через textarea и возвращает фокус', async () => {
    const button = makeCopyButton();
    const seen: {
      command?: string;
      value?: string;
      readOnly?: boolean;
      tag?: string;
    } = {};
    const execCommand = vi.fn((command: string) => {
      const active = document.activeElement as HTMLTextAreaElement | null;
      seen.command = command;
      seen.tag = active?.tagName;
      seen.value = active?.value;
      seen.readOnly = active?.readOnly;
      return true;
    });
    setExecCommand(execCommand);

    await expect(
      copyTextToClipboard('http://192.168.1.5:3000/join/ABCD'),
    ).resolves.toBe(true);

    expect(execCommand).toHaveBeenCalledTimes(1);
    expect(seen).toEqual({
      command: 'copy',
      tag: 'TEXTAREA',
      value: 'http://192.168.1.5:3000/join/ABCD',
      readOnly: true,
    });
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('переходит на fallback, если Clipboard API отказал', async () => {
    const writeText = vi.fn(async () => {
      throw new Error('denied');
    });
    setClipboard({ writeText });
    const execCommand = vi.fn(() => true);
    setExecCommand(execCommand);
    const button = makeCopyButton();

    await expect(copyTextToClipboard('http://lan/x')).resolves.toBe(true);

    expect(writeText).toHaveBeenCalledWith('http://lan/x');
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('возвращает false, если отказали оба способа, но чистит DOM и фокус', async () => {
    const writeText = vi.fn(async () => {
      throw new Error('denied');
    });
    setClipboard({ writeText });
    const execCommand = vi.fn(() => false);
    setExecCommand(execCommand);
    const button = makeCopyButton();

    await expect(copyTextToClipboard('http://lan/x')).resolves.toBe(false);

    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('возвращает false, если execCommand бросил исключение', async () => {
    const button = makeCopyButton();
    setExecCommand(() => {
      throw new Error('copy failed');
    });

    await expect(copyTextToClipboard('http://lan/x')).resolves.toBe(false);

    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('возвращает false, когда нет ни Clipboard API, ни execCommand', async () => {
    const button = makeCopyButton();

    await expect(copyTextToClipboard('http://lan/x')).resolves.toBe(false);

    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});
