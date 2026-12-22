import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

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

function hsl(value: string): [number, number, number] {
  const parts = value.trim().split(/\s+/);
  if (parts.length !== 3) throw new Error(`не HSL-триплет: ${value}`);
  const [h, s, l] = parts.map((part) => Number.parseFloat(part));
  if (![h, s, l].every(Number.isFinite)) {
    throw new Error(`не HSL-триплет: ${value}`);
  }
  return [h, s, l];
}

function rgb(value: string): [number, number, number] {
  const [h, sRaw, lRaw] = hsl(value);
  const s = sRaw / 100;
  const l = lRaw / 100;
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0), channel(8), channel(4)];
}

function luminance([r, g, b]: [number, number, number]): number {
  const linear = (channel: number) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(foreground: string, background: string): number {
  const a = luminance(rgb(foreground));
  const b = luminance(rgb(background));
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

const textPairs: Array<[string, string, string]> = [
  ['background', 'foreground', 'фон / текст'],
  ['card', 'foreground', 'карточка / текст'],
  ['card-raised', 'foreground', 'приподнятая карточка / текст'],
  ['muted-foreground', 'background', 'muted-текст / фон'],
  ['muted-foreground', 'card', 'muted-текст / карточка'],
  ['muted-foreground', 'card-raised', 'muted-текст / приподнятая карточка'],
  ['primary', 'primary-foreground', 'primary / primary-foreground'],
  ['primary-soft', 'primary-soft-foreground', 'primary-soft / fg'],
  // Ссылки и бейдж «Saved»: `text-primary` в тёмной теме не дотягивает до
  // 4.5:1, поэтому акцентный текст на карточке идёт мягким primary-foreground.
  ['primary-soft-foreground', 'card', 'primary-soft-fg / карточка'],
  ['destructive', 'destructive-foreground', 'destructive / foreground'],
  ['success-soft', 'success-soft-foreground', 'success-soft / fg'],
  ['warning-soft', 'warning-soft-foreground', 'warning-soft / fg'],
  ['info-soft', 'info-soft-foreground', 'info-soft / fg'],
  ['destructive-soft', 'destructive-soft-foreground', 'destructive-soft / fg'],
  ['destructive-soft-foreground', 'card', 'danger-текст / карточка'],
  ['destructive-soft-foreground', 'background', 'danger-текст / фон'],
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
