import type { NormalizeOptions, NormalizeResult } from '../types';
import { carryFromCharacter } from './carry';
import { statBonus, upgradeBonus } from './dh-stats';
import { deriveAptitudes } from './dh2e-aptitudes';
import { DH2E_BACKGROUNDS, DH2E_HOMEWORLDS, DH2E_ROLES } from './dh2e-data';
import { resolveDivinationId } from './dh2e-divinations';
import { readStartingChoices } from './dh2e-grants';
import { resolveGender } from './gender';
import { movementFromAgility } from './movement';
import type { DH2Character } from './types';

/**
 * ─── LANDMARK: DH2 NORMALIZE ───────────────────────────────────────────────
 * Приведение legacy/импортированного листа к dh2 2-й редакции. Логика
 * принадлежит редакции: ядро не ветвится по `systemId`.
 *
 * Правила:
 *   • отсутствующие структуры заполняются дефолтами dh2;
 *   • поля DH1 (`careerPath`, `rank`, `quirk`, `worldVariant`, `alternatePath`,
 *     `advancedPath`, `divinationEffect`) удаляются, их значения — в `notes`:
 *     лист 2e не должен показывать карьеру и ранг;
 *   • мир DH1 → id 2e, `Imperial World` остаётся только в `notes`;
 *   • пророчество DH1 → строка 2-9, неизвестное — в `notes`;
 *   • пол — каноническим кодом: старые подписи переводятся, неизвестный
 *     текст становится `unspecified` и сохраняется в `notes`;
 *   • у характеристики пять ступеней (4-й флаг DH1 сохраняется, 5-й = false);
 *   • профиль аптитюд пересобирается из мира/бэкграунда/роли, если пуст;
 *   • функция идемпотентна: повторный прогон не меняет лист.
 */

const MIGRATION_NOTE_MARKER = '[migration v2]';
const GENDER_NOTE_MARKER = '[gender migration]';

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

/**
 * Качество брони 2e — четыре ступени, как у Реквизиции. Значения `Cheap` и
 * `Master-Crafted` пришли из листов DH1-стиля; сводим их к Poor/Best, чтобы
 * селект не показывал пустое значение.
 */
const ARMOR_QUALITY_ALIASES: Readonly<Record<string, string>> = {
  Cheap: 'Poor',
  'Master-Crafted': 'Best',
};

