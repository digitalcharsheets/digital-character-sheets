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
    expect(fs.readFileSync(boardHtml, 'utf8')).toContain('--primary');
  });
});
