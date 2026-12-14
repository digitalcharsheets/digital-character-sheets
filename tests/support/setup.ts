// Матчеры jest-dom для компонентных тестов (jsdom): `toBeInTheDocument`,
// `toHaveAttribute` и т.п. Импорт безопасен в node-окружении — тесты без
// прагмы `@vitest-environment jsdom` просто не вызывают DOM-матчеры.
import '@testing-library/jest-dom/vitest';

/**
 * Полифилы для node-окружения тестов (setupFiles в vitest.config.ts).
 *
 * importCharacterFromJSON() в браузере использует FileReader — в Node его нет.
 * Замена на File.text() достаточна для тестов импорта.
 */

class NodeFileReaderPolyfill {
  onload: ((event: { target: NodeFileReaderPolyfill }) => void) | null = null;
  onerror: (() => void) | null = null;
  result: string | ArrayBuffer | null = null;

  readAsText(file: File) {
    file
      .text()
      .then((text) => {
        this.result = text;
        this.onload?.({ target: this });
      })
      .catch(() => {
        this.onerror?.();
      });
  }
}

const globals = globalThis as Record<string, unknown>;

if (typeof globals.FileReader === 'undefined') {
  globals.FileReader = NodeFileReaderPolyfill;
}
