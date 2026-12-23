import type { CombatResource } from '../shared/types';
import {
  syncMulticlassDisabled,
  type ProgressionData,
} from './progression-rules';
import type {
  DnD5eCharacter,
  DnDAttack,
  Spell,
  SpellcastingEntry,
} from './types';

/**
 * ─── LANDMARK: DND SHEET PATCHES ──────────────────────────────────────────
 * Минимальные патчи секций листа D&D: в PUT уходят только те поля, которые
 * пользователь действительно изменил относительно серверного снимка.
 *
 * Зачем: секции «Прогрессия», «Заклинания» и «Бой» держат группу связанных
 * полей. Раньше они отправляли всю группу целиком, даже если менялось одно
 * поле: правка заклинания тащила устаревшие `spellSlots`, правка опыта —
 * `level`/`multiclasses`, правка HP — AC/атаки/ресурсы. При сохранении поверх
 * более новой версии (409-повтор или «Применить» старые несохранённые правки)
 * эти «попутные» поля затирали чужие изменения — например, сбрасывали уровни
 * ячеек заклинаний. Теперь уходит только реально изменённое, а чужие поля
 * остаются как на сервере.
 *
 * Функции чистые и не знают про React/сеть: их же проверяют unit-тесты.
 */

export type SpellSlots = Record<number, { max: number; current: number }>;

interface SpellsDraftData {
  spells: Spell[];
  spellSlots: SpellSlots;
}

export interface CombatStats {
  armorClass: number;
  /**
   * У персонажа скорость — целое в футах, у спутника — строка вида
   * «5 ft, fly 60 ft» (schema.ts: `speed` спутника = shortString). Секция
   * обязана хранить оба варианта, иначе сохранение спутника отправляло в
   * `companions[].speed` число и сервер отвечал 400.
   */
  speed: number | string;
  /** Бонус инициативы сверх модификатора Ловкости (Alert и т.п.). */
  initiative: number;
  hitPoints: { current: number; max: number };
  hitPointsNotes?: string;
  hpTracking?: string;
  temporaryHitPoints: number;
  deathSaves: { successes: number; failures: number };
}

/** Поля боя, которые секция пишет патчем. */
export type CombatPersistPatch = Partial<
  Pick<
    DnD5eCharacter,
    | 'armorClass'
    | 'initiative'
    | 'hitPoints'
    | 'temporaryHitPoints'
    | 'deathSaves'
    | 'hitPointsNotes'
    | 'hpTracking'
    | 'exhaustion'
    | 'hitDiceUsed'
    | 'attacks'
    | 'combatResources'
    | 'spellcastingEntries'
  >
> & { speed?: number | string };

export type CombatDraft = {
  combatStats: CombatStats;
  exhaustion: number;
  hitDiceUsed: Record<string, number>;
  attacks: DnDAttack[];
  combatResources: CombatResource[];
  spellcastingEntries: SpellcastingEntry[];
};

export function normalizeAttacks(attacks: readonly DnDAttack[]): DnDAttack[] {
  return attacks.map((atk) => ({
    ...atk,
    ability: atk.ability || 'strength',
    useProficiencyBonus:
      atk.useProficiencyBonus !== undefined ? atk.useProficiencyBonus : true,
    damageDice: atk.damageDice || '1d6',
    damageModifier: atk.damageModifier || '+0',
  }));
}

/** Глубокое сравнение JSON-данных листа (порядок ключей стабилен). */
function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function sameHitDice(
  a: Readonly<Record<string, number>>,
  b: Readonly<Record<string, number>>,
): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if ((a[key] ?? 0) !== (b[key] ?? 0)) return false;
  }
  return true;
}

function sameAttack(a: DnDAttack, b: DnDAttack): boolean {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.ability === b.ability &&
    a.useProficiencyBonus === b.useProficiencyBonus &&
    a.damageDice === b.damageDice &&
    a.damageModifier === b.damageModifier &&
    a.attackBonus === b.attackBonus &&
    a.damageType === b.damageType &&
    (a.notes ?? '') === (b.notes ?? '')
  );
}

function sameAttackList(
  a: readonly DnDAttack[],
  b: readonly DnDAttack[],
): boolean {
  return a.length === b.length && a.every((atk, i) => sameAttack(atk, b[i]));
}

function sameResource(a: CombatResource, b: CombatResource): boolean {
  return (
    a.id === b.id &&
    a.description === b.description &&
    a.current === b.current &&
    a.max === b.max &&
    (a.notes ?? '') === (b.notes ?? '')
  );
}

function sameResourceList(
  a: readonly CombatResource[],
  b: readonly CombatResource[],
): boolean {
  return a.length === b.length && a.every((res, i) => sameResource(res, b[i]));
}

function sameSpellcastingEntry(
  a: SpellcastingEntry,
  b: SpellcastingEntry,
): boolean {
  return (
    a.id === b.id &&
    a.ability === b.ability &&
    (a.attackBonus ?? '') === (b.attackBonus ?? '') &&
    a.saveDC === b.saveDC &&
    (a.class ?? '') === (b.class ?? '') &&
    (a.notes ?? '') === (b.notes ?? '')
  );
}

function sameSpellcastingList(
  a: readonly SpellcastingEntry[],
  b: readonly SpellcastingEntry[],
): boolean {
  return (
    a.length === b.length &&
    a.every((entry, i) => sameSpellcastingEntry(entry, b[i]))
  );
}

function sameSpells(
  next: readonly Spell[],
  current: readonly Spell[],
): boolean {
  if (next.length !== current.length) return false;
  return next.every((spell, index) => {
    const other = current[index];
    return (
      other !== undefined &&
      spell.id === other.id &&
      spell.name === other.name &&
      spell.level === other.level &&
      (spell.prepared ?? false) === (other.prepared ?? false) &&
      (spell.notes ?? '') === (other.notes ?? '')
    );
  });
}

