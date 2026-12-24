import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { contrastRgb, rgb } from './ui-contrast';

/**
 * ─── LANDMARK: UI CONTRACT TEST HELPERS ────────────────────────────────────
 * Общие чтения и расчёты для `tests/unit/ui-contract.test.ts` (токены и проза
 * контракта) и `tests/unit/ui-board.test.ts` (доска): разбор `globals.css`,
 * `docs/ui-contract.md` и `public/ui/theme-palette.html`, контраст по тем же
 * формулам, что в `theme-contrast.test.ts`, и доступ к блокам доски.
 *
 * Файлы читаются один раз на импорт: оба теста проверяют одни и те же
 * артефакты, поэтому второй парсер только разошёлся бы с первым.
 */
export const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

export const CSS = fs.readFileSync(
  path.join(ROOT, 'src/app/globals.css'),
  'utf8',
);
export const DOC = fs.readFileSync(
  path.join(ROOT, 'docs/ui-contract.md'),
  'utf8',
);
/** Проза контракта без переносов: фразы и числа ищем независимо от вёрстки. */
export const DOC_FLAT = DOC.replace(/\s+/g, ' ');
export const BOARD_HTML_PATH = path.join(ROOT, 'public/ui/theme-palette.html');
export const BOARD_PNG_PATH = path.join(ROOT, 'public/ui/theme-palette.png');
export const BOARD = fs.readFileSync(BOARD_HTML_PATH, 'utf8');
export const PACKAGE_JSON = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'),
) as { version?: string };

export type Theme = 'light' | 'dark' | 'warm';
export type Tokens = Record<string, string>;

export const THEMES: Theme[] = ['light', 'dark', 'warm'];

export const SELECTORS: Record<Theme, string> = {
  light: ':root',
  dark: '.dark',
  warm: '.warm',
};

/** Токены темы из `globals.css`: значением остаётся HSL-триплет. */
export function cssTokens(selector: string): Tokens {
  const block = new RegExp(
    `${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`,
  ).exec(CSS);
  if (!block) throw new Error(`нет блока ${selector}`);
  return Object.fromEntries(
    [...block[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map((match) => [
      match[1],
      match[2].trim(),
    ]),
  );
}

/** JSON `ui-tokens` из `docs/ui-contract.md`: единственный ручной список ролей. */
export function documentedTokens(): Record<Theme, Tokens> {
  const block =
    /<!-- ui-tokens -->\s*```json\s*([\s\S]*?)\s*```\s*<!-- \/ui-tokens -->/.exec(
      DOC,
    );
  if (!block) throw new Error('в docs/ui-contract.md нет блока ui-tokens');
  return JSON.parse(block[1]) as Record<Theme, Tokens>;
}

/**
 * Переменные доски — её локальные имена. Сверяем все 26 документированных
 * токенов: `--bg`/`--fg` — это background/foreground, остальные совпадают по
 * имени (включая `secondary`, `secondary-foreground` и `primary-foreground`).
 */
export const BOARD_ALIASES: Record<string, string> = {
  bg: 'background',
  fg: 'foreground',
  card: 'card',
  'card-raised': 'card-raised',
  'muted-foreground': 'muted-foreground',
  border: 'border',
  input: 'input',
  ring: 'ring',
  primary: 'primary',
  'primary-foreground': 'primary-foreground',
  'primary-soft': 'primary-soft',
  'primary-soft-foreground': 'primary-soft-foreground',
  secondary: 'secondary',
  'secondary-foreground': 'secondary-foreground',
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

/** Роли, которые обязаны быть и в JSON контракта, и на доске. */
export const REQUIRED_TOKENS = Object.values(BOARD_ALIASES);

/** Блоки стандартов, которые обязана нести доска (порядок как на доске). */
export const BOARD_BLOCKS = [
  'mobile-windows',
  'stepper',
  'notes-add',
  'banners-sticky',
  'anatomy',
] as const;

/** Разделы контракта, которые обязаны существовать (заголовки как в docs). */
export const DOC_HEADINGS = [
  '## Mobile windows: dashboard tables and characters',
  '## Steppers (sheet counters)',
  '## Notes and Add on sheets',
  '## Banners, sticky and fixed layers',
  '### Rule 10 gate',
] as const;

/** Значения токенов, реально нарисованные на доске в блоке темы. */
export function boardTokens(theme: Theme): Tokens {
  const block = new RegExp(`\\.${theme}\\s*\\{([^}]*)\\}`).exec(BOARD);
  if (!block) throw new Error(`на доске нет блока .${theme}`);
  const values = Object.fromEntries(
    [...block[1].matchAll(/--([\w-]+):\s*hsl\(([^)]+)\)/g)].map((match) => [
      match[1],
      match[2].trim(),
    ]),
  );
  return Object.fromEntries(
    Object.entries(BOARD_ALIASES)
      .filter(([alias]) => values[alias] !== undefined)
      .map(([alias, token]) => [token, values[alias]]),
  );
}

/** Секция темы на доске: внутри нет вложенных `<section>`, режем до первой. */
export function boardTheme(theme: Theme): string {
  const match = new RegExp(
    `<section class="theme ${theme}">([\\s\\S]*?)</section>`,
  ).exec(BOARD);
  if (!match) throw new Error(`на доске нет секции темы ${theme}`);
  return match[0];
}

/** Блок стандарта на доске по `data-board-block`. */
export function boardBlock(id: string): string {
  const match = new RegExp(
    `<section[^>]*data-board-block="${id}"[\\s\\S]*?</section>`,
  ).exec(BOARD);
  if (!match) throw new Error(`на доске нет блока ${id}`);
  return match[0];
}

/** Текст доски без разметки: проверяем смысл, а не конкретные теги. */
export function plain(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Тот же контраст, что в `theme-contrast.test.ts` (общий `ui-contrast.ts`). */
export { contrast } from './ui-contrast';

/** `bg-primary/<alpha>` поверх фона: альфа-смесь в sRGB, как её видит axe. */
export function compositeContrast(
  theme: Theme,
  foregroundToken: string,
  alpha: number,
  surfaceToken: string,
): number {
  const vars = cssTokens(SELECTORS[theme]);
  const fg = rgb(vars[foregroundToken]);
  const surface = rgb(vars[surfaceToken]);
  const primary = rgb(vars.primary);
  const blended = primary.map(
    (channel, index) => channel * alpha + surface[index] * (1 - alpha),
  ) as [number, number, number];
  return contrastRgb(fg, blended);
}

export function rounded(ratio: number): string {
  return (Math.round(ratio * 100) / 100).toFixed(2);
}

/** Строка «light / dark / warm» в том порядке, в котором её пишет проза. */
export function tuple(compute: (theme: Theme) => number): string {
  return THEMES.map((theme) => rounded(compute(theme))).join(' / ');
}
