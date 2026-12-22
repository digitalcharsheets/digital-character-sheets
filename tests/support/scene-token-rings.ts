/**
 * ─── LANDMARK: TOKEN RINGS (UI-15) ────────────────────────────────────────
 * Кольцо хода лежит внутри базы токена, HP-кольцо — снаружи базы: кольца не
 * пересекаются, поэтому «чей ход» читается и при HP mid, когда жёлтый turn и
 * янтарный HP близки по тону. Здесь — эталонные полосы (радиус ± половина
 * толщины) для токена размера 1 и проверка разделимости для unit- и
 * visual-тестов.
 *
 * Полосы flat — окружности (`r`), диорамы — эллипсы (`rx`/`ry`): у диорамы
 * ось Y сжата изометрией (×0.707), поэтому и зазор по Y меньше, чем по X.
 */
export const TURN_RING_COLOR = '#f2c94c';
export const HP_TONE_COLORS = {
  low: '#a8453f',
  mid: '#c08b2e',
  high: '#3f8f5f',
} as const;

export type HpTone = keyof typeof HP_TONE_COLORS;

export interface RingBand {
  radiusX: number;
  radiusY: number;
  strokeWidth: number;
}

export interface TokenRingCheck {
  base: RingBand;
  hp: RingBand & { stroke: string | null };
  turn: RingBand & { stroke: string | null };
}

/** Эталонные полосы токена размера 1: `r = 16` (0.4 клетки). */
export const TOKEN_RING_GEOMETRY = {
  flat: {
    base: { radiusX: 16, radiusY: 16, strokeWidth: 1.6 },
    hp: { radiusX: 20.8, radiusY: 20.8, strokeWidth: 5.6 },
    turn: { radiusX: 12.8, radiusY: 12.8, strokeWidth: 2.4 },
  },
  diorama: {
    base: { radiusX: 25.47, radiusY: 14.71, strokeWidth: 1.2 },
    hp: { radiusX: 29.39, radiusY: 16.97, strokeWidth: 4.8 },
    turn: { radiusX: 21.56, radiusY: 12.45, strokeWidth: 2.4 },
  },
} as const;

export function ringOuterX(ring: RingBand): number {
  return ring.radiusX + ring.strokeWidth / 2;
}

export function ringInnerX(ring: RingBand): number {
  return ring.radiusX - ring.strokeWidth / 2;
}

export function ringOuterY(ring: RingBand): number {
  return ring.radiusY + ring.strokeWidth / 2;
}

export function ringInnerY(ring: RingBand): number {
  return ring.radiusY - ring.strokeWidth / 2;
}

/**
 * Нарушения разделимости колец (пустой список — всё в порядке): ход внутри
 * базы, HP снаружи базы, между внешним краем хода и внутренним краем HP есть
 * зазор по обеим осям, цвета колец разные. `gapX`/`gapY` — минимальный зазор
 * в единицах viewBox (у диорамы по Y он меньше из-за изометрии).
 */
export function ringSeparationIssues(
  rings: TokenRingCheck,
  minimum: { gapX: number; gapY: number },
): string[] {
  const issues: string[] = [];
  if (rings.turn.stroke !== TURN_RING_COLOR) {
    issues.push(`цвет кольца хода: ${rings.turn.stroke}`);
  }
  if (!rings.hp.stroke) issues.push('у HP-кольца нет цвета дуги');
  else if (rings.hp.stroke === rings.turn.stroke) {
    issues.push('HP и ход одного цвета');
  }
  const turnOuterX = ringOuterX(rings.turn);
  const turnOuterY = ringOuterY(rings.turn);
  if (turnOuterX > rings.base.radiusX) {
    issues.push(
      `ход выходит из базы по X: ${turnOuterX} > ${rings.base.radiusX}`,
    );
  }
  if (turnOuterY > rings.base.radiusY) {
    issues.push(
      `ход выходит из базы по Y: ${turnOuterY} > ${rings.base.radiusY}`,
    );
  }
  const gapX = ringInnerX(rings.hp) - turnOuterX;
  const gapY = ringInnerY(rings.hp) - turnOuterY;
  if (gapX < minimum.gapX) {
    issues.push(`зазор ход/HP по X: ${gapX.toFixed(2)} < ${minimum.gapX}`);
  }
  if (gapY < minimum.gapY) {
    issues.push(`зазор ход/HP по Y: ${gapY.toFixed(2)} < ${minimum.gapY}`);
  }
  return issues;
}
