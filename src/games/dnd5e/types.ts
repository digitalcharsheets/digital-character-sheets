import type { CharacterBase, CombatResource } from '../shared/types';

/**
 * ─── LANDMARK: DND5E TYPES ─────────────────────────────────────────────────
 * Типы листа D&D 5e. Перенесены из `src/lib/types.ts` без изменения формы:
 * на время перехода (`schemaVersion` 1) `gameSystem` остаётся обязательным,
 * а `systemId` добавляется миграцией v2.
 *
 * Модуль D&D отвечает за схему, дефолты, форму, лист, словари, экспорт и
 * миграции; ядро работает через `src/games/registry.ts`.
 */

/** Предмет инвентаря/снаряжения D&D: форма не меняется. */
export interface InventoryItem {
  id: string;
  name: string;
  status: 'default' | 'lost';
  notes?: string;
}

export interface AttunementItem {
  id: string;
  description: string;
  attuned: boolean;
  notes?: string;
}

/** 13 типов урона PHB (порядок — алфавитный, как в таблице правил). */
export const DND_DAMAGE_TYPES = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
] as const;

export type DnDDamageType = (typeof DND_DAMAGE_TYPES)[number];

/** Ключи словаря для подписей типов урона (Excel, форма атаки). */
export const DAMAGE_TYPE_LABEL_KEYS: Readonly<Record<DnDDamageType, string>> = {
  acid: 'dnd.damageTypeAcid',
  bludgeoning: 'dnd.damageTypeBludgeoning',
  cold: 'dnd.damageTypeCold',
  fire: 'dnd.damageTypeFire',
  force: 'dnd.damageTypeForce',
  lightning: 'dnd.damageTypeLightning',
  necrotic: 'dnd.damageTypeNecrotic',
  piercing: 'dnd.damageTypePiercing',
  poison: 'dnd.damageTypePoison',
  psychic: 'dnd.damageTypePsychic',
  radiant: 'dnd.damageTypeRadiant',
  slashing: 'dnd.damageTypeSlashing',
  thunder: 'dnd.damageTypeThunder',
};

export interface Spell {
  id: string;
  name: string;
  level: number;
  notes: string;
  /** Подготовлено на сегодня (волшебник, жрец, друид, паладин). */
  prepared?: boolean;
}

export interface DnDSavingThrow {
  name: string;
  proficient: boolean;
  value: number;
  manualModifier?: number;
  notes?: string;
}

export interface DnDSkill {
  name: string;
  label: string;
  proficient: boolean;
  expertise: boolean;
  value: number;
  manualModifier?: number;
  notes?: string;
}

export interface DnDAttack {
  id: string;
  name: string;
  ability: DnDAbility | 'none';
  useProficiencyBonus: boolean;
  damageDice: string;
  damageModifier: string;
  /** Ручная поправка к броску атаки (магический предмет, ситуация). */
  attackBonus?: number;
  damageType?: DnDDamageType;
  notes?: string;
}

export interface SpellcastingEntry {
  id: string;
  ability: DnDAbility | 'none';
  attackBonus: string;
  saveDC: number;
  /** Класс заклинателя записи: у мультикласса видно, кто даёт характеристику. */
  class?: string;
  notes?: string;
}

/** Союзник/организация из блока официального листа (имя + заметка). */
export interface DnDAlly {
  id: string;
  name: string;
  notes?: string;
}

export interface DnDActionOrFeature {
  id: string;
  name: string;
  notes: string;
}

export interface DnDCompanion {
  id: string;
  name: string;
  type: string;
  size: string;
  armorClass: number;
  initiative: number;
  speed: string;
  proficiencyBonus: string;
  stats: {
    strength: number;
    dexterity: number;
    constitution: number;
    intelligence: number;
    wisdom: number;
    charisma: number;
  };
  skills: DnDSkill[];
  hitPoints: { current: number; max: number };
  actions: DnDActionOrFeature[];
  features: DnDActionOrFeature[];

