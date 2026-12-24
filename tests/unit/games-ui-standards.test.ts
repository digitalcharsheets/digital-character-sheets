import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { contrast } from '@tests/support/ui-contrast';

/**
 * ─── LANDMARK: GAME SHEET UI STANDARDS ─────────────────────────────────────
 * Два стандарта листов, общие для всех редакций:
 *
 * 1. Иконка заметки — только `NoteButton` (`src/components/ui/note-button.tsx`):
 *    ghost без фона, пусто — `muted-foreground`, записано — `primary` игры.
 *    Никаких `secondary`-подложек и `text-primary`-костылей в триггерах.
 * 2. Кнопка «Добавить» — только `AddButton` (`src/components/ui/add-button.tsx`)
 *    с явным `editing`: просмотр — outline, правка — primary. Единственное
 *    исключение — «+» вдохновения в шапке D&D: это счётчик, а не Add.
 *
 * Гейт статический: читает TSX игр и общих секций листа. Геометрию (24/40,
 * 16/32), прозрачный фон и цвета в браузере дополнительно проверяют
 * визуальные спеки редакций. Тест не импортирует игры, поэтому остаётся
 * host-level и не требует исключений в раскладке тестов.
 */

const ROOT = process.cwd();
const SCAN_DIRS = ['src/games', 'src/components/sheets'];
const TASK_TOKEN = '(?:Add|add)';

interface Violation {
  file: string;
  line: number;
  kind: string;
  detail: string;
}

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'tests' || entry.name === '__screenshots__') continue;
      walk(full, out);
    } else if (entry.name.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

function lineOf(source: string, index: number): number {
  return source.slice(0, index).split('\n').length;
}

/** Открывающий тег от `<Name` до `>`, с учётом строк и `{}`-выражений. */
function openingTag(source: string, start: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = start; i < source.length; i += 1) {
    const char = source[i];
    if (quote) {
      if (char === '\\') i += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char;
      continue;
    }
    if (char === '{') depth += 1;
    else if (char === '}') depth -= 1;
    else if (char === '>' && depth === 0) return source.slice(start, i + 1);
  }
  return source.slice(start);
}

