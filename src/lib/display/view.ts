/**
 * Общие помощники экрана стола. HP-помощники и инициалы переехали в ядро
 * (`@/lib/vitals`): они нужны и рендеру сцены, поэтому ре-экспорт сохраняет
 * существующие импорты; здесь остаётся разбор `Retry-After`.
 */

export {
  hpFromVitals,
  hpRatio,
  hpTone,
  isHealthVital,
  tokenInitials,
  type HpValue,
  type HpTone,
  type VitalLike,
} from '@/lib/vitals';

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
