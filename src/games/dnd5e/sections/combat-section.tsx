'use client';

import * as React from 'react';

import { Info, Minus, Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  useCharacterContext,
  useSectionDraft,
  useTranslation,
} from '@/games/plugin-host';
import { FIELD_LIMITS } from '@/games/shared/limits';
import type { CombatResource } from '@/games/shared/types';
import { cn } from '@/lib/utils';

import { DND_CLASS_NAMES, hitDieForClass } from '../classes';
import { abilityModifier, spellAttackBonus, spellSaveDc } from '../derive';
import { clampInt, formatSpeed } from '../form-values';
import { MicroButton, MicroTitle, SheetCheckbox } from '../kit';
import { isChosenMulticlass } from '../progression-rules';
import { longRestPatch } from '../rest';
import {
  DAMAGE_TYPE_LABEL_KEYS,
  DND_DAMAGE_TYPES,
  type DnDAbility,
  type DnDAttack,
  type DnDCompanion,
  type DnDDamageType,
  type SpellcastingEntry,
} from '../types';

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

/** Поля боя, которые секция пишет одним патчем. */
export type CombatPersistPatch = Partial<
  Pick<
    DnDCompanion,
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

type CombatDraft = {
  combatStats: CombatStats;
  exhaustion: number;
  hitDiceUsed: Record<string, number>;
  attacks: DnDAttack[];
  combatResources: CombatResource[];
  spellcastingEntries: SpellcastingEntry[];
};

/**
 * Короткие подписи характеристик в строке атаки: колонка «Ability» узкая
 * (~79 px в правке), полное имя в селект не влезает. Полное имя остаётся в
 * `title` триггера и в списке опций.
 */
const ABILITY_ABBR_KEYS: Record<string, string> = {
  strength: 'dnd.abilityAbbrStrength',
  dexterity: 'dnd.abilityAbbrDexterity',
  constitution: 'dnd.abilityAbbrConstitution',
  intelligence: 'dnd.abilityAbbrIntelligence',
  wisdom: 'dnd.abilityAbbrWisdom',
  charisma: 'dnd.abilityAbbrCharisma',
};

const abilityFullLabel = (
  t: (key: string) => string,
  ability: string | undefined,
): string =>
  !ability || ability === 'none' ? t('common.none') : t(`common.${ability}`);

const abilityAbbrLabel = (
  t: (key: string) => string,
  ability: string | undefined,
): string =>
  !ability || ability === 'none'
    ? t('common.none')
    : t(ABILITY_ABBR_KEYS[ability] || `common.${ability}`);

interface CombatSectionProps {
  /**
   * Префикс для `id` карточек: нужен, когда секция рендерится дважды
   * (лист компаньона), иначе на странице появляются дубли `id`.
   */
  idPrefix?: string;
  characterId: string;
  initialCombatStats: CombatStats;
  initialExhaustion?: number;
  initialHitDiceUsed?: Record<string, number>;
  initialAttacks?: DnDAttack[];
  initialCombatResources?: CombatResource[];
  initialSpellcastingEntries?: SpellcastingEntry[];
  stats: Record<string, number>;
  proficiencyBonus: number;
  progressionData: {
    characterClass: string;
    level: number;
    isMulticlass: boolean;
    multiclasses: { class: string; level: number; isDisabled?: boolean }[];
  };
  isCompactView: boolean;
  /** Телефонная подача: только она прячет соседние секции (компакт — нет). */
  isPhoneView: boolean;
  activeCompactSection: string;
  manualHitDice?: string;
  onManualHitDiceChange?: (value: string) => void;
  /** Долгий отдых в просмотре: применяет эффекты PHB в родителе. */
  onLongRest?: () => void;
  /** Долгий отдых в правке: сброс ячеек идёт в черновик заклинаний. */
  onResetSpellSlots?: () => void;
  /** Скрыть карточку костей хитов: у спутника её включает showHitDice. */
  hideHitDice?: boolean;
  /** Скрыть карточку атак: у спутника её включает showAttacks. */
  hideAttacks?: boolean;
  /**
   * Маршрут патча для листа компаньона: массив `companions` пишет общий
   * черновик списка, а вложенная секция отдаёт ему свои поля.
   */
  onPersist?: (patch: CombatPersistPatch) => void;
}

const EMPTY_HIT_DICE: Record<string, number> = {};
const EMPTY_ATTACKS: DnDAttack[] = [];
const EMPTY_COMBAT_RESOURCES: CombatResource[] = [];
const EMPTY_SPELLCASTING_ENTRIES: SpellcastingEntry[] = [];

function normalizeAttacks(attacks: readonly DnDAttack[]): DnDAttack[] {
  return attacks.map((atk) => ({
    ...atk,
    ability: atk.ability || 'strength',
    useProficiencyBonus:
      atk.useProficiencyBonus !== undefined ? atk.useProficiencyBonus : true,
    damageDice: atk.damageDice || '1d6',
    damageModifier: atk.damageModifier || '+0',
  }));
}

