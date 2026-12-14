import type { NormalizeOptions, NormalizeResult } from '../types';
import { carryFromCharacter } from './carry';
import { statBonus, upgradeBonus } from './dh-stats';
import { movementFromAgility } from './movement';
import type { DH1Character } from './types';

/**
 * ─── LANDMARK: DH1 NORMALIZE ───────────────────────────────────────────────
 * Приведение сырого/импортированного листа к dh1. Логика принадлежит
 * редакции: ядро не ветвится по `systemId`, dh1 сам знает свои поля и
 * правила.
 *
 * Правила:
 *   • отсутствующие структуры при `applyDefaults` заполняются дефолтами dh1;
 *   • ядро характеристик — девять ключей, четыре флага апгрейдов, пустые
 *     заметки; у навыка тренировка всегда имеет `plus30`;
 *   • `movement`/`carry` пересчитываются, если их нет;
 *   • `conditions` — массив структурных записей;
 *   • функция идемпотентна: повторный прогон не меняет лист.
 */

type RawRecord = Record<string, unknown>;

function isRecord(value: unknown): value is RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): RawRecord {
  return isRecord(value) ? value : {};
}

const CORE_STAT_KEYS = [
  'weaponSkill',
  'ballisticSkill',
  'strength',
  'toughness',
  'agility',
  'intelligence',
  'perception',
  'willpower',
  'fellowship',
] as const;

/** Дефолты dh1: девять характеристик, без `influence` (это dh2). */
const DEFAULT_STATS: RawRecord = Object.fromEntries(
  CORE_STAT_KEYS.map((key) => [key, 0]),
);

const DEFAULT_UPGRADES: RawRecord = Object.fromEntries(
  CORE_STAT_KEYS.map((key) => [key, [false, false, false, false]]),
);

const DEFAULT_EQUIPMENT = {
  armor: {
    Head: null,
    Body: null,
    'Left arm': null,
    'Right arm': null,
    'Left leg': null,
    'Right leg': null,
  },
  weapons: { melee: [], ranged: [] },
};

function fillDefaults(character: RawRecord): void {
  // `||`, как в прежнем ядре: поле перезаписывается только если оно пустое.
  if (!character.stats) character.stats = { ...DEFAULT_STATS };
  if (!character.statUpgrades) {
    character.statUpgrades = JSON.parse(JSON.stringify(DEFAULT_UPGRADES));
  }
  if (!character.wounds) {
    character.wounds = { current: 0, max: 0, notes: '' };
  }
  if (!character.fatePoints) {
    character.fatePoints = { current: 0, max: 0, notes: '' };
  }
  if (!character.insanityPoints) {
    character.insanityPoints = { total: 0, notes: '' };
  }
  if (!character.corruptionPoints) {
    character.corruptionPoints = { total: 0, notes: '' };
  }
  if (!character.wealth) {
    character.wealth = { throneGelt: 0, monthlyIncome: 0, notes: '' };
  }
  if (!character.equipment) {
    character.equipment = JSON.parse(JSON.stringify(DEFAULT_EQUIPMENT));
  }
  if (!character.skills) character.skills = [];
  if (!character.talents) character.talents = [];
}

export function enforceDh1Fields(character: RawRecord): void {
  const stats = asRecord(character.stats);
  const upgrades = asRecord(character.statUpgrades);
  const notes = asRecord(character.statNotes);

  const nextStats: RawRecord = { ...stats };
  for (const key of CORE_STAT_KEYS) {
    nextStats[key] = typeof stats[key] === 'number' ? stats[key] : 0;
  }
  const nextUpgrades: RawRecord = { ...upgrades };
  for (const key of CORE_STAT_KEYS) {
    nextUpgrades[key] = Array.isArray(upgrades[key])
      ? upgrades[key]
      : [false, false, false, false];
  }
  const nextNotes: RawRecord = { ...notes };

  if (!isRecord(character.fatigue1st)) character.fatigue1st = { current: 0 };

  character.stats = nextStats;
  character.statUpgrades = nextUpgrades;
  character.statNotes = nextNotes;

  if (!isRecord(character.movement)) {
    character.movement = movementFromAgility(
      statBonus(
        Number(nextStats.agility) +
          upgradeBonus(nextUpgrades.agility as boolean[]),
      ),
    );
  }
  if (!isRecord(character.carry)) {
    character.carry = carryFromCharacter(
      character as unknown as Pick<
        DH1Character,
        'stats' | 'statUpgrades' | 'inventory'
      >,
    );
  }

  // Тренировка навыка: `plus30` стал обязательным в типе листа.
  if (Array.isArray(character.skills)) {
    character.skills = character.skills.map((skill) => {
      if (!isRecord(skill)) return skill;
      const training = asRecord(skill.training);
      return {
        ...skill,
        training: {
          skilled: Boolean(training.skilled),
          plus10: Boolean(training.plus10),
          plus20: Boolean(training.plus20),
          plus30: Boolean(training.plus30),
        },
      };
    });
  }
}

export function ensureExperienceLog(character: RawRecord): void {
  if (Array.isArray(character.experienceLog)) return;
  character.experienceLog = [];
}

/** Карта выборов развилок: у листа без поля — появляется пустая. */
export function ensureRankChoices(character: RawRecord): void {
  if (isRecord(character.rankChoices)) return;
  character.rankChoices = {};
}

function isConditionLike(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return typeof value.kind === 'string' && typeof value.name === 'string';
}

/**
 * `conditions` — массив структурных записей; посторонние значения, которые
 * не являются состоянием, отбрасываются, чтобы лист прошёл схему.
 */
export function ensureConditions(character: RawRecord): void {
  character.conditions = Array.isArray(character.conditions)
    ? character.conditions.filter(isConditionLike)
    : [];
}

export function normalizeDh1(
  raw: Readonly<Record<string, unknown>>,
  options: NormalizeOptions = {},
): NormalizeResult<DH1Character> {
  const character: RawRecord = { ...raw };
  const warnings: string[] = [];

  if (options.applyDefaults) fillDefaults(character);
  enforceDh1Fields(character);
  ensureExperienceLog(character);
  ensureRankChoices(character);
  ensureConditions(character);

  return {
    character: character as unknown as DH1Character,
    warnings,
  };
}
