import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Контракт палитры: `docs/ui-contract.md` — источник примеров для новых
 * UI-задач, `src/app/globals.css` — реализация. Тест не даёт им разойтись:
 * изменил токен в CSS — обнови таблицу/JSON в docs, иначе verify красный.
 */
type Theme = 'light' | 'dark' | 'warm';
type Tokens = Record<string, string>;

const root = process.cwd();
const css = fs.readFileSync(path.join(root, 'src/app/globals.css'), 'utf8');
const doc = fs.readFileSync(path.join(root, 'docs/ui-contract.md'), 'utf8');
const boardHtml = path.join(root, 'public/ui/theme-palette.html');
const boardPng = path.join(root, 'public/ui/theme-palette.png');

function cssTokens(selector: string): Tokens {
  const block = new RegExp(
    `${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`,
  ).exec(css);
  if (!block) throw new Error(`нет блока ${selector}`);
  return Object.fromEntries(
    [...block[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map((match) => [
      match[1],
      match[2].trim(),
    ]),
  );
}

function documentedTokens(): Record<Theme, Tokens> {
  const block =
    /<!-- ui-tokens -->\s*```json\s*([\s\S]*?)\s*```\s*<!-- \/ui-tokens -->/.exec(
      doc,
    );
  if (!block) throw new Error('в docs/ui-contract.md нет блока ui-tokens');
  return JSON.parse(block[1]) as Record<Theme, Tokens>;
}

const selectors: Record<Theme, string> = {
  light: ':root',
  dark: '.dark',
  warm: '.warm',
};

/**
 * Переменные доски — локальные имена её макета. Сверяем только те, что
 * совпадают с контрактом по смыслу; `--bg`/`--fg` — это background/foreground.
 */
const boardAliases: Record<string, string> = {
  bg: 'background',
  fg: 'foreground',
  card: 'card',
  'card-raised': 'card-raised',
  'muted-foreground': 'muted-foreground',
  border: 'border',
  input: 'input',
  ring: 'ring',
  primary: 'primary',
  'primary-soft': 'primary-soft',
  'primary-soft-foreground': 'primary-soft-foreground',
  success: 'success',
  'success-soft': 'success-soft',
  'success-soft-foreground': 'success-soft-foreground',
  warning: 'warning',
  'warning-soft': 'warning-soft',
  'warning-soft-foreground': 'warning-soft-foreground',
  info: 'info',
  'info-soft': 'info-soft',
  'info-soft-foreground': 'info-soft-foreground',
  destructive: 'destructive',
  'destructive-soft': 'destructive-soft',
  'destructive-soft-foreground': 'destructive-soft-foreground',
};

function boardTokens(theme: Theme): Tokens {
  const html = fs.readFileSync(boardHtml, 'utf8');
  const block = new RegExp(`\\.${theme}\\s*\\{([^}]*)\\}`).exec(html);
  if (!block) throw new Error(`на доске нет блока .${theme}`);
  const values = Object.fromEntries(
    [...block[1].matchAll(/--([\w-]+):\s*hsl\(([^)]+)\)/g)].map((match) => [
      match[1],
      match[2].trim(),
    ]),
  );
  return Object.fromEntries(
    Object.entries(boardAliases)
      .filter(([alias]) => values[alias] !== undefined)
      .map(([alias, token]) => [token, values[alias]]),
  );
}

describe('контракт палитры ядра', () => {
  for (const theme of ['light', 'dark', 'warm'] as const) {
    it(`${theme}: docs/ui-contract.md совпадает с globals.css`, () => {
      const actual = cssTokens(selectors[theme]);
      for (const [name, value] of Object.entries(documentedTokens()[theme])) {
        expect(actual[name], `${theme}: --${name}`).toBe(value);
      }
    });
  }

  it('палитра-доска лежит в репозитории и открывается как статика', () => {
    expect(fs.existsSync(boardHtml)).toBe(true);
    expect(fs.existsSync(boardPng)).toBe(true);
    const board = fs.readFileSync(boardHtml, 'utf8');
    expect(board).toContain('--primary');
    /*
      Доска — входная точка для новых экранов, поэтому на ней обязаны быть
     families, из которых собираются статусы, и сами примеры ролей. Значения
      токенов проверяет таблица выше; здесь сторожим, что раздел не потеряли
      при перерисовке макета.
    */
    for (const token of [
      '--primary-soft',
      '--primary-soft-foreground',
      '--card-raised',
      '--success-soft',
      '--warning-soft',
      '--info-soft',
      '--destructive-soft',
    ]) {
      expect(board, token).toContain(token);
    }
    for (const sample of ['Администратор', 'Заблокирован', 'Активен']) {
      expect(board, sample).toContain(sample);
    }
  });

  for (const theme of ['light', 'dark', 'warm'] as const) {
    it(`${theme}: значения на доске совпадают с docs/ui-contract.md`, () => {
      const documented = documentedTokens()[theme];
      const board = boardTokens(theme);
      // Доска обязана покрывать все ключевые роли, иначе она снова станет
      // «картинкой про другое».
      for (const name of [
        'background',
        'card',
        'card-raised',
        'border',
        'input',
        'primary',
        'primary-soft',
        'primary-soft-foreground',
        'success-soft',
        'warning-soft',
        'info-soft',
        'destructive-soft',
        'destructive-soft-foreground',
      ]) {
        expect(board[name], `${theme}: доска не показывает ${name}`).toBe(
          documented[name],
        );
      }
    });
  }
});