function sameSpellSlots(next: SpellSlots, current: SpellSlots): boolean {
  const keys = new Set([...Object.keys(next), ...Object.keys(current)]);
  for (const key of keys) {
    const left = next[Number(key)];
    const right = current[Number(key)];
    if (!left || !right) {
      if (left !== right) return false;
      continue;
    }
    if (left.max !== right.max || left.current !== right.current) return false;
  }
  return true;
}

/**
 * Нетронутая новая запись заклинателя: `ability: none` и дефолтные поля.
 * В лист не уходит; существующие записи с такими же значениями не трогаем.
 */
export function isUntouchedEntry(
  entry: SpellcastingEntry,
  existing: readonly SpellcastingEntry[],
): boolean {
  if (existing.some((item) => item.id === entry.id)) return false;
  return (
    entry.ability === 'none' &&
    !entry.class &&
    !entry.notes &&
    entry.attackBonus === '+0' &&
    entry.saveDC === 10
  );
}

/**
 * Прогрессия: только изменённые поля. Правка опыта не тащит устаревшие
 * `multiclasses`/`characterClass`, правка мультикласса — неизменённый `level`.
 */
export function progressionPatch(
  source: ProgressionData,
  value: ProgressionData,
): Partial<DnD5eCharacter> {
  const synced = syncMulticlassDisabled(value);
  // Источник тоже нормализуем: сохранённые данные могли не иметь флагов
  // `isDisabled`, и без этого патч всегда тащил бы `multiclasses`.
  const syncedSource = syncMulticlassDisabled({
    ...source,
    multiclasses: (source.multiclasses ?? []).map((entry) => ({ ...entry })),
  });
  const patch: Partial<DnD5eCharacter> = {};
  if (synced.characterClass !== syncedSource.characterClass) {
    patch.characterClass = synced.characterClass;
  }
  if (synced.level !== syncedSource.level) patch.level = synced.level;
  if (synced.experiencePoints !== syncedSource.experiencePoints) {
    patch.experiencePoints = synced.experiencePoints;
  }
  if (synced.isMulticlass !== syncedSource.isMulticlass) {
    patch.isMulticlass = synced.isMulticlass;
  }
  if (!sameJson(synced.multiclasses, syncedSource.multiclasses)) {
    patch.multiclasses = synced.multiclasses;
  }
  return patch;
}

/**
 * Заклинания и ячейки — два независимых поля: правка списка заклинаний не
 * отправляет старые ячейки (и наоборот). Пустые имена, как и раньше, не
 * сохраняются.
 */
export function spellsPatch(
  source: SpellsDraftData,
  value: SpellsDraftData,
): { spells?: Spell[]; spellSlots?: SpellSlots } {
  const meaningful = value.spells.filter((spell) => spell.name.trim() !== '');
  const patch: { spells?: Spell[]; spellSlots?: SpellSlots } = {};
  if (!sameSpells(meaningful, source.spells)) patch.spells = meaningful;
  if (!sameSpellSlots(value.spellSlots, source.spellSlots)) {
    patch.spellSlots = value.spellSlots;
  }
  return patch;
}

/**
 * Бой: патч собирается по каждому полю отдельно. Правка HP не перетирает
 * чужой AC/атаки/ресурсы, правка атак — хиты и спасброски от смерти.
 */
export function combatPatch(
  source: CombatDraft,
  value: CombatDraft,
): CombatPersistPatch {
  const patch: CombatPersistPatch = {};
  const stats = value.combatStats;
  const sourceStats = source.combatStats;
  if (stats.armorClass !== sourceStats.armorClass) {
    patch.armorClass = stats.armorClass;
  }
  if (stats.speed !== sourceStats.speed) patch.speed = stats.speed;
  if (stats.initiative !== sourceStats.initiative) {
    patch.initiative = stats.initiative;
  }
  if (
    stats.hitPoints.current !== sourceStats.hitPoints.current ||
    stats.hitPoints.max !== sourceStats.hitPoints.max
  ) {
    patch.hitPoints = stats.hitPoints;
  }
  if (stats.temporaryHitPoints !== sourceStats.temporaryHitPoints) {
    patch.temporaryHitPoints = stats.temporaryHitPoints;
  }
  if (
    stats.deathSaves.successes !== sourceStats.deathSaves.successes ||
    stats.deathSaves.failures !== sourceStats.deathSaves.failures
  ) {
    patch.deathSaves = stats.deathSaves;
  }
  if ((stats.hitPointsNotes ?? '') !== (sourceStats.hitPointsNotes ?? '')) {
    patch.hitPointsNotes = stats.hitPointsNotes ?? '';
  }
  if ((stats.hpTracking ?? '') !== (sourceStats.hpTracking ?? '')) {
    patch.hpTracking = stats.hpTracking ?? '';
  }
  if (value.exhaustion !== source.exhaustion) {
    patch.exhaustion = value.exhaustion;
  }
  if (!sameHitDice(value.hitDiceUsed, source.hitDiceUsed)) {
    patch.hitDiceUsed = value.hitDiceUsed;
  }
  if (!sameAttackList(value.attacks, source.attacks)) {
    patch.attacks = value.attacks;
  }
  if (!sameResourceList(value.combatResources, source.combatResources)) {
    patch.combatResources = value.combatResources;
  }
  if (
    !sameSpellcastingList(value.spellcastingEntries, source.spellcastingEntries)
  ) {
    patch.spellcastingEntries = value.spellcastingEntries;
  }
  return patch;
}
