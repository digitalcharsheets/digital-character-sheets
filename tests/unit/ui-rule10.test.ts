import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { isCoreFile, walk } from '@tests/support/ui-core';

/**
 * ─── LANDMARK: RULE 10 GATE ────────────────────────────────────────────────
 * Акцентный текст на `--card`/`--background`/`bg-primary/10` в тёмной теме
 * даёт 2.7–3.1:1, поэтому ядро и kit-примитивы не должны использовать bare
 * `text-primary`. Полный список ролей и контрастных пар — в
 * `docs/ui-contract.md` и `tests/unit/theme-contrast.test.ts`; живой axe-гейт
 * тёмной/тёплой тем — в `tests/visual/a11y.spec.ts`.
 *
 * Файл выделен из `ui-kit.test.ts`, чтобы каждый страж оставался в пределах
 * лимита раскладки тестов (400 строк) и проверял один домен.
 */

const ROOT = process.cwd();

// ─── Rule 10: акцентный текст — не bare `text-primary` ───────────────────────

/**
 * `docs/ui-contract.md`, Rule 10: акцентный текст на `--card`/`--background`
 * идёт `text-primary-soft-foreground`. В тёмной теме `primary` на карточке —
 * 2.78:1, на фоне — 3.12:1, на `bg-primary/15` — 2.74:1; a11y-гейт это видит
 * (`color-contrast`), а этот страж не даёт вернуть сырой класс в ядро.
 *
 * `text-primary` допустим только с суффиксом `-foreground`/`-soft` (пары
 * `text-primary-foreground`, `text-primary-soft-foreground`) или с
 * opacity-модификатором `/N`. `hover:`/`group-hover:`/`dark:` и прочие
 * префиксы не спасают: цвет всё равно `primary`.
 */
const BARE_TEXT_PRIMARY =
  /(?<![\w-])text-primary(?!-foreground(?![-\w])|-soft(?:-foreground)?(?![-\w])|\/)/g;

export interface BareTextPrimaryViolation {
  file: string;
  line: number;
  match: string;
}

/**
 * Исключения Rule 10 в ядре. Запись допустима только с причиной, почему
 * `text-primary` нельзя заменить.
 *
 * `NoteButton` — единственное исключение и только для иконки: в играх
 * `--primary` переопределён темой редакции (`games-ui-standards.test.ts`
 * проверяет accent на card/background ≥ 3:1, минимум 4.11:1), а в ядре
 * 3.12:1 на фоне проходит порог нетекстового элемента 3:1. Это не текст:
 * если заметка когда-нибудь станет текстовой, цвет обязан стать
 * `text-primary-soft-foreground`.
 */
export const BARE_TEXT_PRIMARY_ALLOWANCES: readonly {
  file: string;
  reason: string;
}[] = [
  {
    file: 'src/components/ui/note-button.tsx',
    reason:
      'иконка заметки, не текст: accent темы игры проверен на ≥3:1 (мин. 4.11:1), в ядре 3.12:1 на фоне; для текста — только soft-foreground',
  },
];

/**
 * Диапазоны комментариев: строчных, блочных и JSX-комментариев. `text-primary`
 * в пояснении — проза, а не класс. Строки и шаблоны пропускаются, чтобы URL и
 * glob-маски не считались комментарием; `${…}` внутри шаблонной строки
 * разбирается как код.
 */
function commentRanges(source: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const length = source.length;
  let index = 0;

  function skipString(quote: string): void {
    index += 1;
    while (index < length) {
      if (source[index] === '\\') {
        index += 2;
        continue;
      }
      if (source[index] === quote) {
        index += 1;
        return;
      }
      index += 1;
    }
  }

  function scanTemplate(): void {
    index += 1;
    while (index < length) {
      const char = source[index];
      if (char === '\\') {
        index += 2;
        continue;
      }
      if (char === '`') {
        index += 1;
        return;
      }
      if (char === '$' && source[index + 1] === '{') {
        index += 2;
        scanCode(true);
        continue;
      }
      index += 1;
    }
  }

  function scanCode(stopAtBrace: boolean): void {
    let depth = 0;
    while (index < length) {
      const char = source[index];
      if (char === "'" || char === '"') {
        skipString(char);
        continue;
      }
      if (char === '`') {
        scanTemplate();
        continue;
      }
      if (char === '/' && source[index + 1] === '/') {
        const start = index;
        index += 2;
        while (index < length && source[index] !== '\n') index += 1;
        ranges.push([start, index]);
        continue;
      }
      if (char === '/' && source[index + 1] === '*') {
        const start = index;
        index += 2;
        while (
          index < length &&
          !(source[index] === '*' && source[index + 1] === '/')
        )
          index += 1;
        index = Math.min(length, index + 2);
        ranges.push([start, index]);
        continue;
      }
      if (stopAtBrace) {
        if (char === '{') depth += 1;
        else if (char === '}') {
          if (depth === 0) {
            index += 1;
            return;
          }
          depth -= 1;
        }
      }
      index += 1;
    }
  }

  scanCode(false);
  return ranges;
}

function lineAt(source: string, position: number): number {
  let line = 1;
  for (let index = 0; index < position; index += 1) {
    if (source[index] === '\n') line += 1;
  }
  return line;
}

