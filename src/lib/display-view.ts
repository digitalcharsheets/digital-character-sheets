import type { DisplayVitalView } from '@/lib/parties/types';

/**
 * Чистые помощники экрана стола: инициалы токена, разбор виталия HP и тон
 * полосы. Живут вне компонента, чтобы их проверял unit-тест, а не только
 * скриншот: подпись «38/52» рисует один и тот же код в карточке партии и на
 * токене.
 */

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

export interface HpValue {
  current: number;
  max: number;
}

/**
 * Виталий здоровья. Плагин помечает его флагом `isHealth` через
 * `partySummary.healthVitalId`; запасной путь `id === 'hp'` нужен для
 * payload'ов без разметки и для ручных виталиев токена.
 */
export function isHealthVital(vital: DisplayVitalView): boolean {
  return vital.isHealth === true || vital.id === 'hp';
}

/**
 * Виталий HP из витрины плагина. Значение — строка плагина (`38/52`), а не
 * поле листа: ядро не знает, как редакция считает здоровье. Нечисловой или
 * отсутствующий HP — `null`, и полоса не рисуется.
 */
export function hpFromVitals(
  vitals: readonly DisplayVitalView[] | undefined,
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
  // Долю для полосы/кольца отдельно зажимает `hpRatio`.
  return { current, max };
}

/**
 * Пауза перед следующим опросом из `Retry-After` (секунды). Мусор и
 * отсутствие заголовка дают обычный интервал, но не больше минуты: сервер
 * может попросить подождать дольше, а экран не должен замирать навсегда.
 */
export function retryAfterMs(
  header: string | null,
  fallbackMs: number,
  maxMs = 60_000,
): number {
  const seconds = header === null ? NaN : Number.parseInt(header.trim(), 10);
  const base =
    Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : fallbackMs;
  return Math.min(base, maxMs);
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