function scanSource(source: string, file: string): Violation[] {
  const violations: Violation[] = [];

  // ── 1. Заметки: каждый Popover-триггер заметки обязан быть NoteButton. ──
  for (const match of source.matchAll(/<PopoverTrigger\s+asChild>/g)) {
    const start = match.index ?? 0;
    const triggerEnd = source.indexOf('</PopoverTrigger>', start);
    if (triggerEnd === -1) continue;
    const trigger = source.slice(start, triggerEnd);
    const popoverEnd = source.indexOf('</Popover>', triggerEnd);
    const content = source.slice(
      triggerEnd,
      popoverEnd === -1 ? triggerEnd + 1400 : popoverEnd,
    );
    const isNotePopover =
      /notes|Notes/.test(trigger) ||
      (/<Textarea\b/.test(content) && /notes|Notes/.test(content));
    if (!isNotePopover) continue;
    if (!/<NoteButton\b/.test(trigger)) {
      violations.push({
        file,
        line: lineOf(source, start),
        kind: 'note-trigger',
        detail:
          'триггер заметки должен быть <NoteButton>, а не Button/MicroButton/TinyIcon',
      });
    }
  }

  // ── 2. NoteButton: состояние заметки передаётся явно. ──
  for (const match of source.matchAll(/<NoteButton\b/g)) {
    const start = match.index ?? 0;
    const tag = openingTag(source, start);
    if (!/\bhasNote\b/.test(tag)) {
      violations.push({
        file,
        line: lineOf(source, start),
        kind: 'note-state',
        detail: 'у <NoteButton> должен быть явный hasNote',
      });
    }
  }

  // ── 3. Add: каждый Add-блок — AddButton с явным editing. ──
  for (const match of source.matchAll(/<Button\b/g)) {
    const start = match.index ?? 0;
    const tag = openingTag(source, start);
    const close = source.indexOf('</Button>', start);
    const block = close === -1 ? tag : source.slice(start, close + 9);
    const isAdd =
      /<Plus(?:Circle)?\b/.test(block) ||
      new RegExp(
        `t\\(\\s*['"\`][^'"\`]*${TASK_TOKEN}[^'"\`]*['"\`]\\s*\\)`,
      ).test(block) ||
      /aria-label=\{t\([^)]*add/i.test(tag);
    if (!isAdd) continue;
    // Не-Add «+» на листах: счётчик вдохновения в шапке D&D и «Spend XP»
    // (расход, а не добавление; «+» лишь обозначает операцию).
    if (
      file.endsWith('/slots/header.tsx') &&
      block.includes("t('common.increase')")
    ) {
      continue;
    }
    if (
      file.endsWith('/progression-section.tsx') &&
      block.includes('spendXp')
    ) {
      continue;
    }
    violations.push({
      file,
      line: lineOf(source, start),
      kind: 'add-button',
      detail:
        'Add-кнопка должна быть <AddButton editing={…}>, а не <Button>/<MicroButton>',
    });
  }

  for (const match of source.matchAll(/<AddButton\b/g)) {
    const start = match.index ?? 0;
    const tag = openingTag(source, start);
    if (!/\bediting\b/.test(tag)) {
      violations.push({
        file,
        line: lineOf(source, start),
        kind: 'add-state',
        detail: 'у <AddButton> должен быть явный editing',
      });
    }
  }

  return violations;
}

const files = SCAN_DIRS.flatMap((dir) => walk(path.join(ROOT, dir)));

describe('стандарты листов: заметки и «Добавить»', () => {
  it('триггеры заметок используют NoteButton, Add-кнопки — AddButton', () => {
    const violations = files.flatMap((absolute) =>
      scanSource(
        fs.readFileSync(absolute, 'utf8'),
        path.relative(ROOT, absolute),
      ),
    );
    expect(
      violations.map(
        (entry) =>
          `${entry.file}:${entry.line} [${entry.kind}] ${entry.detail}`,
      ),
    ).toEqual([]);
  });

  it('иконка заметки читаема в каждой теме игры: accent и muted ≥ 3:1', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/app/globals.css'), 'utf8');
    const cssBlock = (selector: string): Record<string, string> => {
      const escaped = selector.replace('.', '\\.');
      const block = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css);
      if (!block) throw new Error(`нет блока ${selector}`);
      return Object.fromEntries(
        [...block[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map((match) => [
          match[1],
          match[2].trim(),
        ]),
      );
    };
    const core: Record<string, Record<string, string>> = {
      light: cssBlock(':root'),
      dark: cssBlock('.dark'),
      warm: cssBlock('.warm'),
    };
    const gamesDir = path.join(ROOT, 'src/games');
    const gameIds = fs
      .readdirSync(gamesDir, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isDirectory() &&
          fs.existsSync(path.join(gamesDir, entry.name, 'plugin.json')),
      )
      .map((entry) => entry.name);

    const failures: string[] = [];
    for (const game of gameIds) {
      const manifest = JSON.parse(
        fs.readFileSync(path.join(gamesDir, game, 'plugin.json'), 'utf8'),
      ) as {
        ui?: { theme?: { tokens?: Record<string, Record<string, string>> } };
      };
      const themeTokens = manifest.ui?.theme?.tokens ?? {};
      for (const theme of ['light', 'dark', 'warm']) {
        const base = core[theme];
        const tokens = themeTokens[theme] ?? {};
        const primary = tokens.primary ?? base.primary;
        const muted = tokens['muted-foreground'] ?? base['muted-foreground'];
        for (const surface of ['card', 'background']) {
          const background = tokens[surface] ?? base[surface];
          for (const [name, foreground] of [
            ['primary', primary],
            ['muted-foreground', muted],
          ] as const) {
            const ratio = contrast(foreground, background);
            if (ratio < 3) {
              failures.push(
                `${game} ${theme}: ${name} на ${surface} = ${ratio.toFixed(2)}:1`,
              );
            }
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });
});
