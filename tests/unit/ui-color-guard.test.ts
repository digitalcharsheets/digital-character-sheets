import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Гейт палитры: production-код `src/` не должен содержать raw-цветов и
 * сильного `text-destructive`. Источник правил — `docs/ui-contract.md`
 * (раздел «Rules»); тест ловит то, что не видит визуальный набор, потому что
 * мелкий бейдж/иконка проходят под порогом diff.
 *
 * Исключения: файлы, которые рендерятся вне темы приложения (ошибка,
 * письма, QR, бренд), и строки с маркером `ui-color-guard: allow`.
 */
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
const ALLOW_MARKER = 'ui-color-guard: allow';

function isProductionFile(file: string): boolean {
  if (!/\.(?:ts|tsx|css)$/.test(file)) return false;
  if (file.includes('/tests/') || /\.test\.(?:ts|tsx)$/.test(file))
    return false;
  if (ALLOWED_FILES.has(file)) return false;
  return !ALLOWED_DIRS.some((dir) => file.startsWith(dir));
}

/** Чистая функция для проверок: принимает текст и путь, отдаёт нарушения. */
export function scanText(source: string, file: string): Violation[] {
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

function walk(dir: string, root: string, out: string[]): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        ['node_modules', '.next', '.git', 'test-results'].includes(entry.name)
      )
        continue;
      walk(full, root, out);
    } else {
      out.push(path.relative(root, full));
    }
  }
}

describe('гейт цветов src', () => {
  it('production-код не содержит raw-цветов и text-destructive', () => {
    const root = process.cwd();
    const files: string[] = [];
    walk(path.join(root, 'src'), root, files);
    const violations = files.flatMap((file) =>
      scanText(fs.readFileSync(path.join(root, file), 'utf8'), file),
    );
    expect(
      violations.map((v) => `${v.file}:${v.line} ${v.rule} «${v.match}»`),
    ).toEqual([]);
  });

  it('ловит chromatic-классы Tailwind', () => {
    expect(scanText('const x = "bg-red-500";', 'src/demo.tsx')).toEqual([
      expect.objectContaining({ rule: 'palette', match: 'bg-red-500' }),
    ]);
  });

  it('ловит сильный text-destructive, но не мягкую пару', () => {
    expect(
      scanText('<div className="text-destructive" />', 'src/demo.tsx'),
    ).toHaveLength(1);
    expect(
      scanText(
        '<div className="text-destructive-soft-foreground" />',
        'src/demo.tsx',
      ),
    ).toEqual([]);
  });

  it('не считает токеновые hsl(var(...)) и разрешает маркер', () => {
    expect(scanText('color: hsl(var(--success));', 'src/demo.css')).toEqual([]);
    expect(
      scanText(
        'color: hsl(24 75% 38%); /* ui-color-guard: allow — игровая шкала */',
        'src/demo.css',
      ),
    ).toEqual([]);
  });

  it('не трогает standalone-файлы из allowlist', () => {
    expect(
      scanText(
        '<p className="bg-slate-100 text-[#fff]" />',
        'src/app/global-error.tsx',
      ),
    ).toEqual([]);
  });
});
