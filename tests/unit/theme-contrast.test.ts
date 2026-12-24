import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  blend,
  contrast,
  contrastRgb,
  hsl,
  rgb,
} from '@tests/support/ui-contrast';

/**
 * Контраст тем ядра: значения читаются из `src/app/globals.css`, поэтому
 * таблица §5.6 трекера и код не могут разойтись. Проверяем только пары,
 * у которых есть требование WCAG: обычный текст 4.5:1, границы полей 3:1.
 */
type Theme = 'light' | 'warm' | 'dark';
type Vars = Record<string, string>;

const cssPath = path.join(process.cwd(), 'src/app/globals.css');
const css = fs.readFileSync(cssPath, 'utf8');

function varsFor(selector: string): Vars {
  const vars: Vars = {};
  const pattern = new RegExp(
    `${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`,
    'g',
  );
  let found = false;
  for (const block of css.matchAll(pattern)) {
    found = true;
    for (const match of block[1].matchAll(/--([\w-]+):\s*([^;]+);/g)) {
      vars[match[1]] = match[2].trim();
    }
  }
  if (!found) throw new Error(`не найден блок ${selector}`);
  return vars;
}

const themes: Record<Theme, Vars> = {
  light: varsFor(':root'),
  warm: varsFor('.warm'),
  dark: varsFor('.dark'),
};

const textPairs: Array<[string, string, string]> = [
  ['background', 'foreground', 'фон / текст'],
  ['card', 'foreground', 'карточка / текст'],
  ['card-raised', 'foreground', 'приподнятая карточка / текст'],
  ['muted-foreground', 'background', 'muted-текст / фон'],
  ['muted-foreground', 'card', 'muted-текст / карточка'],
  ['muted-foreground', 'card-raised', 'muted-текст / приподнятая карточка'],
  ['primary', 'primary-foreground', 'primary / primary-foreground'],
  ['primary-soft', 'primary-soft-foreground', 'primary-soft / fg'],
  // Rule 10: `text-primary` в тёмной теме не дотягивает до 4.5:1 (2.78 на
  // карточке и 3.12 на фоне), поэтому акцентный текст идёт мягким
  // primary-foreground. Пара нужна на всех поверхностях, где он встречается:
  // карточка/фон/приподнятая карточка/popover.
  ['primary-soft-foreground', 'background', 'primary-soft-fg / фон'],
  ['primary-soft-foreground', 'card', 'primary-soft-fg / карточка'],
  [
    'primary-soft-foreground',
    'card-raised',
    'primary-soft-fg / приподнятая карточка',
  ],
  ['primary-soft-foreground', 'popover', 'primary-soft-fg / popover'],
  ['destructive', 'destructive-foreground', 'destructive / foreground'],
  ['success-soft', 'success-soft-foreground', 'success-soft / fg'],
  ['warning-soft', 'warning-soft-foreground', 'warning-soft / fg'],
  ['info-soft', 'info-soft-foreground', 'info-soft / fg'],
  ['destructive-soft', 'destructive-soft-foreground', 'destructive-soft / fg'],
  ['destructive-soft-foreground', 'card', 'danger-текст / карточка'],
  ['destructive-soft-foreground', 'background', 'danger-текст / фон'],
];

/**
 * Композитные поверхности ядра: `bg-primary/10` (иконки и бейджи, в том числе
 * бейдж «Saved» на карточке), `bg-primary/15` (выполненный шаг мастера),
 * `bg-primary/5` (баннер черновика). `text-primary` на них в тёмной теме даёт
 * 2.74–3.00:1; мягкий primary-foreground держит порог во всех трёх темах.
 */
const alphaPairs: Array<[string, number, string, string]> = [
  [
    'primary-soft-foreground',
    0.05,
    'background',
    'primary-soft-fg / primary-5 над фоном',
  ],
  [
    'primary-soft-foreground',
    0.1,
    'background',
    'primary-soft-fg / primary-10 над фоном',
  ],
  [
    'primary-soft-foreground',
    0.1,
    'card',
    'primary-soft-fg / primary-10 над карточкой',
  ],
  [
    'primary-soft-foreground',
    0.15,
    'background',
    'primary-soft-fg / primary-15 над фоном',
  ],
];

