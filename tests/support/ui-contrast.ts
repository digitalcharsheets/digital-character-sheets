/**
 * ─── LANDMARK: UI CONTRAST HELPERS ─────────────────────────────────────────
 * Общий расчёт контраста для `theme-contrast.test.ts` (пары токенов) и
 * `ui-contract.ts` (числа на доске и проза контракта): один алгоритм, одна
 * реализация, чтобы тесты не разошлись в трактовке HSL/альфы.
 */
export type Rgb = [number, number, number];

/** HSL-триплет вида `232 53% 50%` (как в `globals.css`). */
export function hsl(value: string): Rgb {
  const parts = value.trim().split(/\s+/);
  if (parts.length !== 3) throw new Error(`не HSL-триплет: ${value}`);
  const [h, s, l] = parts.map((part) => Number.parseFloat(part));
  if (![h, s, l].every(Number.isFinite)) {
    throw new Error(`не HSL-триплет: ${value}`);
  }
  return [h, s, l];
}

export function rgb(value: string): Rgb {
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

export function luminance([r, g, b]: Rgb): number {
  const linear = (channel: number) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function contrastRgb(foreground: Rgb, background: Rgb): number {
  const a = luminance(foreground);
  const b = luminance(background);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

export function contrast(foreground: string, background: string): number {
  return contrastRgb(rgb(foreground), rgb(background));
}

/**
 * Смешивает цвет с альфой поверх фона в sRGB — так браузер рисует
 * `bg-primary/10` и `bg-primary/15`, и именно эту смесь видит axe.
 */
export function blend(
  foreground: string,
  alpha: number,
  background: string,
): Rgb {
  const fg = rgb(foreground);
  const bg = rgb(background);
  return fg.map(
    (channel, index) => channel * alpha + bg[index] * (1 - alpha),
  ) as Rgb;
}
