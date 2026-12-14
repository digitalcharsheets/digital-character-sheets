import type { NormalizeOptions, NormalizeResult } from '../types';
import { carryFromCharacter } from './carry';
import { statBonus, upgradeBonus } from './dh-stats';
import { deriveAptitudes } from './dh2e-aptitudes';
import { DH2E_BACKGROUNDS, DH2E_ROLES } from './dh2e-data';
import { readStartingChoices } from './dh2e-grants';
import { movementFromAgility } from './movement';
import type { DH2Character } from './types';

/**
 * ─── LANDMARK: DH2 NORMALIZE ───────────────────────────────────────────────
 * Приведение сырого/импортированного листа к dh2 2-й редакции. Логика
 * принадлежит редакции: ядро не ветвится по `systemId`.
 *
 * Правила:
 *   • отсутствующие структуры при `applyDefaults` заполняются дефолтами dh2;
 *   • у характеристики пять ступеней, у `influence` — значение по умолчанию 30;
 *   • бэкграунд и роль вне справочника 2e очищаются, чтобы лист прошёл схему;
 *   • профиль аптитюд пересобирается из мира/бэкграунда/роли, если пуст;
 *   • `conditions` — массив структурных записей;
 *   • функция идемпотентна: повторный прогон не меняет лист.
 */

type RawRecord = Record<string, unknown>;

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

const DEFAULT_STATS: RawRecord = {
  ...Object.fromEntries(CORE_STAT_KEYS.map((key) => [key, 0])),
  influence: 0,
};

const DEFAULT_UPGRADES: RawRecord = {
  ...Object.fromEntries(
    CORE_STAT_KEYS.map((key) => [key, [false, false, false, false, false]]),
  ),
  influence: [false, false, false, false, false],
};

const BACKGROUND_IDS = new Set(DH2E_BACKGROUNDS.map((bg) => bg.id));
const ROLE_IDS = new Set(DH2E_ROLES.map((role) => role.id));

/**
 * Ступеней характеристик в 2e пять (Simple…Expert). Лишние флаги отбрасываем,
 * недостающие добиваем `false`: иначе пятая ступень никогда не станет
 * доступной.
 */
function toFiveFlags(value: unknown): boolean[] {
  const source = Array.isArray(value) ? value : [];
  return Array.from({ length: 5 }, (_, index) => Boolean(source[index]));
}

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

/**
 * DH2: структурированные состояния аддитивны. Пустой массив — значение по
 * умолчанию, счётчики Безумия/Порчи остаются.
 */
export function ensureConditions(character: RawRecord): void {
  if (!Array.isArray(character.conditions)) character.conditions = [];
}

export function enforceDh2Fields(character: RawRecord): void {
  const stats = asRecord(character.stats);
  const upgrades = asRecord(character.statUpgrades);
  const notes = asRecord(character.statNotes);

  const nextStats: RawRecord = { ...stats };
  for (const key of CORE_STAT_KEYS) {
    nextStats[key] = typeof stats[key] === 'number' ? stats[key] : 0;
  }
  // Влияние в dh2 обязательно; значение по умолчанию — 30.
  nextStats.influence =
    typeof stats.influence === 'number' ? stats.influence : 30;

  const nextUpgrades: RawRecord = { ...upgrades };
  for (const key of CORE_STAT_KEYS) {
    nextUpgrades[key] = toFiveFlags(upgrades[key]);
  }
  nextUpgrades.influence = toFiveFlags(upgrades.influence);

  const nextNotes: RawRecord = { ...notes };
  if (typeof notes.influence === 'string') {
    nextNotes.influence = notes.influence;
  }

  if (!isRecord(character.fatigue2nd)) character.fatigue2nd = { current: 0 };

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
        DH2Character,
        'stats' | 'statUpgrades' | 'inventory'
      >,
    );
  }

  if (typeof character.homeWorld !== 'string') character.homeWorld = '';
  if (typeof character.background !== 'string') character.background = '';
  if (typeof character.role !== 'string') character.role = '';
  if (!BACKGROUND_IDS.has(String(character.background))) {
    character.background = '';
  }
  if (!ROLE_IDS.has(String(character.role))) {
    character.role = '';
  }

  const aptitudes = asRecord(character.aptitudes);
  const chosen = asRecord(aptitudes.chosen);
  const profile = Array.isArray(aptitudes.profile) ? aptitudes.profile : [];
  const backgroundEntry = DH2E_BACKGROUNDS.find(
    (item) => item.id === character.background,
  );
  const roleEntry = DH2E_ROLES.find((item) => item.id === character.role);
  const derived =
    profile.length > 0
      ? { profile: profile as string[] }
      : deriveAptitudes(
          {
            homeWorld: String(character.homeWorld),
            background: String(character.background),
            role: String(character.role),
          },
          chosen as Record<string, string>,
          // Лист без выбора получает прежний детерминированный профиль.
          { fallbackToFirst: true },
        );
  character.aptitudes = {
    profile: derived.profile,
    chosen,
    extra: Array.isArray(aptitudes.extra) ? aptitudes.extra : [],
  };

  if (!Array.isArray(character.eliteAdvances)) character.eliteAdvances = [];
  const psy = asRecord(character.psy);
  character.psy = {
    rating: typeof psy.rating === 'number' ? psy.rating : 0,
    disciplines: Array.isArray(psy.disciplines) ? psy.disciplines : [],
    powers: Array.isArray(psy.powers) ? psy.powers : [],
  };
  character.startingChoices = readStartingChoices(
    character.startingChoices,
    backgroundEntry,
    roleEntry,
  );
  if (!Array.isArray(character.experienceLog)) character.experienceLog = [];
  if (typeof character.divination !== 'string') character.divination = '';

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

export function normalizeDh2(
  raw: Readonly<Record<string, unknown>>,
  options: NormalizeOptions = {},
): NormalizeResult<DH2Character> {
  const character: RawRecord = { ...raw };
  const warnings: string[] = [];

  if (options.applyDefaults) fillDefaults(character);
  enforceDh2Fields(character);
  ensureConditions(character);

  return {
    character: character as unknown as DH2Character,
    warnings,
  };
}