function normalizeArmorQuality(character: RawRecord): void {
  const equipment = character.equipment;
  if (!isRecord(equipment) || !isRecord(equipment.armor)) return;
  const armor = equipment.armor;
  for (const [part, piece] of Object.entries(armor)) {
    if (!isRecord(piece) || typeof piece.quality !== 'string') continue;
    const mapped = ARMOR_QUALITY_ALIASES[piece.quality];
    if (mapped) armor[part] = { ...piece, quality: mapped };
  }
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

/** Миры DH1, у которых есть прямой аналог 2e. `Imperial World` аналога не имеет. */
const LEGACY_HOME_WORLDS: Readonly<Record<string, string>> = {
  'Feral World': 'feral-world',
  'Hive World': 'hive-world',
  'Forge World': 'forge-world',
  'Void Born': 'voidborn',
};

const HOME_WORLD_IDS = new Set(DH2E_HOMEWORLDS.map((world) => world.id));
const BACKGROUND_IDS = new Set(DH2E_BACKGROUNDS.map((bg) => bg.id));
const ROLE_IDS = new Set(DH2E_ROLES.map((role) => role.id));

/** Поля DH1, которых в листе 2e нет; значения переносим в `notes`. */
const LEGACY_FIELDS: Readonly<Record<string, string>> = {
  careerPath: 'карьера DH1',
  rank: 'ранг DH1',
  worldVariant: 'вариант мира DH1',
  quirk: 'примета DH1',
  alternatePath: 'альтернативный путь DH1',
  advancedPath: 'продвинутый путь DH1',
  divinationEffect: 'эффект пророчества DH1',
};

function appendMigrationNote(raw: RawRecord, line: string): void {
  const notes = typeof raw.notes === 'string' ? raw.notes : '';
  if (notes.includes(line)) return;
  const block = `${MIGRATION_NOTE_MARKER} ${line}`;
  raw.notes = notes.trim() ? `${notes.trimEnd()}\n\n${block}` : block;
}

/**
 * Пол — код. Неизвестный текст не отбрасываем: он уходит в `notes`
 * отдельным блоком, чтобы игрок увидел, что именно было написано. Блок
 * добавляется один раз — иначе каждый прогон нормализации дописывал бы его
 * заново (миграция обязана быть идемпотентной).
 */
export function migrateGender(character: RawRecord, warnings: string[]): void {
  const resolution = resolveGender(character.gender);
  character.gender = resolution.code;
  const legacy = resolution.legacyText;
  if (!legacy) return;

  const line = `${GENDER_NOTE_MARKER} пол: ${legacy}`;
  const notes = typeof character.notes === 'string' ? character.notes : '';
  if (!notes.includes(line)) {
    character.notes = notes.trim() ? `${notes.trimEnd()}\n\n${line}` : line;
  }
  warnings.push(`dh2: пол «${legacy}» не распознан, стал unspecified`);
}

function hasMeaningfulValue(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return false;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return true;
}

/**
 * Ступеней характеристик в 2e пять (Simple…Expert), в листах DH1-стиля было
 * четыре. Лишние флаги отбрасываем, недостающие добиваем `false`: иначе
 * пятая ступень никогда не станет доступной.
 */
function toFiveFlags(value: unknown): boolean[] {
  const source = Array.isArray(value) ? value : [];
  return Array.from({ length: 5 }, (_, index) => Boolean(source[index]));
}

export function migrateLegacyFields(
  character: RawRecord,
  warnings: string[],
): void {
  const moved: string[] = [];
  for (const [key, label] of Object.entries(LEGACY_FIELDS)) {
    const value = character[key];
    if (hasMeaningfulValue(value)) {
      moved.push(`${label}: ${String(value)}`);
    }
    delete character[key];
  }

  const homeWorld =
    typeof character.homeWorld === 'string' ? character.homeWorld : '';
  if (homeWorld && !HOME_WORLD_IDS.has(homeWorld)) {
    const mapped = LEGACY_HOME_WORLDS[homeWorld];
    if (mapped) {
      character.homeWorld = mapped;
    } else {
      moved.push(`родной мир DH1: ${homeWorld}`);
      character.homeWorld = '';
    }
  }

  const divination =
    typeof character.divination === 'string' ? character.divination : '';
  if (divination) {
    const mapped = resolveDivinationId(divination);
    if (mapped) {
      character.divination = mapped;
    } else {
      moved.push(`пророчество DH1: ${divination}`);
      character.divination = '';
      warnings.push('dh2: пророчество DH1 не сопоставлено с таблицей 2-9');
    }
  }

  if (moved.length > 0) {
    appendMigrationNote(character, `поля DH1: ${moved.join('; ')}`);
    warnings.push('dh2: поля DH1 перенесены в notes');
  }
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
 * DH2: структурированные состояния аддитивны, миграции текстов нет.
 * Пустой массив — значение по умолчанию, счётчики Безумия/Порчи остаются.
 */
export function ensureConditions(character: RawRecord): void {
  if (!Array.isArray(character.conditions)) character.conditions = [];
}

export function enforceDh2Fields(
  character: RawRecord,
  warnings: string[],
): void {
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

  // Усталость 1-й редакции в dh2 не хранится: значимое значение — в notes.
  const legacyFatigue = character.fatigue1st;
  if (hasMeaningfulValue(legacyFatigue)) {
    appendMigrationNote(
      character,
      `усталость 1-й редакции сохранена здесь: ${JSON.stringify(legacyFatigue)}`,
    );
    warnings.push('dh2: fatigue1st перенесена в notes (поля в листе нет)');
  }
  delete character.fatigue1st;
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
    if (hasMeaningfulValue(character.background)) {
      appendMigrationNote(
        character,
        `бэкграунд не из 2e: ${String(character.background)}`,
      );
    }
    character.background = '';
  }
  if (!ROLE_IDS.has(String(character.role))) {
    if (hasMeaningfulValue(character.role)) {
      appendMigrationNote(
        character,
        `роль не из 2e: ${String(character.role)}`,
      );
    }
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
          // Старый лист без выбора получает прежний детерминированный профиль.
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
  migrateGender(character, warnings);

  // Умение 2e не делится на basic/advanced: поле `type` из старых листов и
  // импорта удаляем здесь, чтобы оно не вернулось в файл мимо миграции.
  if (Array.isArray(character.skills)) {
    character.skills = character.skills.map((skill) => {
      if (!isRecord(skill)) return skill;
      const next = { ...skill };
      delete next.type;
      const training = asRecord(skill.training);
      return {
        ...next,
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
  migrateLegacyFields(character, warnings);
  enforceDh2Fields(character, warnings);
  ensureConditions(character);
  normalizeArmorQuality(character);

  return {
    character: character as unknown as DH2Character,
    warnings,
  };
}