describe('контраст трёх тем ядра', () => {
  for (const [theme, vars] of Object.entries(themes) as Array<[Theme, Vars]>) {
    for (const [fg, bg, label] of textPairs) {
      it(`${theme}: ${label} ≥ 4.5:1`, () => {
        const ratio = contrast(vars[fg], vars[bg]);
        expect(
          Math.round(ratio * 100) / 100,
          `${theme} ${fg}/${bg} = ${ratio.toFixed(2)}`,
        ).toBeGreaterThanOrEqual(4.5);
      });
    }

    for (const [fg, alpha, bg, label] of alphaPairs) {
      it(`${theme}: ${label} ≥ 4.5:1`, () => {
        const ratio = contrastRgb(
          rgb(vars[fg]),
          blend(vars.primary, alpha, vars[bg]),
        );
        expect(
          Math.round(ratio * 100) / 100,
          `${theme} ${fg} on primary/${Math.round(alpha * 100)} over ${bg} = ${ratio.toFixed(2)}`,
        ).toBeGreaterThanOrEqual(4.5);
      });
    }

    it(`${theme}: граница поля input / card ≥ 3:1`, () => {
      const ratio = contrast(vars.input, vars.card);
      expect(
        Math.round(ratio * 100) / 100,
        `${theme} input/card = ${ratio.toFixed(2)}`,
      ).toBeGreaterThanOrEqual(3);
    });

    it(`${theme}: граница поля input / background ≥ 3:1`, () => {
      const ratio = contrast(vars.input, vars.background);
      expect(
        Math.round(ratio * 100) / 100,
        `${theme} input/background = ${ratio.toFixed(2)}`,
      ).toBeGreaterThanOrEqual(3);
    });

    it(`${theme}: focus ring / background ≥ 3:1`, () => {
      const ratio = contrast(vars.ring, vars.background);
      expect(
        Math.round(ratio * 100) / 100,
        `${theme} ring/background = ${ratio.toFixed(2)}`,
      ).toBeGreaterThanOrEqual(3);
    });

    it(`${theme}: border не равен primary`, () => {
      expect(vars.border).not.toBe(vars.primary);
    });

    /*
      Приподнятая карточка — это не «чуть-чуть другой --card»: она должна
      читаться как отдельная поверхность над фоном. 4–6 п.п. светлоты — это
      требование плана, а не произвольный вкус: меньше 4 — карточка сливается
      с фоном, больше 6 — перекрашивается в «действие» и спорит с
      `primary-soft`.
    */
    it(`${theme}: card-raised на 4–6 п.п. светлее фона`, () => {
      const [, , background] = hsl(vars.background);
      const [, , raised] = hsl(vars['card-raised']);
      const delta = raised - background;
      expect(
        delta,
        `${theme} card-raised/background: ${raised} − ${background} = ${delta} п.п.`,
      ).toBeGreaterThanOrEqual(4);
      expect(delta).toBeLessThanOrEqual(6);
    });

    it(`${theme}: card-raised не совпадает с primary-soft`, () => {
      expect(vars['card-raised']).not.toBe(vars['primary-soft']);
    });

    it(`${theme}: семантические токены объявлены`, () => {
      for (const name of [
        'primary-soft',
        'primary-soft-foreground',
        'card-raised',
        'success',
        'success-foreground',
        'success-soft',
        'success-soft-foreground',
        'warning',
        'warning-foreground',
        'warning-soft',
        'warning-soft-foreground',
        'info',
        'info-foreground',
        'info-soft',
        'info-soft-foreground',
        'destructive-soft',
        'destructive-soft-foreground',
      ]) {
        expect(vars[name], `${theme}: --${name}`).toBeTruthy();
      }
    });
  }
});

describe('ширины ядра', () => {
  const root = themes.light;
  it('вводит shell и шкалу контента', () => {
    expect(root['shell-max']).toBe('1152px');
    expect(root['content-auth']).toBe('448px');
    expect(root['content-compact']).toBe('512px');
    expect(root['content-narrow']).toBe('672px');
    expect(root['content-reading']).toBe('768px');
    expect(root['content-wide']).toBe('896px');
    expect(root['content-standard']).toBe('1152px');
  });

  it('не меняет глобальный --content-max для листов', () => {
    expect(root['content-max']).toContain('1760px');
  });
});
