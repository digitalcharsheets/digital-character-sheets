import { DH2E_AVAILABILITY } from './dh2e-rules';

/**
 * ─── LANDMARK: DH2 ACQUISITION TIME ───────────────────────────────────────
 * Время поиска предмета по Таблице 5-5 книги DH1 (стр. 225): четыре полосы
 * населения и семь ступеней доступности. В DH2 ступеней одиннадцать, поэтому
 * первые семь сопоставлены по модификатору, а ступени выше Very Rare
 * удваивают результат за шаг; это расширение помечается подсказкой.
 *
 * Таблица хранит только числа и единицы: подписи единиц — в словаре.
 */

export type PopulationBand =
  'under-1k' | 'under-10k' | 'under-100k' | '100k-plus';

export const POPULATION_BANDS: readonly PopulationBand[] = [
  'under-1k',
  'under-10k',
  'under-100k',
  '100k-plus',
];

type TimeUnit = 'minute' | 'hour' | 'day' | 'week' | 'month';

interface TimeSpec {
  /** Бросок, например `1d10`; нет — время фиксированное. */
  dice?: string;
  /** Фиксированное время в единицах `unit`. */
  fixed?: number;
  unit: TimeUnit;
}

type TimeTier =
  | 'rarest'
  | 'rare'
  | 'scarce'
  | 'average'
  | 'common'
  | 'abundant'
  | 'plentiful';

const TABLE: Readonly<
  Record<PopulationBand, Readonly<Record<TimeTier, TimeSpec>>>
> = {
  'under-1k': {
    rarest: { dice: '1d10', unit: 'hour' },
    rare: { fixed: 1, unit: 'hour' },
    scarce: { fixed: 30, unit: 'minute' },
    average: { fixed: 15, unit: 'minute' },
    common: { fixed: 10, unit: 'minute' },
    abundant: { fixed: 5, unit: 'minute' },
    plentiful: { fixed: 1, unit: 'minute' },
  },
  'under-10k': {
    rarest: { dice: '1d10', unit: 'day' },
    rare: { dice: '1d10', unit: 'hour' },
    scarce: { fixed: 1, unit: 'hour' },
    average: { fixed: 30, unit: 'minute' },
    common: { fixed: 15, unit: 'minute' },
    abundant: { fixed: 10, unit: 'minute' },
    plentiful: { fixed: 5, unit: 'minute' },
  },
  'under-100k': {
    rarest: { dice: '1d10', unit: 'week' },
    rare: { dice: '1d10', unit: 'day' },
    scarce: { dice: '1d10', unit: 'hour' },
    average: { fixed: 1, unit: 'hour' },
    common: { fixed: 30, unit: 'minute' },
    abundant: { fixed: 15, unit: 'minute' },
    plentiful: { fixed: 10, unit: 'minute' },
  },
  '100k-plus': {
    rarest: { dice: '1d5', unit: 'month' },
    rare: { dice: '1d10', unit: 'week' },
    scarce: { dice: '1d10', unit: 'day' },
    average: { dice: '1d10', unit: 'hour' },
    common: { fixed: 1, unit: 'hour' },
    abundant: { fixed: 30, unit: 'minute' },
    plentiful: { fixed: 15, unit: 'minute' },
  },
};

/**
 * Ступени DH2 по модификатору: +30 — Изобильная, +20 — Обильная, +10 —
 * Распространённая, 0 — Средняя, −10 — Скудная, −20 — Редкая, −30 — Раритет.
 * `ubiquitous` теста не требует, но время поиска у него как у самой частой.
 */
const TIER_BY_AVAILABILITY: Readonly<Record<string, TimeTier>> = {
  ubiquitous: 'plentiful',
  abundant: 'plentiful',
  plentiful: 'abundant',
  common: 'common',
  average: 'average',
  scarce: 'scarce',
  rare: 'rare',
  'very-rare': 'rarest',
  'extremely-rare': 'rarest',
  'near-unique': 'rarest',
  unique: 'rarest',
};

/** Ступени выше Very Rare (модификатор −40…) удваивают время за шаг. */
const EXTRA_MULTIPLIER: Readonly<Record<string, number>> = {
  'extremely-rare': 2,
  'near-unique': 4,
  unique: 8,
};

export interface AcquisitionTime {
  spec: TimeSpec;
  /** 1 — без поправки; 2/4/8 — ступени выше Very Rare. */
  multiplier: number;
}

/**
 * Качество сдвигает доступность для времени: плохое ищется быстрее, хорошее
 * и лучшее — дольше. Это та же связка качества и доступности, что в DH1;
 * целевой тест Реквизиции при этом считает свой модификатор качества.
 */
const QUALITY_SHIFT: Readonly<Record<string, number>> = {
  poor: -1,
  common: 0,
  good: 1,
  best: 1,
};

export function acquisitionTime(
  availabilityId: string,
  population: PopulationBand,
  craftsmanshipId: string = 'common',
): AcquisitionTime | undefined {
  const index = DH2E_AVAILABILITY.findIndex(
    (item) => item.id === availabilityId,
  );
  if (index < 0) return undefined;

  const shift = QUALITY_SHIFT[craftsmanshipId] ?? 0;
  const shiftedIndex = Math.min(
    DH2E_AVAILABILITY.length - 1,
    Math.max(0, index + shift),
  );
  const entry = DH2E_AVAILABILITY[shiftedIndex];
  const tier = TIER_BY_AVAILABILITY[entry.id] ?? 'average';
  return {
    spec: TABLE[population][tier],
    multiplier: EXTRA_MULTIPLIER[entry.id] ?? 1,
  };
}
