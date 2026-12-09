// src/components/parties/format.ts
import type { Language } from '@/lib/language';

/**
 * Дата сессии в карточке стола: «сегодня»/«3 дня назад» для свежих, обычная
 * дата — для старых.
 *
 * Дата хранится как `YYYY-MM-DD` (день игры, а не момент записи), поэтому
 * разбор идёт в UTC: локальная полночь сдвигала бы «сегодня» на часовых
 * поясах и снимки разъезжались бы от машины к машине.
 */
export function formatPartySessionDate(
  value: string,
  language: Language,
): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return value;

  const now = new Date();
  const todayUtc = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const days = Math.round((todayUtc - date.getTime()) / 86_400_000);
  const locale = language === 'ru' ? 'ru-RU' : 'en-GB';

  if (days >= 0 && days <= 60) {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
      -days,
      'day',
    );
  }
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date);
}

/** Дата сессии без относительной подписи: журнал показывает день игры. */
export function formatSessionDate(value: string, language: Language): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(language === 'ru' ? 'ru-RU' : 'en-GB', {
    dateStyle: 'medium',
  }).format(date);
}

/**
 * Дата архивации стола в карточке архива: «12 дней назад»/«12 days ago» для
 * свежих, обычная дата — для старых. Относительная подпись нужна не только
 * человеку: `archivedAt` приходит как ISO-момент, и абсолютная дата в
 * визуальных эталонах менялась бы каждый день, а относительная остаётся
 * стабильной. `archivedAt` ставит сервер (`new Date().toISOString()`), поэтому
 * разбор идёт от полного момента, а не от `YYYY-MM-DD`, как у сессий.
 */
export function formatPartyArchivedDate(
  value: string,
  language: Language,
): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  const days = Math.round((Date.now() - date.getTime()) / 86_400_000);
  const locale = language === 'ru' ? 'ru-RU' : 'en-GB';
  if (days >= 0 && days <= 60) {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
      -days,
      'day',
    );
  }
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date);
}
