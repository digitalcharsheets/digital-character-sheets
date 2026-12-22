import type * as React from 'react';

/**
 * Шкала плотности листа: имена ступеней вместо россыпи `h-*` по секциям.
 *
 * 24/28/32 уже есть в ядре (`icon-xs`/`icon-sm`/`icon-md`, текстовый `xs`),
 * но листу нужны и собственные 16/20 px. `compact` 24 не путать с ядровым
 * `dense` (32/44): это разные шкалы.
 */
export const SHEET_HEIGHTS = {
  tiny: 16,
  micro: 20,
  compact: 24,
  base: 28,
  control: 32,
} as const;

/**
 * Телефонная тач-цель для интерактивных примитивов кита: видимые иконки и
 * квадраты чекбоксов остаются 16–20 px, а зона нажатия на `<md` — 40 px.
 * 32 px — дефект по стандарту, 44 — основные действия; плотный минимум — 40.
 */
export const SHEET_TOUCH_TARGET = 40;

/**
 * CSS-переменные для классов `max-md:h-[var(--sheet-touch)]`: inline-стиль
 * размера утилитой не перебить, поэтому шкала и тач-цель живут в переменных,
 * а не в `style.height`.
 */
export const SHEET_TOUCH_VARS = {
  '--sheet-tiny': `${SHEET_HEIGHTS.tiny}px`,
  '--sheet-micro': `${SHEET_HEIGHTS.micro}px`,
  '--sheet-touch': `${SHEET_TOUCH_TARGET}px`,
} as React.CSSProperties;
