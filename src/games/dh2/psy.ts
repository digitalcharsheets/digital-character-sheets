/**
 * ─── LANDMARK: DH2 PSY ─────────────────────────────────────────────────────
 * Пси 2e ведёт игрок: приложение подсказывает цену рейтинга
 * (`200 × новый рейтинг`, книга с. 90/193) и пишет покупку в ручной журнал,
 * но не блокирует списание. Дисциплины и силы — свободный текст из
 * книги правил.
 */

import { DH2E_PSY_RATING_MULTIPLIER } from './dh2e-rules';
import type { DH2Character, DH2ExperienceEntry, DH2PsyProfile } from './types';

/** Максимум пси-рейтинга (книга с. 238 / с. 194): выше 10 не поднимается. */
export const PSY_RATING_MAX = 10;

/** Пси-рейтинг есть только у персонажей с элитным улучшением «Псайкер». */
export function isPsyker(
  character: Pick<DH2Character, 'eliteAdvances'>,
): boolean {
  return character.eliteAdvances.includes('psyker');
}

/** Есть ли в листе данные «Психики»: старые листы не должны их терять. */
export function hasPsyData(character: Pick<DH2Character, 'psy'>): boolean {
  const psy = character.psy;
  return (
    (psy?.rating ?? 0) > 0 ||
    (psy?.disciplines?.length ?? 0) > 0 ||
    (psy?.powers?.length ?? 0) > 0
  );
}

/**
 * Что можно сделать с рейтингом: покупка идёт только у псайкера, начиная со
 * ступени после выданного элиткой первого рейтинга и до 10.
 */
export type PsyAdvanceState = 'not-psyker' | 'no-rating' | 'max' | 'available';

export function psyAdvanceState(
  character: Pick<DH2Character, 'eliteAdvances' | 'psy'>,
): PsyAdvanceState {
  if (!isPsyker(character)) return 'not-psyker';
  const rating = Math.floor(character.psy?.rating ?? 0);
  if (rating < 1) return 'no-rating';
  if (rating >= PSY_RATING_MAX) return 'max';
  return 'available';
}

export function canBuyPsyRating(
  character: Pick<DH2Character, 'eliteAdvances' | 'psy'>,
): boolean {
  return psyAdvanceState(character) === 'available';
}

/** Цена повышения до рейтинга `newRating`: 200 × новый рейтинг. */
export function psyRatingCost(newRating: number): number {
  const rating = Math.floor(newRating);
  return rating > 0 ? DH2E_PSY_RATING_MULTIPLIER * rating : 0;
}

/** Разбор свободного списка: через запятую, с обрезкой и без повторов. */
export function parsePsyList(value: string): string[] {
  const result: string[] = [];
  for (const part of value.split(',')) {
    const item = part.trim();
    if (item && !result.includes(item)) result.push(item);
  }
  return result;
}

export function formatPsyList(values: readonly string[]): string {
  return values.join(', ');
}

export interface PsyRatingPurchase {
  rating: number;
  cost: number;
  entry: DH2ExperienceEntry;
  patch: Pick<DH2Character, 'psy' | 'totalExpSpent' | 'experienceLog'>;
}

/**
 * Покупка следующего рейтинга: возвращает патч листа и строку журнала.
 * Проверки доступного опыта нет — это решает стол; доступность ступени
 * (псайкер, рейтинг 1…9) проверяется, иначе получался бы рейтинг 1 за 200 ОП.
 */
export function buyPsyRating(
  character: Pick<
    DH2Character,
    'psy' | 'eliteAdvances' | 'totalExpSpent' | 'experienceLog'
  >,
  label: string,
  now: string = new Date().toISOString(),
): PsyRatingPurchase | undefined {
  if (!canBuyPsyRating(character)) return undefined;
  const rating = Math.floor(character.psy.rating) + 1;
  const cost = psyRatingCost(rating);
  const entry: DH2ExperienceEntry = {
    id: `psy-rating:${now}:${rating}`,
    kind: 'psy-rating',
    ref: `${label} ${rating}`,
    cost,
    createdAt: now,
  };
  const psy: DH2PsyProfile = { ...character.psy, rating };
  return {
    rating,
    cost,
    entry,
    patch: {
      psy,
      totalExpSpent: (character.totalExpSpent ?? 0) + cost,
      experienceLog: [...(character.experienceLog ?? []), entry],
    },
  };
}