/**
 * Ядро для Rule 10 — то же, что у прочих стражей (`isCoreFile`), плюс
 * `src/components/ui/`: примитивы кита задают акцентные токены всему
 * приложению (`button.tsx`, `narrative-markdown.tsx`), поэтому исключать их
 * нельзя. Игры (`src/games/<id>/**`) — территория плагинов.
 */
export function isRule10CoreFile(file: string): boolean {
  if (!/\.(?:ts|tsx)$/.test(file)) return false;
  if (file.includes('/tests/') || /\.test\.(?:ts|tsx)$/.test(file))
    return false;
  return isCoreFile(file) || file.startsWith('src/components/ui/');
}

/** Чистая функция для проверки: принимает текст и путь, отдаёт нарушения. */
export function scanBareTextPrimary(
  source: string,
  file: string,
): BareTextPrimaryViolation[] {
  const normalized = file.split(path.sep).join('/');
  if (!isRule10CoreFile(normalized)) return [];
  const comments = commentRanges(source);
  return [...source.matchAll(BARE_TEXT_PRIMARY)]
    .filter((match) => {
      const position = match.index ?? 0;
      return !comments.some(
        ([start, end]) => position >= start && position < end,
      );
    })
    .map((match) => ({
      file: normalized,
      line: lineAt(source, match.index ?? 0),
      match: match[0],
    }));
}

describe('Rule 10: в ядре нет bare text-primary', () => {
  it('production-код ядра не содержит сырого text-primary', () => {
    const files: string[] = [];
    walk(path.join(ROOT, 'src'), ROOT, files);
    const allowed = new Set(
      BARE_TEXT_PRIMARY_ALLOWANCES.map((item) => item.file),
    );
    const violations = files
      .flatMap((file) => {
        const normalized = file.split(path.sep).join('/');
        if (allowed.has(normalized)) return [];
        return scanBareTextPrimary(
          fs.readFileSync(path.join(ROOT, file), 'utf8'),
          normalized,
        );
      })
      .map((violation) => `${violation.file}:${violation.line}`);
    expect(
      violations,
      'акцентный текст на карточке/фоне — text-primary-soft-foreground (Rule 10)',
    ).toEqual([]);
  });

  it('allowance-лист Rule 10 обоснован', () => {
    for (const item of BARE_TEXT_PRIMARY_ALLOWANCES) {
      expect(item.reason.trim(), `${item.file}: нужна причина`).not.toBe('');
      expect(fs.existsSync(path.join(ROOT, item.file)), item.file).toBe(true);
    }
  });

  it('ловит сырой text-primary, включая префиксы и неизвестные суффиксы', () => {
    expect(
      scanBareTextPrimary(
        '<a className="text-primary hover:text-primary">x</a>',
        'src/components/demo.tsx',
      ),
    ).toEqual([
      { file: 'src/components/demo.tsx', line: 1, match: 'text-primary' },
      { file: 'src/components/demo.tsx', line: 1, match: 'text-primary' },
    ]);
    expect(
      scanBareTextPrimary(
        '<span className="bg-primary/15 text-primary-500" />',
        'src/components/demo.tsx',
      ),
    ).toEqual([
      { file: 'src/components/demo.tsx', line: 1, match: 'text-primary' },
    ]);
  });

  it('разрешает foreground-пары, -soft и opacity-модификатор', () => {
    expect(
      scanBareTextPrimary(
        '<a className="text-primary-foreground text-primary-soft-foreground text-primary-soft text-primary/70" />',
        'src/components/demo.tsx',
      ),
    ).toEqual([]);
  });

  it('игнорирует комментарии, но не строки с URL и шаблоны', () => {
    const source = [
      '// text-primary в строчном комментарии',
      '/* text-primary в блочном комментарии */',
      '{/* text-primary в JSX-комментарии */}',
      '<a href="https://example.com" className="text-primary">x</a>',
      "const glob = 'src/**/*.ts'; const cls = 'text-primary';",
      'const url = `${base}${q ? `?${q}` : ""}`; const c = "text-primary";',
      '<span className={"text-primary"} />',
    ].join('\n');
    expect(scanBareTextPrimary(source, 'src/components/demo.tsx')).toEqual([
      { file: 'src/components/demo.tsx', line: 4, match: 'text-primary' },
      { file: 'src/components/demo.tsx', line: 5, match: 'text-primary' },
      { file: 'src/components/demo.tsx', line: 6, match: 'text-primary' },
      { file: 'src/components/demo.tsx', line: 7, match: 'text-primary' },
    ]);
  });

  it('сканирует ядро и kit-примитивы, но не игры и не тесты', () => {
    expect(
      scanBareTextPrimary(
        '<a className="text-primary" />',
        'src/components/ui/button.tsx',
      ),
    ).toHaveLength(1);
    expect(
      scanBareTextPrimary(
        '<a className="text-primary" />',
        'src/games/some-game/sections/combat-section.tsx',
      ),
    ).toEqual([]);
    expect(
      scanBareTextPrimary(
        '<a className="text-primary" />',
        'src/components/demo.test.tsx',
      ),
    ).toEqual([]);
  });
});
