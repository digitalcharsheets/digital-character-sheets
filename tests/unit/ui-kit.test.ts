import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { buttonVariants } from '@/components/ui/button';
import { ALLOWANCES, KIT } from '@/components/ui/kit.registry';

/**
 * Страж кита: реестр, размеры, пары и палитра.
 *
 * Один файл вместо отдельного теста на элемент: правила — инварианты, данные —
 * `kit.registry.ts`, поэтому новый компонент добавляется строкой в реестр, а
 * не новым тестом. Размеры проверяются через `cva`, а не парсинг исходников:
 * переименовали вариант, не обновили реестр — красный.
 *
 * Палитра переехала сюда из `ui-color-guard.test.ts` (прежнее имя маркера —
 * `ui-color-guard: allow`); маркер строки теперь `ui-kit: allow — <причина>`.
 */

// ─── I1: состав папки ───────────────────────────────────────────────────────

const ROOT = process.cwd();
const KIT_DIR = path.join(ROOT, 'src/components/ui');

function filesInKit(): string[] {
  return fs
    .readdirSync(KIT_DIR)
    .filter((entry) => entry.endsWith('.tsx'))
    .sort();
}

function idsInRegistry(): string[] {
  return [...KIT.map((primitive) => primitive.id)].sort();
}

describe('реестр кита покрывает папку', () => {
  it('каждый components/ui/*.tsx имеет запись', () => {
    const missing = filesInKit()
      .map((file) => file.replace(/\.tsx$/, ''))
      .filter((id) => !idsInRegistry().includes(id));
    expect(missing).toEqual([]);
  });

  it('каждая запись указывает на существующий файл', () => {
    const missing = KIT.filter(
      (primitive) => !fs.existsSync(path.join(KIT_DIR, primitive.file)),
    ).map((primitive) => primitive.id);
    expect(missing).toEqual([]);
  });

  it('id не повторяются', () => {
    const ids = KIT.map((primitive) => primitive.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

// ─── I2: размеры совпадают с вариантами ─────────────────────────────────────

const button = KIT.find((primitive) => primitive.id === 'button');

/**
 * Реестр хранит имена строкой (данные), а `cva` ждёт union. Приводим на
 * границе: опечатка в имени проверяется тестом ниже, а не типом.
 */
type ButtonSize = NonNullable<Parameters<typeof buttonVariants>[0]>['size'];
const asButtonSize = (name: string) => name as ButtonSize;

describe('размеры Button совпадают с cva', () => {
  it('реестр описывает button', () => {
    expect(button).toBeDefined();
    expect(button?.sizes).toBeDefined();
  });

  for (const [name, classes] of Object.entries(button?.sizes?.text ?? {})) {
    it(`text «${name}» даёт объявленные классы`, () => {
      const produced = buttonVariants({ size: asButtonSize(name) });
      for (const className of classes) expect(produced).toContain(className);
      // Опечатка в имени не падает молча в `default`: у cva неизвестный
      // размер — это fallback, поэтому сверяем, что классы отличаются.
      if (name !== 'default') {
        expect(produced).not.toBe(
          buttonVariants({ size: asButtonSize('__missing__') }),
        );
      }
    });
  }

  for (const [name, classes] of Object.entries(button?.sizes?.icon ?? {})) {
    it(`icon «${name}» даёт объявленные классы`, () => {
      const produced = buttonVariants({ size: asButtonSize(name) });
      for (const className of classes) expect(produced).toContain(className);
    });
  }
});

describe('базовые высоты полей на месте', () => {
  for (const primitive of KIT) {
    if (!primitive.base?.length) continue;
    it(`${primitive.id}: ${primitive.base.join(' ')}`, () => {
      const source = fs.readFileSync(
        path.join(KIT_DIR, primitive.file),
        'utf8',
      );
      for (const className of primitive.base ?? []) {
        expect(source).toContain(className);
      }
    });
  }
});

// ─── I3: пары одной высоты ──────────────────────────────────────────────────

describe('пары «текст ↔ иконка» одной высоты', () => {
  for (const pair of button?.pairs ?? []) {
    it(`${pair.text} ↔ ${pair.icon}`, () => {
      const text = button?.sizes?.text?.[pair.text];
      const icon = button?.sizes?.icon?.[pair.icon];
      expect(text, `нет текстового размера ${pair.text}`).toBeDefined();
      expect(icon, `нет иконочного размера ${pair.icon}`).toBeDefined();
      expect([...(text ?? [])]).toEqual([...(icon ?? [])]);
    });
  }

  for (const name of button?.textOnly ?? []) {
    it(`text-only «${name}» существует и без пары`, () => {
      expect(button?.sizes?.text?.[name]).toBeDefined();
      const paired = (button?.pairs ?? []).some((pair) => pair.text === name);
      expect(paired).toBe(false);
    });
  }
});

// ─── Палитра: raw-цвета и опасный текст ─────────────────────────────────────

type Violation = {
  file: string;
  line: number;
  rule: 'palette' | 'danger-text' | 'literal-colour';
  match: string;
};

const PALETTE =
  /(?<![\w-])(?:bg|text|border|ring|fill|stroke)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|[1-9]00)(?![\w-])/g;
const DANGER_TEXT = /(?<![-A-Za-z0-9_])text-destructive(?![-A-Za-z0-9_])/g;
const HEX = /#[0-9a-fA-F]{3,8}\b/g;
const COLOUR_FN = /(?<![\w-])(?:rgba?|hsla?)\((?!\s*(?:var\(|\$\{))/g;

const ALLOWED_FILES = new Set([
  'src/app/global-error.tsx',
  'src/lib/qr-svg.ts',
  'src/app/layout.tsx',
  'src/app/manifest.ts',
]);
const ALLOWED_DIRS = ['src/lib/mail/templates/'];
const ALLOW_MARKER = 'ui-kit: allow';

function isProductionFile(file: string): boolean {
  if (!/\.(?:ts|tsx|css)$/.test(file)) return false;
  if (file.includes('/tests/') || /\.test\.(?:ts|tsx)$/.test(file))
    return false;
  if (ALLOWED_FILES.has(file)) return false;
  return !ALLOWED_DIRS.some((dir) => file.startsWith(dir));
}

/** Чистая функция для проверок: принимает текст и путь, отдаёт нарушения. */
export function scanColours(source: string, file: string): Violation[] {
  if (!isProductionFile(file)) return [];
  const violations: Violation[] = [];
  source.split('\n').forEach((line, index) => {
    const trimmed = line.trim();
    if (
      trimmed.startsWith('//') ||
      trimmed.startsWith('*') ||
      trimmed.startsWith('/*')
    )
      return;
    if (line.includes(ALLOW_MARKER)) return;
    for (const [rule, regex] of [
      ['palette', PALETTE],
      ['danger-text', DANGER_TEXT],
      ['literal-colour', HEX],
      ['literal-colour', COLOUR_FN],
    ] as const) {
      regex.lastIndex = 0;
      for (const match of line.matchAll(regex)) {
        violations.push({
          file,
          line: index + 1,
          rule,
          match: match[0],
        });
      }
    }
  });
  return violations;
}

function walk(dir: string, base: string, out: string[]): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        ['node_modules', '.next', '.git', 'test-results'].includes(entry.name)
      )
        continue;
      walk(full, base, out);
    } else {
      out.push(path.relative(base, full));
    }
  }
}

describe('гейт цветов src', () => {
  it('production-код не содержит raw-цветов и text-destructive', () => {
    const files: string[] = [];
    walk(path.join(ROOT, 'src'), ROOT, files);
    const violations = files.flatMap((file) =>
      scanColours(fs.readFileSync(path.join(ROOT, file), 'utf8'), file),
    );
    expect(
      violations.map((v) => `${v.file}:${v.line} ${v.rule} «${v.match}»`),
    ).toEqual([]);
  });

  it('ловит chromatic-классы Tailwind', () => {
    expect(scanColours('const x = "bg-red-500";', 'src/demo.tsx')).toEqual([
      expect.objectContaining({ rule: 'palette', match: 'bg-red-500' }),
    ]);
  });

  it('ловит сильный text-destructive, но не мягкую пару', () => {
    expect(
      scanColours('<div className="text-destructive" />', 'src/demo.tsx'),
    ).toHaveLength(1);
    expect(
      scanColours(
        '<div className="text-destructive-soft-foreground" />',
        'src/demo.tsx',
      ),
    ).toEqual([]);
  });

  it('не считает токеновые hsl(var(...)) и разрешает маркер', () => {
    expect(scanColours('color: hsl(var(--success));', 'src/demo.css')).toEqual(
      [],
    );
    expect(
      scanColours(
        'color: hsl(24 75% 38%); /* ui-kit: allow — игровая шкала */',
        'src/demo.css',
      ),
    ).toEqual([]);
  });

  it('не трогает standalone-файлы из allowlist', () => {
    expect(
      scanColours(
        '<p className="bg-slate-100 text-[#fff]" />',
        'src/app/global-error.tsx',
      ),
    ).toEqual([]);
  });
});

// ─── I4: height-классы у Button и I5: сырые контролы ────────────────────────

const CORE_PREFIXES = [
  'src/app/',
  'src/components/',
  'src/context/',
  'src/hooks/',
  'src/lib/',
];

/**
 * Гейт смотрит только ядро: `src/games/<id>/**` — территория плагина, его
 * раскладка живёт в `sheet.module.css`, и ядро не вправе диктовать листу
 * размеры (`_NEW_GAMEKIT_PROMPT.md`, D8 в `_NEW_UIKIT_PROMPT.md`).
 */
export function isCoreFile(file: string): boolean {
  if (file.startsWith('src/components/ui/')) return false;
  if (CORE_PREFIXES.some((prefix) => file.startsWith(prefix))) return true;
  if (file.startsWith('src/games/shared/')) return true;
  return /^src\/games\/plugin-[^/]+\.ts$/.test(file);
}

/** Открывающий JSX-тег от `<Button` до `>`, с учётом строк и `{}`. */
export function openingTag(source: string, start: number): string | null {
  let depth = 0;
  let quote: string | null = null;
  for (let i = start; i < source.length; i += 1) {
    const char = source[i];
    if (quote) {
      if (char === '\\') {
        i += 1;
        continue;
      }
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      continue;
    }
    if (char === '{') {
      depth += 1;
      continue;
    }
    if (char === '}') {
      depth -= 1;
      continue;
    }
    if (char === '>' && depth === 0) return source.slice(start, i + 1);
  }
  return null;
}

const HEIGHT_CLASS = /(?<![\w-])(?:sm:|md:|max-sm:|max-md:|lg:|xl:)?h-\d/;
const RAW_CONTROL = /<(button|input|select|textarea)(?=[\s>])/g;

/** Сколько `Button` в файле несут height-класс (ядро; игры — ноль). */
export function countButtonHeights(source: string, file: string): number {
  if (!isCoreFile(file)) return 0;
  let count = 0;
  let index = source.indexOf('<Button');
  while (index !== -1) {
    const tag = openingTag(source, index);
    if (tag && HEIGHT_CLASS.test(tag)) count += 1;
    index = source.indexOf('<Button', index + '<Button'.length);
  }
  return count;
}

/** Сколько сырых контролов в файле (ядро; игры — ноль). */
export function countRawControls(source: string, file: string): number {
  if (!isCoreFile(file)) return 0;
  return [...source.matchAll(RAW_CONTROL)].length;
}

function countsByFile(
  files: string[],
  count: (source: string, file: string) => number,
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const file of files) {
    const value = count(
      fs.readFileSync(path.join(ROOT, file), 'utf8'),
      file.split(path.sep).join('/'),
    );
    if (value > 0) result[file.split(path.sep).join('/')] = value;
  }
  return result;
}

function expectedCounts(
  allowances: readonly { file: string; count: number }[],
) {
  return Object.fromEntries(allowances.map((item) => [item.file, item.count]));
}

describe('height-классы у Button: только ядро и только по allowance', () => {
  it('фактические счётчики совпадают с реестром', () => {
    const files: string[] = [];
    walk(path.join(ROOT, 'src'), ROOT, files);
    const tsx = files.filter((file) => file.endsWith('.tsx'));
    const actual = countsByFile(tsx, countButtonHeights);
    expect(actual).toEqual(expectedCounts(ALLOWANCES.buttonHeights));
  });

  it('нарушение в игре гейт не роняет', () => {
    expect(
      countButtonHeights(
        '<Button className="h-5" />',
        'src/games/some-game/x.tsx',
      ),
    ).toBe(0);
  });
});

describe('сырые контролы: только ядро и только по allowance', () => {
  it('фактические счётчики совпадают с реестром', () => {
    const files: string[] = [];
    walk(path.join(ROOT, 'src'), ROOT, files);
    const sources = files.filter(
      (file) => file.endsWith('.tsx') || file.endsWith('.ts'),
    );
    const actual = countsByFile(sources, countRawControls);
    expect(actual).toEqual(expectedCounts(ALLOWANCES.rawControls));
  });

  it('нарушение в игре гейт не роняет', () => {
    expect(countRawControls('<button />', 'src/games/some-game/x.tsx')).toBe(0);
    expect(countRawControls('<button />', 'src/components/x.tsx')).toBe(1);
  });
});