  // Full NPC support
  savingThrows?: DnDSavingThrow[];
  hpTracking?: string;
  hitPointsNotes?: string;
  temporaryHitPoints?: number;
  hitDice?: string;
  hitDiceUsed?: Record<string, number>;
  deathSaves?: { successes: number; failures: number };
  exhaustion?: number;
  otherProficienciesAndLanguages?: string[];
  attacks?: DnDAttack[];
  combatResources?: CombatResource[];
  spellcastingAbility?: DnDAbility | 'none';
  spellAttackBonus?: string;
  spellSaveDifficulty?: number;
  spellcastingEntries?: SpellcastingEntry[];
  spells?: Spell[];
  spellSlots?: Record<number, { max: number; current: number }>;
  personalityTraits?: string[];
  ideals?: string[];
  bonds?: string[];
  flaws?: string[];
  featuresAndTraits?: string[];
  equipment?: InventoryItem[];
  attunementItems?: AttunementItem[];
  currency?: { cp: number; sp: number; gp: number; pp: number; ep: number };
  inventory?: InventoryItem[];
  age?: string;
  eyes?: string;
  skin?: string;
  height?: string;
  weight?: string;
  hair?: string;
  background?: string;
  race?: string;
  alignment?: string;
  backstory?: string;
  notes?: string;
  statNotes?: {
    strength?: string;
    dexterity?: string;
    constitution?: string;
    intelligence?: string;
    wisdom?: string;
    charisma?: string;
  };

  // Progression fields
  characterClass?: string;
  level?: number;
  experiencePoints?: number;
  isMulticlass?: boolean;
  multiclasses?: DnDMulticlass[];
  divineBoons?: string[];
  allowDivineBoonsBeforeLevel20?: boolean;

  // Visibility toggles
  showStats?: boolean;
  showCombat?: boolean;
  showAttacks?: boolean;
  showInventory?: boolean;
  showSpells?: boolean;
  showNarrative?: boolean;
  showInfo?: boolean;
  showProgression?: boolean;
  showDivineBoons?: boolean;
  showHitDice?: boolean;
}

export interface DnDMulticlass {
  class: string;
  level: number;
  isDisabled?: boolean; // Added to preserve progress when XP is lowered
}

export type DnDAbility =
  | 'strength'
  | 'dexterity'
  | 'constitution'
  | 'intelligence'
  | 'wisdom'
  | 'charisma';

export interface DnD5eCharacter extends CharacterBase {
  systemId?: 'dnd5e';
  gameSystem: 'Dungeons & Dragons';
  level: number;
  race: string;
  background: string;
  alignment: string;
  experiencePoints: number;
  isMulticlass?: boolean;
  multiclasses?: DnDMulticlass[];
  divineBoons?: string[];
  inspiration: string;
  /** Бонус инициативы сверх модификатора Ловкости (Alert и т.п.). */
  initiative?: number;
  /** Описания сокровищ (не монеты) и символ/герб персонажа. */
  treasure?: string;
  symbol?: string;
  allies?: DnDAlly[];
  allowInspirationHomeRule?: boolean;
  allowDivineBoonsBeforeLevel20?: boolean;
  customHouseRules?: { name: string; description: string }[];
  proficiencyBonus: number;
  age?: string;
  eyes?: string;
  skin?: string;
  height?: string;
  weight?: string;
  hair?: string;
  stats: {
    strength: number;
    dexterity: number;
    constitution: number;
    intelligence: number;
    wisdom: number;
    charisma: number;
  };
  statNotes?: {
    strength?: string;
    dexterity?: string;
    constitution?: string;
    intelligence?: string;
    wisdom?: string;
    charisma?: string;
  };
  savingThrows: DnDSavingThrow[];
  skills: DnDSkill[];
  armorClass: number;
  speed: number;
  hitPoints: {
    current: number;
    max: number;
  };
  hpTracking?: string;
  hitPointsNotes?: string;
  temporaryHitPoints: number;
  hitDice: string;
  hitDiceUsed?: Record<string, number>;
  deathSaves: {
    successes: number;
    failures: number;
  };
  exhaustion?: number;
  otherProficienciesAndLanguages: string[];
  attacks: DnDAttack[];
  combatResources?: CombatResource[];
  spellcastingAbility?: DnDAbility | 'none';
  spellAttackBonus?: string;
  spellSaveDifficulty?: number;
  spellcastingEntries?: SpellcastingEntry[];
  personalityTraits: string[];
  ideals: string[];
  bonds: string[];
  flaws: string[];
  featuresAndTraits: string[];
  equipment: InventoryItem[];
  attunementItems?: AttunementItem[];
  currency: {
    cp: number;
    sp: number;
    gp: number;
    pp: number;
    ep: number;
  };
  inventory: InventoryItem[];
  spells: Spell[];
  spellSlots?: Record<number, { max: number; current: number }>;
  companions?: DnDCompanion[];
}
