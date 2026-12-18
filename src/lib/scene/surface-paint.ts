import type { SurfaceStyle } from './surface-style';

/**
 * ─── LANDMARK: SURFACE PAINT ──────────────────────────────────────────────
 * Раскладка `SurfaceStyle` по SVG-атрибутам — одна на плоскую карту и
 * диораму, чтобы `fill`/`stroke`/пунктир/окончания/`opacity` не расходились
 * между рендерами. Порядок ключей зафиксирован (`fill`, `stroke?`,
 * `strokeWidth?`, `strokeDasharray?`, `strokeLinecap`, `strokeLinejoin`,
 * `opacity`): React выводит атрибуты в порядке вставки, и `off`-разметка
 * должна совпадать с прежней байт-в-байт.
 *
 * `fillOverride` — подмена заливки фактурой (`url(#…-tex-…)`); цвет, толщина,
 * пунктир и прозрачность остаются из `surfaceStyle`.
 */
export interface SurfacePaint {
  fill: string;
  stroke?: string;
  strokeWidth?: number;
  strokeDasharray?: string;
  strokeLinecap: 'round';
  strokeLinejoin: 'round';
  opacity: number;
}

export function paintFor(
  style: SurfaceStyle,
  opacity: number,
  fillOverride?: string,
): SurfacePaint {
  const paint = { fill: fillOverride ?? style.fill } as SurfacePaint;
  if (style.stroke !== undefined) paint.stroke = style.stroke;
  if (style.strokeWidth !== undefined) paint.strokeWidth = style.strokeWidth;
  if (style.dashArray !== undefined) paint.strokeDasharray = style.dashArray;
  paint.strokeLinecap = 'round';
  paint.strokeLinejoin = 'round';
  paint.opacity = opacity;
  return paint;
}
