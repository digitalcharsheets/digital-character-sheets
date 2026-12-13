/**
 * ─── LANDMARK: VITALS HELPERS ─────────────────────────────────────────────
 * Чистые помощники виталиев и подписи токена: инициалы, разбор значения
 * «текущее/максимум» и тон кольца HP. Живут в ядре, потому что нужны и
 * экрану стола, и рендеру сцены: игра в них не упоминается, формат значения
 * приходит строкой от плагина (`partySummary.healthVitalId`).
 */

/** Минимальная форма виталия плагина: остальное ядру не нужно. */
export interface VitalLike {
  readonly id: string;
  readonly value: string;
  readonly isHealth?: boolean;
}

/** Инициалы из подписи: первые буквы до двух слов, верхний регистр. */
export function tokenInitials(label: string, max = 2): string {
  const words = label
    .trim()
    .split(/\s+/u)
    .filter((word) => word.length > 0);
  if (words.length === 0) return '?';
  const letters = words.slice(0, max).map((word) => [...word][0] ?? '');
  return letters.join('').toLocaleUpperCase();
}

/** Похожесть виталия на здоровье: плагин помечает флагом, иначе по id. */
export function isHealthVital(vital: VitalLike): boolean {
  return vital.isHealth === true || vital.id === 'hp';
}

export interface HpValue {
  current: number;
  max: number;
}

/**
 * Виталий HP из витрины плагина. Значение — строка плагина (`38/52`), а не
 * поле листа: ядро не знает, как редакция считает здоровье. Нечисловой или
 * отсутствующий HP — `null`, и кольцо не рисуется.
 */
export function hpFromVitals(
  vitals: readonly VitalLike[] | undefined,
): HpValue | null {
  if (!vitals) return null;
  const vital =
    vitals.find((item) => item.isHealth === true) ??
    vitals.find((item) => item.id === 'hp');
  if (!vital) return null;
  const match = /^\s*(-?\d+)\s*\/\s*(\d+)\s*$/u.exec(vital.value);
  if (!match) return null;
  const current = Number(match[1]);
  const max = Number(match[2]);
  if (!Number.isFinite(current) || !Number.isFinite(max) || max <= 0) {
    return null;
  }
  // Отрицательный запас здоровья — не ошибка: тёмные ереси уходят в минус
  // (критические раны), и обрезать его до нуля значило бы врать на экране.
  // Долю для кольца отдельно зажимает `hpRatio`.
  return { current, max };
}

/** Доля HP для полосы: 1 — полное здоровье, 0 — ноль и ниже (в т.ч. отрицательный HP). */
export function hpRatio(hp: HpValue): number {
  return Math.min(1, Math.max(0, hp.current / hp.max));
}

export type HpTone = 'high' | 'mid' | 'low';

/** Порог полосы: ниже трети — тревога, ниже двух третей — предупреждение. */
export function hpTone(hp: HpValue): HpTone {
  const ratio = hpRatio(hp);
  if (ratio <= 1 / 3) return 'low';
  if (ratio < 2 / 3) return 'mid';
  return 'high';
}