function sameCombatStats(a: CombatStats, b: CombatStats): boolean {
  return (
    a.armorClass === b.armorClass &&
    a.speed === b.speed &&
    a.initiative === b.initiative &&
    a.hitPoints.current === b.hitPoints.current &&
    a.hitPoints.max === b.hitPoints.max &&
    a.temporaryHitPoints === b.temporaryHitPoints &&
    a.deathSaves.successes === b.deathSaves.successes &&
    a.deathSaves.failures === b.deathSaves.failures &&
    (a.hitPointsNotes ?? '') === (b.hitPointsNotes ?? '') &&
    (a.hpTracking ?? '') === (b.hpTracking ?? '')
  );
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

function sameCombatDraft(a: CombatDraft, b: CombatDraft): boolean {
  return (
    sameCombatStats(a.combatStats, b.combatStats) &&
    a.exhaustion === b.exhaustion &&
    sameHitDice(a.hitDiceUsed, b.hitDiceUsed) &&
    sameAttackList(a.attacks, b.attacks) &&
    sameResourceList(a.combatResources, b.combatResources) &&
    sameSpellcastingList(a.spellcastingEntries, b.spellcastingEntries)
  );
}

/**
 * Нетронутая новая запись заклинателя: `ability: none` и дефолтные поля.
 * В лист не уходит; существующие записи с такими же значениями не трогаем.
 */
function isUntouchedEntry(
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

export function DndCombatSection({
  characterId,
  initialCombatStats,
  initialExhaustion,
  initialHitDiceUsed,
  initialAttacks,
  initialCombatResources,
  initialSpellcastingEntries,
  stats,
  proficiencyBonus,
  progressionData,
  isCompactView,
  isPhoneView,
  activeCompactSection,
  idPrefix,
  manualHitDice,
  onManualHitDiceChange,
  onLongRest,
  onResetSpellSlots,
  hideHitDice,
  hideAttacks,
  onPersist,
}: CombatSectionProps) {
  const idp = idPrefix ? `${idPrefix}-` : '';
  const { updateCharacter, editMode, setEditMode, readOnly, hideNotes } =
    useCharacterContext();
  const { t } = useTranslation();

  const exhaustionEffects = [
    t('dnd.exhaustionEffect1'),
    t('dnd.exhaustionEffect2'),
    t('dnd.exhaustionEffect3'),
    t('dnd.exhaustionEffect4'),
    t('dnd.exhaustionEffect5'),
    t('dnd.exhaustionEffect6'),
  ];

  const [hpDelta, setHpDelta] = React.useState<string>('');
  /**
   * Черновики бонуса атаки: `<input type="number">` нельзя контролировать
   * числом, иначе «-» при вводе отрицательного значения сразу превращался
   * бы в 0 и минус было не напечатать.
   */
  const [attackBonusDrafts, setAttackBonusDrafts] = React.useState<
    Record<string, string>
  >({});
  const [newResourceDesc, setNewResourceDesc] = React.useState('');
  const [newResourceMax, setNewResourceMax] = React.useState(1);

  const attacksSource = React.useMemo(
    () => normalizeAttacks(initialAttacks ?? EMPTY_ATTACKS),
    [initialAttacks],
  );
  const source = React.useMemo<CombatDraft>(
    () => ({
      combatStats: initialCombatStats,
      exhaustion: initialExhaustion ?? 0,
      hitDiceUsed: initialHitDiceUsed ?? EMPTY_HIT_DICE,
      attacks: attacksSource,
      combatResources: initialCombatResources ?? EMPTY_COMBAT_RESOURCES,
      spellcastingEntries:
        initialSpellcastingEntries ?? EMPTY_SPELLCASTING_ENTRIES,
    }),
    [
      initialCombatStats,
      initialExhaustion,
      initialHitDiceUsed,
      attacksSource,
      initialCombatResources,
      initialSpellcastingEntries,
    ],
  );
  const { draft, setDraft, setPatch, flush } = useSectionDraft<CombatDraft>({
    source,
    syncKey: characterId,
    save: (value) => {
      // Пустые/нетронутые Add не уходят в лист; если изменений кроме них
      // нет, запись не делается, а при выходе из правки их убирает reset.
      const attacks = value.attacks.filter((atk) => atk.name.trim() !== '');
      const combatResources = value.combatResources.filter(
        (res) => res.description.trim() !== '',
      );
      const spellcastingEntries = value.spellcastingEntries.filter(
        (entry) => !isUntouchedEntry(entry, source.spellcastingEntries),
      );
      const normalized: CombatDraft = {
        combatStats: value.combatStats,
        exhaustion: value.exhaustion,
        hitDiceUsed: value.hitDiceUsed,
        attacks,
        combatResources,
        spellcastingEntries,
      };
      if (sameCombatDraft(normalized, source)) return;
      const patch: CombatPersistPatch = {
        armorClass: value.combatStats.armorClass,
        speed: value.combatStats.speed,
        initiative: value.combatStats.initiative,
        hitPoints: value.combatStats.hitPoints,
        temporaryHitPoints: value.combatStats.temporaryHitPoints,
        deathSaves: value.combatStats.deathSaves,
        hitPointsNotes: value.combatStats.hitPointsNotes ?? '',
        hpTracking: value.combatStats.hpTracking ?? '',
        exhaustion: value.exhaustion,
        hitDiceUsed: value.hitDiceUsed,
        attacks,
        combatResources,
        spellcastingEntries,
      };
      if (onPersist) {
        onPersist(patch);
        return;
      }
      updateCharacter(characterId, patch);
    },
  });

  const combatStats = draft.combatStats;
  const exhaustion = draft.exhaustion;
  const hitDiceUsed = draft.hitDiceUsed;
  const attacks = draft.attacks;
  const combatResources = draft.combatResources;
  const spellcastingEntries = draft.spellcastingEntries;

  const calculateAttackBonus = (
    ability: DnDAbility | 'none',
    useProficiency: boolean,
    manualBonus = 0,
  ) => {
    const statValue =
      ability === 'none' || !ability ? 10 : stats[ability] || 10;
    const mod = abilityModifier(statValue);
    const total =
      mod +
      (useProficiency ? proficiencyBonus : 0) +
      (Number.isFinite(manualBonus) ? manualBonus : 0);
    return total >= 0 ? `+${total}` : `${total}`;
  };

  const handleAttackFieldChange = (
    id: string,
    field: keyof DnDAttack,
    value: string | number | boolean | undefined,
  ) => {
    if (readOnly) return;
    setDraft((prev) => ({
      ...prev,
      attacks: prev.attacks.map((atk) =>
        atk.id === id ? ({ ...atk, [field]: value } as DnDAttack) : atk,
      ),
    }));
  };

  const addAttack = () => {
    if (readOnly) return;
    if (!editMode) setEditMode(true);
    // Имя пустое: нетронутый Add не должен сохраниться как «New attack».
    const newAttack: DnDAttack = {
      id: `atk-${Date.now()}`,
      name: '',
      ability: 'strength',
      useProficiencyBonus: true,
      damageDice: '1d6',
      damageModifier: '+0',
      notes: '',
    };
    setDraft((prev) => ({ ...prev, attacks: [...prev.attacks, newAttack] }));
    // Пустой Add не ждёт паузы: save отфильтрует его и сразу очистит dirty.
    flush();
  };

  const removeAttack = (id: string) => {
    if (readOnly) return;
    setDraft((prev) => ({
      ...prev,
      attacks: prev.attacks.filter((atk) => atk.id !== id),
    }));
  };

  const dexMod = abilityModifier(stats.dexterity || 10);
  const conMod = abilityModifier(stats.constitution || 10);
  const baseMaxHp = 8 + conMod;

  const activeMcLevelSum = progressionData.isMulticlass
    ? progressionData.multiclasses?.reduce(
        (sum, mc) =>
          sum + (mc.isDisabled || !isChosenMulticlass(mc) ? 0 : mc.level),
        0,
      ) || 0
    : 0;

  const primaryClassLevel = progressionData.isMulticlass
    ? Math.max(1, progressionData.level - activeMcLevelSum)
    : progressionData.level;

  let primaryDieSize = hitDieForClass(progressionData.characterClass);
  if (progressionData.characterClass.toLowerCase() === 'npc' && manualHitDice) {
    const match = manualHitDice.match(/1d(\d+)/i);
    if (match) {
      primaryDieSize = parseInt(match[1], 10);
    }
  }

  const hitDiceEntries = React.useMemo(() => {
    const entries: { className: string; level: number; dieSize: number }[] = [];
    entries.push({
      className: progressionData.characterClass,
      level: primaryClassLevel,
      dieSize: primaryDieSize,
    });
    if (progressionData.isMulticlass && progressionData.multiclasses) {
      for (const mc of progressionData.multiclasses) {
        if (!mc.isDisabled && isChosenMulticlass(mc)) {
          entries.push({
            className: mc.class,
            level: mc.level,
            dieSize: hitDieForClass(mc.class),
          });
        }
      }
    }
    return entries;
  }, [progressionData, primaryClassLevel, primaryDieSize]);

  const updateCombatStats = (patch: Partial<CombatStats>) => {
    if (readOnly) return;
    setDraft((prev) => ({
      ...prev,
      combatStats: { ...prev.combatStats, ...patch },
    }));
  };

  const handleHpMath = (op: 'sub' | 'rec') => {
    if (readOnly) return;
    const d = parseInt(hpDelta) || 0;
    if (d === 0) return;
    const next = {
      ...combatStats.hitPoints,
      current:
        op === 'sub'
          ? Math.max(0, combatStats.hitPoints.current - d)
          : Math.min(
              combatStats.hitPoints.max,
              combatStats.hitPoints.current + d,
            ),
    };
    setHpDelta('');
    if (editMode) {
      setDraft((prev) => ({
        ...prev,
        combatStats: { ...prev.combatStats, hitPoints: next },
      }));
      return;
    }
    updateCharacter(characterId, { hitPoints: next });
  };

  const handleHpNotes = (notes: string) => {
    if (readOnly) return;
    if (editMode) {
      setDraft((prev) => ({
        ...prev,
        combatStats: { ...prev.combatStats, hitPointsNotes: notes },
      }));
      return;
    }
    // В просмотре заметка из поповера сохраняется сразу.
    updateCharacter(characterId, { hitPointsNotes: notes });
  };

  const handleHpTracking = (value: string) => {
    if (readOnly) return;
    if (editMode) {
      setDraft((prev) => ({
        ...prev,
        combatStats: { ...prev.combatStats, hpTracking: value },
      }));
      return;
    }
    updateCharacter(characterId, { hpTracking: value });
  };

  const handleResourceCurrentChange = (id: string, delta: number) => {
    if (readOnly) return;
    const next = draft.combatResources.map((res) =>
      res.id === id
        ? {
            ...res,
            current: Math.max(0, Math.min(res.max, res.current + delta)),
          }
        : res,
    );
    if (editMode) {
      setPatch({ combatResources: next });
      return;
    }
    updateCharacter(characterId, { combatResources: next });
  };

  const handleResourceFieldChange = (
    id: string,
    field: keyof CombatResource,
    value: string | number,
  ) => {
    if (readOnly) return;
    setDraft((prev) => ({
      ...prev,
      combatResources: prev.combatResources.map((res) => {
        if (res.id !== id) return res;
        if (field === 'max') {
          const newMax = clampInt(value, 0, FIELD_LIMITS.pool, 0);
          return {
            ...res,
            max: newMax,
            current: Math.min(res.current, newMax),
          };
        }
        return { ...res, [field]: value };
      }),
    }));
  };

  const handleResourceNotes = (id: string, notes: string) => {
    if (readOnly) return;
    const next = draft.combatResources.map((res) =>
      res.id === id ? { ...res, notes } : res,
    );
    if (editMode) {
      setPatch({ combatResources: next });
      return;
    }
    updateCharacter(characterId, { combatResources: next });
  };

  const addResource = () => {
    if (readOnly) return;
    if (editMode) {
      const description = newResourceDesc.trim();
      if (!description) return;
      setDraft((prev) => ({
        ...prev,
        combatResources: [
          ...prev.combatResources,
          {
            id: `res-${Date.now()}`,
            description,
            current: newResourceMax,
            max: newResourceMax,
            notes: '',
          },
        ],
      }));
      setNewResourceDesc('');
      setNewResourceMax(1);
      return;
    }
    // Просмотр: Add включает правку и добавляет пустую строку в черновик;
    // пустой Add сразу досылается, чтобы save его отфильтровал.
    setEditMode(true);
    setDraft((prev) => ({
      ...prev,
      combatResources: [
        ...prev.combatResources,
        {
          id: `res-${Date.now()}`,
          description: '',
          current: 1,
          max: 1,
          notes: '',
        },
      ],
    }));
    flush();
  };

  const removeResource = (id: string) => {
    if (readOnly) return;
    setDraft((prev) => ({
      ...prev,
      combatResources: prev.combatResources.filter((res) => res.id !== id),
    }));
  };

  const handleDeathSaveChange = (
    type: 'successes' | 'failures',
    value: number,
  ) => {
    if (readOnly) return;
    const clamped = Math.max(0, Math.min(3, value));
    const next = { ...combatStats.deathSaves, [type]: clamped };
    if (editMode) {
      setDraft((prev) => ({
        ...prev,
        combatStats: { ...prev.combatStats, deathSaves: next },
      }));
      return;
    }
    updateCharacter(characterId, { deathSaves: next });
  };

  const resetDeathSaves = () => {
    if (readOnly) return;
    const next = { successes: 0, failures: 0 };
    if (editMode) {
      setDraft((prev) => ({
        ...prev,
        combatStats: { ...prev.combatStats, deathSaves: next },
      }));
      return;
    }
    updateCharacter(characterId, { deathSaves: next });
  };

  const handleExhaustionChange = (delta: number) => {
    if (readOnly) return;
    const next = Math.max(0, Math.min(6, exhaustion + delta));
    if (editMode) {
      setPatch({ exhaustion: next });
      return;
    }
    updateCharacter(characterId, { exhaustion: next });
  };

  const handleHitDiceUse = (className: string, delta: number) => {
    if (readOnly) return;
    const entry = hitDiceEntries.find((e) => e.className === className);
    if (!entry) return;
    const currentUsed = hitDiceUsed[className] || 0;
    const nextUsed = Math.max(0, Math.min(entry.level, currentUsed + delta));
    const next = { ...hitDiceUsed, [className]: nextUsed };
    if (editMode) {
      setPatch({ hitDiceUsed: next });
      return;
    }
    updateCharacter(characterId, { hitDiceUsed: next });
  };

  const handleLongRest = () => {
    if (readOnly) return;
    if (!editMode) {
      onLongRest?.();
      return;
    }
    // В правке отдых меняет черновик: «Не сохранять» вернёт и хиты, и кости,
    // и ячейки (их сброс уходит в черновик заклинаний через регистрацию).
    const restPatch = longRestPatch({
      level: progressionData.level,
      hitPoints: combatStats.hitPoints,
      temporaryHitPoints: combatStats.temporaryHitPoints,
      deathSaves: combatStats.deathSaves,
      hitDiceUsed,
      exhaustion,
    });
    if (!restPatch.hitPoints) return;
    setDraft((prev) => ({
      ...prev,
      combatStats: {
        ...prev.combatStats,
        hitPoints: restPatch.hitPoints ?? prev.combatStats.hitPoints,
        temporaryHitPoints:
          restPatch.temporaryHitPoints ?? prev.combatStats.temporaryHitPoints,
        deathSaves: restPatch.deathSaves ?? prev.combatStats.deathSaves,
      },
      hitDiceUsed: restPatch.hitDiceUsed ?? prev.hitDiceUsed,
      exhaustion: restPatch.exhaustion ?? prev.exhaustion,
    }));
    onResetSpellSlots?.();
  };

  // Формулы атаки и DC живут в `derive.ts` рядом с остальными производными:
  // секция подставляет только вход, а не повторяет математику.
  const calculateSpellAttack = (ability: DnDAbility | 'none') =>
    spellAttackBonus(ability, stats, proficiencyBonus);

  const calculateSpellSaveDC = (ability: DnDAbility | 'none') =>
    spellSaveDc(ability, stats, proficiencyBonus);

  // Track which abilities are already used to prevent duplicates
  const usedAbilities = React.useMemo(() => {
    return new Set(
      spellcastingEntries.map((e) => e.ability).filter((a) => a !== 'none'),
    );
  }, [spellcastingEntries]);

  // Пересчёт бонуса атаки и DC заклинаний при смене характеристик/бонуса
  // мастерства: сервер делает то же при записи, а черновик не должен
  // показывать устаревшие числа. Ручная правка полей не затирается, пока
  // характеристики не изменились.
  const spellcastingEntriesRef = React.useRef(spellcastingEntries);
  React.useEffect(() => {
    spellcastingEntriesRef.current = spellcastingEntries;
  });
  React.useEffect(() => {
    const current = spellcastingEntriesRef.current;
    let changed = false;
    const updated = current.map((entry) => {
      if (entry.ability === 'none' || !entry.ability) return entry;
      const attackBonus = spellAttackBonus(
        entry.ability,
        stats,
        proficiencyBonus,
      );
      const saveDC = spellSaveDc(entry.ability, stats, proficiencyBonus);
      if (entry.attackBonus === attackBonus && entry.saveDC === saveDC) {
        return entry;
      }
      changed = true;
      return { ...entry, attackBonus, saveDC };
    });
    if (!changed) return;
    setDraft((prev) => ({ ...prev, spellcastingEntries: updated }));
  }, [stats, proficiencyBonus, setDraft]);

  const handleSpellcastingFieldChange = (
    id: string,
    field: keyof SpellcastingEntry,
    value: string | number,
  ) => {
    if (readOnly) return;
    setDraft((prev) => ({
      ...prev,
      spellcastingEntries: prev.spellcastingEntries.map((entry) => {
        if (entry.id !== id) return entry;
        const updated = { ...entry, [field]: value };
        if (field === 'ability' && typeof value === 'string') {
          const ability = value as DnDAbility | 'none';
          updated.attackBonus = calculateSpellAttack(ability);
          updated.saveDC = calculateSpellSaveDC(ability);
        }
        return updated;
      }),
    }));
  };

  const handleSpellcastingNotes = (id: string, notes: string) => {
    if (readOnly) return;
    const updated = draft.spellcastingEntries.map((entry) =>
      entry.id === id ? { ...entry, notes } : entry,
    );
    if (editMode) {
      setPatch({ spellcastingEntries: updated });
      return;
    }
    updateCharacter(characterId, { spellcastingEntries: updated });
  };

  const addSpellcastingEntry = () => {
    if (readOnly) return;
    if (!editMode) setEditMode(true);
    const newEntry: SpellcastingEntry = {
      id: `spellcast-${Date.now()}`,
      ability: 'none',
      attackBonus: '+0',
      saveDC: 10,
    };
    setDraft((prev) => ({
      ...prev,
      spellcastingEntries: [...prev.spellcastingEntries, newEntry],
    }));
    // Нетронутая запись не ждёт паузы: save отфильтрует её и очистит dirty.
    flush();
  };

  const removeSpellcastingEntry = (id: string) => {
    if (readOnly) return;
    setDraft((prev) => ({
      ...prev,
      spellcastingEntries: prev.spellcastingEntries.filter(
        (entry) => entry.id !== id,
      ),
    }));
  };

  return (
    <div
      id={`${idp}combat-section`}
      className={cn(
        'space-y-6 md:col-span-4',
        isPhoneView && activeCompactSection !== 'combat-section' && 'hidden',
      )}
    >
      <Card id={`${idp}combat-stats-card`}>
        <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
          <MicroTitle>{t('dnd.combatStats')}</MicroTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-3 gap-4 p-4 pt-0 text-center">
          <div className="bg-background rounded-lg border p-2">
            <MicroTitle className="tracking-normal">
              {t('dnd.armorClass')}
            </MicroTitle>
            {editMode ? (
              <Input
                type="number"
                aria-label={t('dnd.armorClass')}
                value={
                  combatStats.armorClass === 0 ? '' : combatStats.armorClass
                }
                onChange={(e) =>
                  updateCombatStats({
                    armorClass: clampInt(e.target.value, 0, 100, 0),
                  })
                }
                className="h-9 w-full text-center max-md:h-10"
              />
            ) : (
              <div className="text-sm font-bold">{combatStats.armorClass}</div>
            )}
            <div className="text-muted-foreground text-9px mt-1 font-medium">
              {t('dnd.baseUnarmoredAC')} {10 + dexMod}
            </div>
          </div>
          <div className="bg-background rounded-lg border p-2">
            <MicroTitle className="tracking-normal">
              {t('dnd.initiative')}
            </MicroTitle>
            {editMode ? (
              <Input
                type="number"
                aria-label={t('dnd.initiative')}
                value={
                  combatStats.initiative === 0 ? '' : combatStats.initiative
                }
                onChange={(e) =>
                  updateCombatStats({
                    initiative: clampInt(e.target.value, -100, 100, 0),
                  })
                }
                className="h-9 w-full text-center max-md:h-10"
              />
            ) : (
              <div className="text-sm font-bold">
                {(() => {
                  const total = dexMod + combatStats.initiative;
                  return total >= 0 ? `+${total}` : total;
                })()}
              </div>
            )}
          </div>
          <div className="bg-background rounded-lg border p-2">
            <MicroTitle className="tracking-normal">
              {t('dnd.speed')}
            </MicroTitle>
            {editMode ? (
              typeof combatStats.speed === 'string' ? (
                <Input
                  type="text"
                  aria-label={t('dnd.speed')}
                  value={combatStats.speed}
                  onChange={(e) => updateCombatStats({ speed: e.target.value })}
                  className="h-9 w-full text-center max-md:h-10"
                />
              ) : (
                <Input
                  type="number"
                  aria-label={t('dnd.speed')}
                  value={combatStats.speed === 0 ? '' : combatStats.speed}
                  onChange={(e) =>
                    updateCombatStats({
                      speed: clampInt(e.target.value, 0, 1000, 0),
                    })
                  }
                  className="h-9 w-full text-center max-md:h-10"
                />
              )
            ) : (
              <div className="text-sm font-bold">
                {formatSpeed(combatStats.speed, t('dnd.feetShort'))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card id={`${idp}hit-points-card`}>
        <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
          <div className="flex items-center gap-2">
            <MicroTitle>{t('dnd.hitPoints')}</MicroTitle>
            {!hideNotes && (
              <Popover>
                <PopoverTrigger asChild>
                  <MicroButton
                    variant={combatStats.hitPointsNotes ? 'secondary' : 'ghost'}
                    className="shrink-0"
                    title={t('dnd.healthNotes')}
                  >
                    <Info className="h-3 w-3" />
                  </MicroButton>
                </PopoverTrigger>
                <PopoverContent className="w-64">
                  <Label className="mb-2 block text-xs">
                    {t('dnd.healthNotes')}
                  </Label>
                  <Textarea
                    defaultValue={combatStats.hitPointsNotes || ''}
                    readOnly={readOnly}
                    onBlur={(e) => handleHpNotes(e.target.value)}
                    placeholder={t('common.notes')}
                    className="mt-2 min-h-[100px] text-sm"
                  />
                </PopoverContent>
              </Popover>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4 p-4 pt-0">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-4">
              <div className="rounded border p-2 text-center">
                <div className="text-muted-foreground text-9px mb-1 italic">
                  {t('dnd.baseValue')}: {baseMaxHp}
                </div>
                <MicroTitle className="text-card-foreground tracking-normal">
                  {t('dnd.maximum')}
                </MicroTitle>
                {editMode ? (
                  <Input
                    type="number"
                    aria-label={t('dnd.maximum')}
                    value={
                      combatStats.hitPoints.max === 0
                        ? ''
                        : combatStats.hitPoints.max
                    }
                    onChange={(e) =>
                      updateCombatStats({
                        hitPoints: {
                          ...combatStats.hitPoints,
                          max: clampInt(
                            e.target.value,
                            0,
                            FIELD_LIMITS.pool,
                            0,
                          ),
                        },
                      })
                    }
                    className="h-8 text-center max-md:h-10"
                  />
                ) : (
                  <div className="text-base font-bold">
                    {combatStats.hitPoints.max}
                  </div>
                )}
              </div>
              <div className="rounded border p-2 text-center">
                <MicroTitle className="text-card-foreground tracking-normal">
                  {t('common.current')}
                </MicroTitle>
                {editMode ? (
                  <Input
                    type="number"
                    aria-label={t('common.current')}
                    value={
                      combatStats.hitPoints.current === 0
                        ? ''
                        : combatStats.hitPoints.current
                    }
                    onChange={(e) =>
                      updateCombatStats({
                        hitPoints: {
                          ...combatStats.hitPoints,
                          current: clampInt(
                            e.target.value,
                            -FIELD_LIMITS.pool,
                            FIELD_LIMITS.pool,
                            0,
                          ),
                        },
                      })
                    }
                    className="h-8 text-center max-md:h-10"
                  />
                ) : (
                  <div className="text-primary text-base font-bold">
                    {combatStats.hitPoints.current}
                  </div>
                )}
              </div>
            </div>
            <div className="space-y-4">
              <div className="rounded border p-2 text-center">
                <MicroTitle className="text-card-foreground tracking-normal">
                  {t('dnd.temp')}
                </MicroTitle>
                {editMode ? (
                  <Input
                    type="number"
                    aria-label={t('dnd.temp')}
                    value={
                      combatStats.temporaryHitPoints === 0
                        ? ''
                        : combatStats.temporaryHitPoints
                    }
                    onChange={(e) =>
                      updateCombatStats({
                        temporaryHitPoints: clampInt(
                          e.target.value,
                          0,
                          FIELD_LIMITS.pool,
                          0,
                        ),
                      })
                    }
                    className="h-8 text-center max-md:h-10"
                  />
                ) : (
                  <div className="text-base font-bold">
                    {combatStats.temporaryHitPoints || 0}
                  </div>
                )}
              </div>
              {!readOnly && (
                <div className="flex flex-col gap-2">
                  <Input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    placeholder="+/-"
                    value={hpDelta}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9]/g, '');
                      setHpDelta(val);
                    }}
                    className="h-8 text-center max-md:h-10"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="max-md:h-10"
                      onClick={() => handleHpMath('sub')}
                    >
                      {t('common.damage')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="max-md:h-10"
                      onClick={() => handleHpMath('rec')}
                    >
                      {t('dnd.heal')}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {!hideNotes && (
            <div className="border-t pt-4">
              <MicroTitle className="text-card-foreground mb-2 block tracking-normal">
                {t('dnd.hpTracking')}
              </MicroTitle>
              <Textarea
                value={combatStats.hpTracking || ''}
                readOnly={readOnly}
                onChange={(e) => handleHpTracking(e.target.value)}
                placeholder={t('dnd.trackConditions')}
                className="min-h-[80px] resize-none text-xs"
              />
            </div>
          )}
        </CardContent>
      </Card>

      <Card id={`${idp}death-saves-exhaustion-card`}>
        <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
          <MicroTitle>{t('dnd.deathSavesAndExhaustion')}</MicroTitle>
          {/* h-6: компактная кнопка «Сброс» в шапке карточки; ядровый `sm`
              (36 px) переносит заголовок на узкой ширине. */}
          {!readOnly && (
            <Button
              variant="ghost"
              size="sm"
              className="text-10px h-6 max-md:h-10"
              onClick={resetDeathSaves}
            >
              {t('dnd.reset')}
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4 p-4 pt-0">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <MicroTitle className="text-success tracking-normal">
                {t('dnd.successes')}
              </MicroTitle>
              <div className="flex items-center gap-2">
                {!readOnly && (
                  <Button
                    size="icon-xs-touch"
                    variant="outline"
                    aria-label={`${t('dnd.successes')} −`}
                    onClick={() =>
                      handleDeathSaveChange(
                        'successes',
                        combatStats.deathSaves.successes - 1,
                      )
                    }
                  >
                    <Minus className="h-3 w-3" />
                  </Button>
                )}
                <div className="flex gap-1">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className={cn(
                        'h-4 w-4 rounded-full border-2',
                        i < combatStats.deathSaves.successes
                          ? 'dnd-fill-ok'
                          : 'border-muted-foreground/30',
                      )}
                    />
                  ))}
                </div>
                {!readOnly && (
                  <Button
                    size="icon-xs-touch"
                    variant="outline"
                    aria-label={`${t('dnd.successes')} +`}
                    onClick={() =>
                      handleDeathSaveChange(
                        'successes',
                        combatStats.deathSaves.successes + 1,
                      )
                    }
                  >
                    <Plus className="h-3 w-3" />
                  </Button>
                )}
              </div>
            </div>
            <div className="space-y-2">
              <MicroTitle className="text-destructive-soft-foreground tracking-normal">
                {t('dnd.failures')}
              </MicroTitle>
              <div className="flex items-center gap-2">
                {!readOnly && (
                  <Button
                    size="icon-xs-touch"
                    variant="outline"
                    aria-label={`${t('dnd.failures')} −`}
                    onClick={() =>
                      handleDeathSaveChange(
                        'failures',
                        combatStats.deathSaves.failures - 1,
                      )
                    }
                  >
                    <Minus className="h-3 w-3" />
                  </Button>
                )}
                <div className="flex gap-1">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className={cn(
                        'h-4 w-4 rounded-full border-2',
                        i < combatStats.deathSaves.failures
                          ? 'dnd-fill-fail'
                          : 'border-muted-foreground/30',
                      )}
                    />
                  ))}
                </div>
                {!readOnly && (
                  <Button
                    size="icon-xs-touch"
                    variant="outline"
                    aria-label={`${t('dnd.failures')} +`}
                    onClick={() =>
                      handleDeathSaveChange(
                        'failures',
                        combatStats.deathSaves.failures + 1,
                      )
                    }
                  >
                    <Plus className="h-3 w-3" />
                  </Button>
                )}
              </div>
            </div>
          </div>
          <div className="border-t pt-3">
            <div className="mb-2 flex items-center justify-between">
              <MicroTitle className="text-card-foreground tracking-normal">
                {t('dnd.exhaustion')}
              </MicroTitle>
              <div className="flex items-center gap-2">
                {!readOnly && (
                  <Button
                    size="icon-xs-touch"
                    variant="outline"
                    aria-label={`${t('dnd.exhaustion')}: ${t('common.decrease')}`}
                    onClick={() => handleExhaustionChange(-1)}
                    disabled={exhaustion <= 0}
                  >
                    <Minus className="h-3 w-3" />
                  </Button>
                )}
                <span
                  className={cn(
                    'w-6 text-center text-lg font-black',
                    exhaustion >= 5
                      ? 'dnd-severity-critical'
                      : exhaustion >= 3
                        ? 'dnd-severity-serious'
                        : exhaustion >= 1
                          ? 'dnd-severity-mild'
                          : 'dnd-severity-ok',
                  )}
                >
                  {exhaustion}
                </span>
                {!readOnly && (
                  <Button
                    size="icon-xs-touch"
                    variant="outline"
                    aria-label={`${t('dnd.exhaustion')}: ${t('common.increase')}`}
                    onClick={() => handleExhaustionChange(1)}
                    disabled={exhaustion >= 6}
                  >
                    <Plus className="h-3 w-3" />
                  </Button>
                )}
              </div>
            </div>

            {exhaustion === 0 ? (
              <p className="text-10px dnd-severity-ok text-center font-medium">
                {t('dnd.noExhaustionEffects')}
              </p>
            ) : (
              <ul className="space-y-1">
                {exhaustionEffects.slice(0, exhaustion).map((effect, index) => (
                  <li
                    key={index}
                    className={cn(
                      'text-10px flex items-start gap-1.5',
                      exhaustion >= 5
                        ? 'dnd-severity-critical'
                        : exhaustion >= 3
                          ? 'dnd-severity-serious'
                          : 'dnd-severity-mild',
                    )}
                  >
                    <span className="min-w-[12px] font-bold">{index + 1}.</span>
                    <span>{effect}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>

      <Card
        id={`${idp}hit-dice-card`}
        className={hideHitDice ? 'hidden' : undefined}
      >
        <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
          <MicroTitle>{t('dnd.hitDice')}</MicroTitle>
          {/* h-6: компактная кнопка «Долгий отдых» в шапке карточки костей
              хитов; ядровый `sm` (36 px) ломает строку заголовка. */}
          {!readOnly && (
            <Button
              variant="ghost"
              size="sm"
              className="text-10px h-6 max-md:h-10"
              onClick={handleLongRest}
              disabled={
                (!editMode && !onLongRest) || combatStats.hitPoints.current < 1
              }
              title={
                combatStats.hitPoints.current < 1
                  ? t('dnd.longRestNeedsHp')
                  : undefined
              }
            >
              {t('dnd.longRest')}
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-3 p-4 pt-0">
          {hitDiceEntries.map((entry) => {
            const used = hitDiceUsed[entry.className] || 0;
            const remaining = entry.level - used;
            const isNpc = entry.className.toLowerCase() === 'npc';

            return (
              <div
                key={entry.className}
                className="bg-muted/10 flex flex-wrap items-center justify-between gap-y-2 rounded border p-2"
              >
                <div className="flex flex-col">
                  <span className="text-xs font-bold">{entry.className}</span>
                  <span className="text-muted-foreground text-9px uppercase">
                    {entry.level}d{entry.dieSize}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {!readOnly &&
                    isNpc &&
                    manualHitDice !== undefined &&
                    onManualHitDiceChange && (
                      <Select
                        value={`1d${entry.dieSize}`}
                        onValueChange={(v) => onManualHitDiceChange(v)}
                      >
                        <SelectTrigger
                          className="h-8 w-20 text-xs font-bold max-md:h-10"
                          aria-label={t('dnd.hitDice')}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {['1d6', '1d8', '1d10', '1d12'].map((option) => (
                            <SelectItem
                              key={option}
                              value={option}
                              className="text-xs font-bold"
                            >
                              {option}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}

                  {!readOnly && (
                    <Button
                      size="icon-xs-touch"
                      variant="outline"
                      aria-label={`${t('dnd.hitDice')} ${entry.className}: ${t('common.decrease')}`}
                      onClick={() => handleHitDiceUse(entry.className, 1)}
                      disabled={remaining <= 0}
                    >
                      <Minus className="h-3 w-3" />
                    </Button>
                  )}
                  <span className="w-12 text-center text-sm font-black">
                    {remaining} / {entry.level}
                  </span>
                  {!readOnly && (
                    <Button
                      size="icon-xs-touch"
                      variant="outline"
                      aria-label={`${t('dnd.hitDice')} ${entry.className}: ${t('common.increase')}`}
                      onClick={() => handleHitDiceUse(entry.className, -1)}
                      disabled={used <= 0}
                    >
                      <Plus className="h-3 w-3" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          <p className="text-muted-foreground text-9px leading-snug">
            {t('dnd.shortRestHint')}
          </p>
        </CardContent>
      </Card>

      <Card
        id={`${idp}attacks-and-spellcasting-box`}
        className={hideAttacks ? 'hidden' : undefined}
      >
        <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
          <MicroTitle>{t('dnd.attacksAndSpellcasting')}</MicroTitle>
        </CardHeader>
        <CardContent className="space-y-4 p-4 pt-0">
          {spellcastingEntries.map((entry) => (
            <div
              key={entry.id}
              // На телефоне 12-колоночная строка сжимала поля до ~36 px:
              // перестраиваем её в две колонки, а полные ячейки — на всю
              // ширину. Десктопная сетка не меняется.
              className="border-muted/20 bg-muted/10 grid grid-cols-12 items-center gap-2 rounded border p-2 max-md:grid-cols-2"
            >
              <div
                className={cn(
                  'col-span-4 w-full max-md:relative max-md:col-span-2',
                  !hideNotes && 'max-md:pr-10',
                )}
              >
                <div className="mb-1 flex min-h-5 items-center gap-1 max-md:min-h-10">
                  {!hideNotes && (
                    <Popover>
                      <PopoverTrigger asChild>
                        <MicroButton
                          variant={entry.notes ? 'secondary' : 'ghost'}
                          className="shrink-0 max-md:absolute max-md:top-0 max-md:right-0"
                          title={t('common.notes')}
                        >
                          <Info className="h-3 w-3" />
                        </MicroButton>
                      </PopoverTrigger>
                      <PopoverContent className="w-64">
                        <Label className="mb-2 block text-xs">
                          {t('common.notes')}:{' '}
                          {entry.ability === 'none'
                            ? t('dnd.spellcasting')
                            : t(`common.${entry.ability}`)}
                        </Label>
                        <Textarea
                          defaultValue={entry.notes || ''}
                          readOnly={readOnly}
                          onBlur={(e) =>
                            handleSpellcastingNotes(entry.id, e.target.value)
                          }
                          placeholder={t('common.notes')}
                          className="mt-2 min-h-[100px] text-sm"
                        />
                      </PopoverContent>
                    </Popover>
                  )}
                  <Label
                    title={t('dnd.ability')}
                    className="text-muted-foreground text-9px uppercase"
                  >
                    {t('dnd.abilityShort')}
                  </Label>
                </div>
                {editMode ? (
                  <Select
                    value={entry.ability}
                    onValueChange={(v) =>
                      handleSpellcastingFieldChange(entry.id, 'ability', v)
                    }
                  >
                    <SelectTrigger
                      className="h-8 text-xs max-md:h-10"
                      aria-label={t('dnd.ability')}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t('common.none')}</SelectItem>
                      <SelectItem
                        value="strength"
                        disabled={
                          usedAbilities.has('strength') &&
                          entry.ability !== 'strength'
                        }
                      >
                        {t('common.strength')}
                      </SelectItem>
                      <SelectItem
                        value="dexterity"
                        disabled={
                          usedAbilities.has('dexterity') &&
                          entry.ability !== 'dexterity'
                        }
                      >
                        {t('common.dexterity')}
                      </SelectItem>
                      <SelectItem
                        value="constitution"
                        disabled={
                          usedAbilities.has('constitution') &&
                          entry.ability !== 'constitution'
                        }
                      >
                        {t('common.constitution')}
                      </SelectItem>
                      <SelectItem
                        value="intelligence"
                        disabled={
                          usedAbilities.has('intelligence') &&
                          entry.ability !== 'intelligence'
                        }
                      >
                        {t('common.intelligence')}
                      </SelectItem>
                      <SelectItem
                        value="wisdom"
                        disabled={
                          usedAbilities.has('wisdom') &&
                          entry.ability !== 'wisdom'
                        }
                      >
                        {t('common.wisdom')}
                      </SelectItem>
                      <SelectItem
                        value="charisma"
                        disabled={
                          usedAbilities.has('charisma') &&
                          entry.ability !== 'charisma'
                        }
                      >
                        {t('common.charisma')}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="text-xs font-bold">
                    {entry.ability === 'none'
                      ? t('common.none')
                      : t(`common.${entry.ability}`)}
                  </span>
                )}
              </div>
              <div className="col-span-2 w-full max-md:col-span-1">
                <Label
                  title={t('dnd.spellcastingClass')}
                  className="text-muted-foreground text-9px mb-1 flex min-h-5 items-center uppercase max-md:min-h-10"
                >
                  {t('dnd.spellcastingClassShort')}
                </Label>
                {editMode ? (
                  <Select
                    value={entry.class ?? 'none'}
                    onValueChange={(value) =>
                      handleSpellcastingFieldChange(
                        entry.id,
                        'class',
                        value === 'none' ? '' : value,
                      )
                    }
                  >
                    <SelectTrigger
                      className="h-8 text-xs max-md:h-10"
                      aria-label={t('dnd.spellcastingClass')}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t('common.none')}</SelectItem>
                      {DND_CLASS_NAMES.map((className) => (
                        <SelectItem key={className} value={className}>
                          {className}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="text-xs font-bold">
                    {entry.class || '-'}
                  </span>
                )}
              </div>
              <div className="col-span-3 w-full max-md:col-span-1">
                <Label
                  title={t('dnd.atkBonus')}
                  className="text-muted-foreground text-9px mb-1 flex min-h-5 items-center uppercase max-md:min-h-10"
                >
                  {t('dnd.atkBonusShort')}
                </Label>
                {editMode ? (
                  <Input
                    aria-label={t('dnd.atkBonus')}
                    value={entry.attackBonus}
                    onChange={(e) =>
                      handleSpellcastingFieldChange(
                        entry.id,
                        'attackBonus',
                        e.target.value,
                      )
                    }
                    className="h-8 text-center text-xs max-md:h-10"
                  />
                ) : (
                  <span className="text-xs font-bold">
                    {entry.attackBonus || '-'}
                  </span>
                )}
              </div>
              <div className="col-span-2 w-full max-md:col-span-1">
                <Label
                  title={t('dnd.spellSaveDC')}
                  className="text-muted-foreground text-9px mb-1 flex min-h-5 items-center uppercase max-md:min-h-10"
                >
                  {t('dnd.spellSaveDCShort')}
                </Label>
                {editMode ? (
                  <Input
                    type="number"
                    aria-label={t('dnd.spellSaveDC')}
                    value={entry.saveDC === 0 ? '' : entry.saveDC}
                    onChange={(e) =>
                      handleSpellcastingFieldChange(
                        entry.id,
                        'saveDC',
                        clampInt(e.target.value, 0, 100, 0),
                      )
                    }
                    className="h-8 text-center text-xs max-md:h-10"
                  />
                ) : (
                  <span className="text-xs font-bold">
                    {entry.saveDC || '-'}
                  </span>
                )}
              </div>
              <div className="col-span-1 flex justify-end">
                {/* icon-md + touch: 32 px на десктопе и 40 px на телефоне;
                    ядрового `icon-md-touch` нет — осознанный allowance. */}
                {editMode && !readOnly && (
                  <Button
                    variant="ghost"
                    size="icon-md"
                    className="text-destructive-soft-foreground shrink-0 max-md:h-10 max-md:w-10"
                    aria-label={`${t('common.delete')}: ${t('dnd.spellcasting')}`}
                    onClick={() => removeSpellcastingEntry(entry.id)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                )}
              </div>
            </div>
          ))}
          {!readOnly && (
            <Button
              variant="outline"
              size="dense"
              className="text-10px mt-2 w-full"
              onClick={addSpellcastingEntry}
              disabled={usedAbilities.size >= 6}
            >
              <Plus className="mr-1 h-3 w-3" /> {t('dnd.addSpellcastingEntry')}
            </Button>
          )}

          <div className="border-t pt-4">
            {/* Второй блок карточки — только атаки: общий заголовок
                «Attack & Spellcasting» остаётся у карточки и блока заклинаний. */}
            <MicroTitle className="mb-2 block tracking-normal">
              {t('dnd.attacks')}
            </MicroTitle>
            {attacks.map((atk) => (
              <div
                key={atk.id}
                className="border-muted/20 bg-muted/10 mb-2 grid grid-cols-12 items-center gap-2 rounded border p-2 max-md:grid-cols-2"
              >
                <div className="col-span-2 w-full max-md:col-span-2">
                  <Label className="text-muted-foreground text-9px mb-1 block uppercase">
                    {t('common.name')}
                  </Label>
                  {editMode ? (
                    <Input
                      value={atk.name}
                      onChange={(e) =>
                        handleAttackFieldChange(atk.id, 'name', e.target.value)
                      }
                      placeholder={t('dnd.newAttack')}
                      className="h-8 text-xs max-md:h-10"
                    />
                  ) : (
                    <span className="text-xs font-bold">{atk.name}</span>
                  )}
                </div>
                <div className="col-span-2 w-full max-md:col-span-2">
                  <Label
                    title={t('dnd.ability')}
                    className="text-muted-foreground text-9px mb-1 block uppercase"
                  >
                    {t('dnd.abilityShort')}
                  </Label>
                  {editMode ? (
                    <Select
                      value={atk.ability || 'strength'}
                      onValueChange={(v) =>
                        handleAttackFieldChange(atk.id, 'ability', v)
                      }
                    >
                      <SelectTrigger
                        className="h-8 text-xs max-md:h-10"
                        aria-label={t('dnd.ability')}
                        title={abilityFullLabel(t, atk.ability)}
                      >
                        <SelectValue>
                          {abilityAbbrLabel(t, atk.ability)}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">{t('common.none')}</SelectItem>
                        <SelectItem value="strength">
                          {t('common.strength')}
                        </SelectItem>
                        <SelectItem value="dexterity">
                          {t('common.dexterity')}
                        </SelectItem>
                        <SelectItem value="constitution">
                          {t('common.constitution')}
                        </SelectItem>
                        <SelectItem value="intelligence">
                          {t('common.intelligence')}
                        </SelectItem>
                        <SelectItem value="wisdom">
                          {t('common.wisdom')}
                        </SelectItem>
                        <SelectItem value="charisma">
                          {t('common.charisma')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  ) : (
                    <span className="text-xs font-bold">
                      {abilityFullLabel(t, atk.ability)}
                    </span>
                  )}
                </div>
                <div className="col-span-1 w-full">
                  <Label
                    title={t('dnd.proficiencyFull')}
                    className="text-muted-foreground text-9px mb-1 block uppercase"
                  >
                    {t('dnd.proficiency')}
                  </Label>
                  <div className="flex justify-center">
                    {editMode ? (
                      <SheetCheckbox
                        aria-label={t('dnd.proficiency')}
                        checked={atk.useProficiencyBonus}
                        onCheckedChange={(v) =>
                          handleAttackFieldChange(
                            atk.id,
                            'useProficiencyBonus',
                            !!v,
                          )
                        }
                        className="h-5 w-5"
                      />
                    ) : (
                      <span className="text-xs font-bold">
                        {atk.useProficiencyBonus ? '✓' : '-'}
                      </span>
                    )}
                  </div>
                </div>
                <div className="col-span-2 w-full max-md:col-span-1">
                  <Label
                    title={t('dnd.atkBonus')}
                    className="text-muted-foreground text-9px mb-1 block uppercase"
                  >
                    {t('dnd.atkBonusShort')}
                  </Label>
                  {editMode ? (
                    <Input
                      type="number"
                      aria-label={t('dnd.atkBonus')}
                      value={
                        attackBonusDrafts[atk.id] ??
                        (atk.attackBonus === undefined
                          ? ''
                          : String(atk.attackBonus))
                      }
                      onChange={(e) => {
                        const raw = e.target.value;
                        setAttackBonusDrafts((previous) => ({
                          ...previous,
                          [atk.id]: raw,
                        }));
                        const trimmed = raw.trim();
                        if (trimmed === '') {
                          handleAttackFieldChange(
                            atk.id,
                            'attackBonus',
                            undefined,
                          );
                        } else if (/^-?\d+$/.test(trimmed)) {
                          handleAttackFieldChange(
                            atk.id,
                            'attackBonus',
                            clampInt(trimmed, -100, 100, 0),
                          );
                        }
                      }}
                      onBlur={() => {
                        const raw = attackBonusDrafts[atk.id];
                        if (raw === undefined) return;
                        const trimmed = raw.trim();
                        handleAttackFieldChange(
                          atk.id,
                          'attackBonus',
                          trimmed === '' || trimmed === '-'
                            ? undefined
                            : clampInt(trimmed, -100, 100, 0),
                        );
                        setAttackBonusDrafts((previous) => {
                          const next = { ...previous };
                          delete next[atk.id];
                          return next;
                        });
                      }}
                      className="h-8 text-center text-xs max-md:h-10"
                      placeholder="+0"
                    />
                  ) : (
                    <span className="text-xs font-bold">
                      {calculateAttackBonus(
                        atk.ability || 'none',
                        atk.useProficiencyBonus,
                        atk.attackBonus ?? 0,
                      )}
                    </span>
                  )}
                </div>
                <div className="col-span-2 w-full max-md:col-span-2">
                  <Label className="text-muted-foreground text-9px mb-1 block uppercase">
                    {t('dnd.dice')}
                  </Label>
                  {editMode ? (
                    <Select
                      value={atk.damageDice}
                      onValueChange={(v) =>
                        handleAttackFieldChange(atk.id, 'damageDice', v)
                      }
                    >
                      <SelectTrigger
                        className="h-8 text-xs max-md:h-10"
                        aria-label={t('dnd.dice')}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[
                          '1d4',
                          '1d6',
                          '1d8',
                          '1d10',
                          '1d12',
                          '1d20',
                          '2d6',
                          '2d8',
                          '2d10',
                          '2d12',
                          '2d20',
                          '3d6',
                          '4d6',
                          '5d6',
                          '6d6',
                          '8d6',
                          '10d6',
                        ].map((d) => (
                          <SelectItem key={d} value={d}>
                            {d}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <span className="text-xs font-bold">{atk.damageDice}</span>
                  )}
                </div>
                <div className="col-span-2 w-full max-md:col-span-1">
                  <Label className="text-muted-foreground text-9px mb-1 block uppercase">
                    {t('dnd.modifier')}
                  </Label>
                  {editMode ? (
                    <Input
                      value={atk.damageModifier}
                      onChange={(e) =>
                        handleAttackFieldChange(
                          atk.id,
                          'damageModifier',
                          e.target.value,
                        )
                      }
                      className="h-8 text-center text-xs max-md:h-10"
                      placeholder="+0"
                    />
                  ) : (
                    <span className="text-xs font-bold">
                      {atk.damageModifier || '+0'}
                    </span>
                  )}
                </div>
                <div className="col-span-1 flex justify-end">
                  {/* icon-md + touch: 32 px на десктопе и 40 px на телефоне;
                      ядрового `icon-md-touch` нет — осознанный allowance. */}
                  {editMode && !readOnly && (
                    <Button
                      variant="ghost"
                      size="icon-md"
                      className="text-destructive-soft-foreground shrink-0 max-md:h-10 max-md:w-10"
                      aria-label={
                        atk.name
                          ? `${t('common.delete')}: ${atk.name}`
                          : t('common.delete')
                      }
                      onClick={() => removeAttack(atk.id)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  )}
                </div>
                <div className="col-span-12 grid grid-cols-12 items-center gap-2 border-t pt-2 max-md:col-span-2">
                  <div className="col-span-4 w-full">
                    <Label className="text-muted-foreground text-9px mb-1 block uppercase">
                      {t('dnd.damageType')}
                    </Label>
                    {editMode ? (
                      <Select
                        value={atk.damageType ?? 'none'}
                        onValueChange={(value) =>
                          handleAttackFieldChange(
                            atk.id,
                            'damageType',
                            value === 'none'
                              ? undefined
                              : (value as DnDDamageType),
                          )
                        }
                      >
                        <SelectTrigger
                          className="h-8 text-xs max-md:h-10"
                          aria-label={t('dnd.damageType')}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">
                            {t('common.none')}
                          </SelectItem>
                          {DND_DAMAGE_TYPES.map((type) => (
                            <SelectItem key={type} value={type}>
                              {t(DAMAGE_TYPE_LABEL_KEYS[type])}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <span className="text-xs font-bold">
                        {atk.damageType
                          ? t(DAMAGE_TYPE_LABEL_KEYS[atk.damageType])
                          : '-'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {!readOnly && (
              <Button
                variant="outline"
                size="dense"
                className="text-10px mt-2 w-full"
                onClick={addAttack}
              >
                <Plus className="mr-1 h-3 w-3" /> {t('dnd.addAttack')}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Card id={`${idp}combat-resources-card`}>
        <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
          <MicroTitle>{t('dnd.combatResources')}</MicroTitle>
        </CardHeader>
        <CardContent className="space-y-2 p-4 pt-0">
          {combatResources.length === 0 && !editMode && (
            <p className="text-muted-foreground rounded-lg border border-dashed py-2 text-center text-xs italic">
              {t('dnd.noResources')}
            </p>
          )}
          {combatResources.map((res) => (
            <div
              key={res.id}
              className="border-muted/20 bg-muted/10 flex flex-wrap items-center justify-between gap-y-2 rounded border p-2"
            >
              {editMode ? (
                <div className="mr-2 flex flex-1 flex-col gap-1">
                  <Input
                    value={res.description}
                    onChange={(e) =>
                      handleResourceFieldChange(
                        res.id,
                        'description',
                        e.target.value,
                      )
                    }
                    className="h-7 text-xs max-md:h-10"
                    placeholder={t('common.resourceName')}
                  />
                  <div className="flex items-center gap-1">
                    <span className="text-muted-foreground text-9px shrink-0 font-bold uppercase">
                      {t('dnd.maximum')}
                    </span>
                    <Input
                      type="number"
                      aria-label={t('dnd.maximum')}
                      value={res.max === 0 ? '' : res.max}
                      onChange={(e) =>
                        handleResourceFieldChange(res.id, 'max', e.target.value)
                      }
                      className="text-10px h-7 w-16 text-center max-md:h-10"
                      min={0}
                    />
                    {!hideNotes && (
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button
                            variant={res.notes ? 'secondary' : 'ghost'}
                            size="icon-xs-touch"
                            className="shrink-0"
                            aria-label={`${t('common.notesFor')} ${res.description || t('common.resourceName')}`}
                          >
                            <Info className="h-3 w-3" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-64">
                          <Label className="mb-2 block text-xs">
                            {t('common.notes')}: {res.description}
                          </Label>
                          <Textarea
                            defaultValue={res.notes || ''}
                            onChange={(e) =>
                              handleResourceFieldChange(
                                res.id,
                                'notes',
                                e.target.value,
                              )
                            }
                            placeholder={t('common.notes')}
                            className="mt-2 min-h-[100px] text-sm"
                          />
                        </PopoverContent>
                      </Popover>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  {!hideNotes && (
                    <Popover>
                      <PopoverTrigger asChild>
                        <MicroButton
                          variant={res.notes ? 'secondary' : 'ghost'}
                          className="shrink-0"
                          aria-label={`${t('common.notesFor')} ${res.description || t('common.resourceName')}`}
                        >
                          <Info className="h-3 w-3" />
                        </MicroButton>
                      </PopoverTrigger>
                      <PopoverContent className="w-64">
                        <Label className="mb-2 block text-xs">
                          {t('common.notes')}: {res.description}
                        </Label>
                        <Textarea
                          defaultValue={res.notes || ''}
                          readOnly={readOnly}
                          onBlur={(e) =>
                            handleResourceNotes(res.id, e.target.value)
                          }
                          placeholder={t('common.notes')}
                          className="mt-2 min-h-[100px] text-sm"
                        />
                      </PopoverContent>
                    </Popover>
                  )}
                  <span className="flex-1 text-xs font-bold break-words">
                    {res.description}
                  </span>
                </div>
              )}
              <div className="flex items-center gap-2">
                {!readOnly && (
                  <Button
                    size="icon-xs-touch"
                    variant="outline"
                    aria-label={`${res.description || t('common.resourceName')}: ${t('common.decrease')}`}
                    onClick={() => handleResourceCurrentChange(res.id, -1)}
                    disabled={res.current <= 0}
                  >
                    <Minus className="h-3 w-3" />
                  </Button>
                )}
                <span className="w-12 text-center text-sm font-black">
                  {res.current} / {res.max}
                </span>
                {!readOnly && (
                  <Button
                    size="icon-xs-touch"
                    variant="outline"
                    aria-label={`${res.description || t('common.resourceName')}: ${t('common.increase')}`}
                    onClick={() => handleResourceCurrentChange(res.id, 1)}
                    disabled={res.current >= res.max}
                  >
                    <Plus className="h-3 w-3" />
                  </Button>
                )}
                {editMode && !readOnly && (
                  <Button
                    variant="ghost"
                    size="icon-xs-touch"
                    className="text-destructive-soft-foreground"
                    aria-label={`${t('common.delete')}: ${res.description || t('common.resourceName')}`}
                    onClick={() => removeResource(res.id)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                )}
              </div>
            </div>
          ))}
          {!readOnly && (
            <div className="flex items-center gap-2 border-t pt-2">
              {editMode && (
                <>
                  <Input
                    placeholder={t('common.resourceName')}
                    value={newResourceDesc}
                    onChange={(e) => setNewResourceDesc(e.target.value)}
                    className="h-8 flex-1 text-xs max-md:h-10"
                  />
                  <Input
                    type="number"
                    aria-label={t('common.resourceName')}
                    value={newResourceMax === 0 ? '' : newResourceMax}
                    onChange={(e) =>
                      setNewResourceMax(parseInt(e.target.value) || 1)
                    }
                    className="h-8 w-16 text-center text-xs max-md:h-10"
                    min={1}
                  />
                </>
              )}
              <Button
                size="icon-md"
                className="max-md:h-10 max-md:w-10"
                aria-label={t('common.add')}
                title={t('common.add')}
                onClick={addResource}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
