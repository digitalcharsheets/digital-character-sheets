import {
  ALL_DARK_HERESY_STATS,
  EMPTY_STAT_UPGRADE,
  pickAllowedStats,
  statRecord,
  type DarkHeresyStatKey,
} from './stats';
import type {
  DarkHeresyStatUpgrade,
  DH2Character,
  DH2StatNotes,
  DH2Stats,
  DH2StatUpgrades,
} from './types';

/**
 * ─── LANDMARK: CHARACTERISTICS DRAFT ──────────────────────────────────────
 * Черновик характеристик общий для секции и встроенных карточек листа
 * (телефон/планшет): одна форма данных и один патч, чтобы сохранение не
 * зависело от того, какая раскладка сейчас на экране.
 */
export type CharacteristicsDraft = {
  stats: Record<DarkHeresyStatKey, number>;
  statUpgrades: Record<DarkHeresyStatKey, DarkHeresyStatUpgrade>;
  statNotes: Record<DarkHeresyStatKey, string>;
};

/** Снимок характеристик листа в словаре редакции (девять + influence). */
export function characteristicsSource(
  character: Pick<DH2Character, 'stats' | 'statUpgrades' | 'statNotes'>,
): CharacteristicsDraft {
  return {
    stats: statRecord<number>(character, 'stats', 0),
    statUpgrades: statRecord<DarkHeresyStatUpgrade>(
      character,
      'statUpgrades',
      EMPTY_STAT_UPGRADE,
    ),
    statNotes: statRecord<string>(character, 'statNotes', ''),
  };
}

function sameStats(
  left: Record<DarkHeresyStatKey, number>,
  right: Record<DarkHeresyStatKey, number>,
): boolean {
  return ALL_DARK_HERESY_STATS.every((key) => left[key] === right[key]);
}

function sameUpgrades(
  left: Record<DarkHeresyStatKey, DarkHeresyStatUpgrade>,
  right: Record<DarkHeresyStatKey, DarkHeresyStatUpgrade>,
): boolean {
  return ALL_DARK_HERESY_STATS.every((key) =>
    left[key].every((value, index) => value === right[key][index]),
  );
}

function sameNotes(
  left: Record<DarkHeresyStatKey, string>,
  right: Record<DarkHeresyStatKey, string>,
): boolean {
  return ALL_DARK_HERESY_STATS.every(
    (key) => (left[key] ?? '') === (right[key] ?? ''),
  );
}

/**
 * Патч только изменённых полей: если правили заметку, значения и апгрейды
 * не переписываются; если ничего не изменилось, патч пустой.
 */
export function characteristicsPatch(
  value: CharacteristicsDraft,
  source: CharacteristicsDraft,
  allowInfluence: boolean,
): Partial<DH2Character> {
  const patch: Partial<DH2Character> = {};
  if (
    !sameStats(value.stats, source.stats) ||
    !sameUpgrades(value.statUpgrades, source.statUpgrades)
  ) {
    patch.stats = pickAllowedStats(value.stats, allowInfluence) as DH2Stats;
    patch.statUpgrades = pickAllowedStats(
      value.statUpgrades,
      allowInfluence,
    ) as DH2StatUpgrades;
  }
  if (!sameNotes(value.statNotes, source.statNotes)) {
    patch.statNotes = pickAllowedStats(
      value.statNotes,
      allowInfluence,
    ) as DH2StatNotes;
  }
  return patch;
}

/** Переключение ступени апгрейда: снятая ступень гасит все следующие. */
export function toggleStatUpgrade(
  upgrades: Record<DarkHeresyStatKey, DarkHeresyStatUpgrade>,
  statKey: DarkHeresyStatKey,
  index: number,
  isChecked: boolean,
): Record<DarkHeresyStatKey, DarkHeresyStatUpgrade> {
  const next = { ...upgrades };
  const specific = [...(next[statKey] || [false, false, false, false, false])];
  specific[index] = isChecked;
  if (!isChecked) {
    for (let i = index + 1; i < specific.length; i++) specific[i] = false;
  }
  next[statKey] = specific as DarkHeresyStatUpgrade;
  return next;
}
