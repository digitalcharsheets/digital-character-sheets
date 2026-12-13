'use client';

import * as React from 'react';

import { Edit, Info, Minus, Plus, Save, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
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
import { useCharacterContext, useTranslation } from '@/games/plugin-host';
import { FIELD_LIMITS } from '@/games/shared/limits';
import type { CombatResource } from '@/games/shared/types';
import { cn } from '@/lib/utils';

import { DND_CLASS_NAMES, hitDieForClass } from '../classes';
import { abilityModifier, spellAttackBonus, spellSaveDc } from '../derive';
import { clampInt, formatSpeed } from '../form-values';
import {
  DAMAGE_TYPE_LABEL_KEYS,
  DND_DAMAGE_TYPES,
  type DnDAbility,
  type DnDAttack,
  type DnDDamageType,
  type SpellcastingEntry,
} from '../types';

const EditSaveButton = ({
  editing,
  onEdit,
  onSave,
}: {
  editing: boolean;
  onEdit: () => void;
  onSave: () => void;
}) => {
  const { t } = useTranslation();
  return editing ? (
    <Button
      data-testid="save-button"
      aria-label={t('common.save')}
      size="icon-sm"
      variant="ghost"
      onClick={onSave}
    >
      <Save className="h-4 w-4" />
    </Button>
  ) : (
    <Button
      data-testid="edit-button"
      aria-label={t('common.edit')}
      size="icon-sm"
      variant="outline"
      onClick={onEdit}
    >
      <Edit className="h-4 w-4" />
    </Button>
  );
};

interface CombatStats {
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

interface CombatSectionProps {
  /**
   * Префикс для `id` карточек: нужен, когда секция рендерится дважды
   * (лист компаньона), иначе на странице появляются дубли `id`.
   */
  idPrefix?: string;
  characterId: string;
  initialCombatStats: CombatStats;
  initialExhaustion: number;
  initialHitDiceUsed: Record<string, number>;
  initialAttacks: DnDAttack[];
  initialCombatResources: CombatResource[];
  initialSpellcastingEntries: SpellcastingEntry[];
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
  /** Долгий отдых: применяет эффекты PHB в родителе (лист или спутник). */
  onLongRest?: () => void;
  /** Скрыть карточку костей хитов: у спутника её включает showHitDice. */
  hideHitDice?: boolean;
  /** Скрыть карточку атак: у спутника её включает showAttacks. */
  hideAttacks?: boolean;
}

export const DndCombatSection = React.forwardRef<
  { saveAll: () => void },
  CombatSectionProps
>(
  (
    {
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
      hideHitDice,
      hideAttacks,
    },
    ref,
  ) => {
    const idp = idPrefix ? `${idPrefix}-` : '';
    const { updateCharacter, showEditButtons, hideNotes } =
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

    const [combatStats, setCombatStats] =
      React.useState<CombatStats>(initialCombatStats);
    const [isCombatStatsEditing, setIsCombatStatsEditing] =
      React.useState(false);
    const [isHpEditing, setIsHpEditing] = React.useState(false);
    const [hpDelta, setHpDelta] = React.useState<string>('');
    const [exhaustion, setExhaustion] = React.useState(initialExhaustion);
    const [hitDiceUsed, setHitDiceUsed] =
      React.useState<Record<string, number>>(initialHitDiceUsed);
    const [attacks, setAttacks] = React.useState<DnDAttack[]>(initialAttacks);
    const [isAttacksEditing, setIsAttacksEditing] = React.useState(false);
    /**
     * Черновики бонуса атаки: `<input type="number">` нельзя контролировать
     * числом, иначе «-» при вводе отрицательного значения сразу превращался
     * бы в 0 и минус было не напечатать.
     */
    const [attackBonusDrafts, setAttackBonusDrafts] = React.useState<
      Record<string, string>
    >({});
    const [combatResources, setCombatResources] = React.useState<
      CombatResource[]
    >(initialCombatResources);
    const [isResourcesEditing, setIsResourcesEditing] = React.useState(false);
    const [newResourceDesc, setNewResourceDesc] = React.useState('');
    const [newResourceMax, setNewResourceMax] = React.useState(1);

    const [spellcastingEntries, setSpellcastingEntries] = React.useState<
      SpellcastingEntry[]
    >(initialSpellcastingEntries);
    const [isSpellcastingEditing, setIsSpellcastingEditing] =
      React.useState(false);

    // Пока открыт хотя бы один редактор, локальный черновик нельзя
    // перетирать пропсами. Родитель передаёт `initialCombatStats` новым
    // объектом на каждый рендер, а автосохранение соседнего поля (например,
    // заметок HP) обновляет контекст — эффект ниже возвращал черновик к
    // сохранённым значениям прямо во время редактирования.
    const isAnyEditing =
      isCombatStatsEditing ||
      isHpEditing ||
      isAttacksEditing ||
      isResourcesEditing ||
      isSpellcastingEditing;

    React.useEffect(() => {
      if (isAnyEditing) return;
      setCombatStats(initialCombatStats);
      setExhaustion(initialExhaustion);
      setHitDiceUsed(initialHitDiceUsed);
      setCombatResources(initialCombatResources);
      setSpellcastingEntries(initialSpellcastingEntries);

      const migratedAttacks = initialAttacks.map((atk) => ({
        ...atk,
        ability: (atk as any).ability || 'strength',
        useProficiencyBonus:
          (atk as any).useProficiencyBonus !== undefined
            ? (atk as any).useProficiencyBonus
            : true,
        damageDice: (atk as any).damageDice || '1d6',
        damageModifier: (atk as any).damageModifier || '+0',
      }));
      setAttacks(migratedAttacks);
    }, [
      characterId,
      initialCombatStats,
      initialExhaustion,
      initialHitDiceUsed,
      initialAttacks,
      initialCombatResources,
      initialSpellcastingEntries,
      isAnyEditing,
    ]);

    React.useEffect(() => {
      if (!isSpellcastingEditing) {
        setSpellcastingEntries(initialSpellcastingEntries);
      }
    }, [initialSpellcastingEntries, isSpellcastingEditing]);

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
      setAttacks((prev) =>
        prev.map((atk) => {
          if (atk.id !== id) return atk;
          return { ...atk, [field]: value } as DnDAttack;
        }),
      );
    };

    const addAttack = () => {
      const newAttack: DnDAttack = {
        id: `atk-${Date.now()}`,
        name: t('dnd.newAttack'),
        ability: 'strength',
        useProficiencyBonus: true,
        damageDice: '1d6',
        damageModifier: '+0',
        notes: '',
      };
      const updated = [...attacks, newAttack];
      setAttacks(updated);
      updateCharacter(characterId, { attacks: updated });
    };

    const removeAttack = (id: string) => {
      const updated = attacks.filter((a) => a.id !== id);
      setAttacks(updated);
      updateCharacter(characterId, { attacks: updated });
    };

    const dexMod = abilityModifier(stats.dexterity || 10);
    const conMod = abilityModifier(stats.constitution || 10);
    const baseMaxHp = 8 + conMod;

    const activeMcLevelSum = progressionData.isMulticlass
      ? progressionData.multiclasses?.reduce(
          (sum, mc) => sum + (mc.isDisabled ? 0 : mc.level),
          0,
        ) || 0
      : 0;

    const primaryClassLevel = progressionData.isMulticlass
      ? Math.max(1, progressionData.level - activeMcLevelSum)
      : progressionData.level;

    let primaryDieSize = hitDieForClass(progressionData.characterClass);
    if (
      progressionData.characterClass.toLowerCase() === 'npc' &&
      manualHitDice
    ) {
      const match = manualHitDice.match(/1d(\d+)/i);
      if (match) {
        primaryDieSize = parseInt(match[1], 10);
      }
    }

    const hitDiceEntries = React.useMemo(() => {
      const entries: { className: string; level: number; dieSize: number }[] =
        [];
      entries.push({
        className: progressionData.characterClass,
        level: primaryClassLevel,
        dieSize: primaryDieSize,
      });
      if (progressionData.isMulticlass && progressionData.multiclasses) {
        for (const mc of progressionData.multiclasses) {
          if (!mc.isDisabled) {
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

    const handleSaveCombatStats = React.useCallback(() => {
      updateCharacter(characterId, {
        armorClass: combatStats.armorClass,
        speed: combatStats.speed,
        initiative: combatStats.initiative,
      });
      setIsCombatStatsEditing(false);
    }, [
      characterId,
      combatStats.armorClass,
      combatStats.speed,
      combatStats.initiative,
      updateCharacter,
    ]);
    const handleSaveHp = React.useCallback(() => {
      updateCharacter(characterId, {
        hitPoints: combatStats.hitPoints,
        temporaryHitPoints: combatStats.temporaryHitPoints,
      });
      setIsHpEditing(false);
    }, [
      characterId,
      combatStats.hitPoints,
      combatStats.temporaryHitPoints,
      updateCharacter,
    ]);
    const handleSaveAttacks = React.useCallback(() => {
      updateCharacter(characterId, { attacks });
      setIsAttacksEditing(false);
    }, [characterId, attacks, updateCharacter]);
    const handleSaveResources = React.useCallback(() => {
      updateCharacter(characterId, { combatResources });
      setIsResourcesEditing(false);
    }, [characterId, combatResources, updateCharacter]);
    const handleSaveSpellcasting = React.useCallback(() => {
      updateCharacter(characterId, { spellcastingEntries });
      setIsSpellcastingEditing(false);
    }, [characterId, spellcastingEntries, updateCharacter]);

    React.useImperativeHandle(
      ref,
      () => ({
        saveAll: () => {
          if (isCombatStatsEditing) handleSaveCombatStats();
          if (isHpEditing) handleSaveHp();
          if (isAttacksEditing) handleSaveAttacks();
          if (isResourcesEditing) handleSaveResources();
          if (isSpellcastingEditing) handleSaveSpellcasting();
        },
      }),
      [
        isCombatStatsEditing,
        isHpEditing,
        isAttacksEditing,
        isResourcesEditing,
        isSpellcastingEditing,
        handleSaveCombatStats,
        handleSaveHp,
        handleSaveAttacks,
        handleSaveResources,
        handleSaveSpellcasting,
      ],
    );

    const handleHpMath = (op: 'sub' | 'rec') => {
      const d = parseInt(hpDelta) || 0;
      if (d === 0) return;
      const n = {
        ...combatStats.hitPoints,
        current:
          op === 'sub'
            ? Math.max(0, combatStats.hitPoints.current - d)
            : Math.min(
                combatStats.hitPoints.max,
                combatStats.hitPoints.current + d,
              ),
      };
      setCombatStats({ ...combatStats, hitPoints: n });
      setHpDelta('');
      if (!isHpEditing) updateCharacter(characterId, { hitPoints: n });
    };

    const handleResourceCurrentChange = (id: string, delta: number) => {
      const next = combatResources.map((r) =>
        r.id === id
          ? { ...r, current: Math.max(0, Math.min(r.max, r.current + delta)) }
          : r,
      );
      setCombatResources(next);
      updateCharacter(characterId, { combatResources: next });
    };

    const handleResourceFieldChange = (
      id: string,
      field: keyof CombatResource,
      value: string | number,
    ) => {
      setCombatResources((prev) =>
        prev.map((r) => {
          if (r.id !== id) return r;
          if (field === 'max') {
            const newMax = clampInt(value, 0, FIELD_LIMITS.pool, 0);
            return { ...r, max: newMax, current: Math.min(r.current, newMax) };
          }
          return { ...r, [field]: value };
        }),
      );
    };

    const addResource = () => {
      if (newResourceDesc.trim()) {
        const next = [
          ...combatResources,
          {
            id: `res-${Date.now()}`,
            description: newResourceDesc.trim(),
            current: newResourceMax,
            max: newResourceMax,
            notes: '',
          },
        ];
        setCombatResources(next);
        setNewResourceDesc('');
        setNewResourceMax(1);
      }
    };

    const removeResource = (id: string) => {
      setCombatResources(combatResources.filter((r) => r.id !== id));
    };

    const handleDeathSaveChange = (
      type: 'successes' | 'failures',
      value: number,
    ) => {
      const clamped = Math.max(0, Math.min(3, value));
      const next = { ...combatStats.deathSaves, [type]: clamped };
      setCombatStats({ ...combatStats, deathSaves: next });
      updateCharacter(characterId, { deathSaves: next });
    };

    const resetDeathSaves = () => {
      const next = { successes: 0, failures: 0 };
      setCombatStats({ ...combatStats, deathSaves: next });
      updateCharacter(characterId, { deathSaves: next });
    };

    const handleExhaustionChange = (delta: number) => {
      const next = Math.max(0, Math.min(6, exhaustion + delta));
      setExhaustion(next);
      updateCharacter(characterId, { exhaustion: next });
    };

    const handleHitDiceUse = (className: string, delta: number) => {
      const entry = hitDiceEntries.find((e) => e.className === className);
      if (!entry) return;
      const currentUsed = hitDiceUsed[className] || 0;
      const nextUsed = Math.max(0, Math.min(entry.level, currentUsed + delta));
      const next = { ...hitDiceUsed, [className]: nextUsed };
      setHitDiceUsed(next);
      updateCharacter(characterId, { hitDiceUsed: next });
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

    // Auto-recalculate spellcasting when stats or proficiency bonus change
    React.useEffect(() => {
      if (isSpellcastingEditing) return;

      const updated = spellcastingEntries.map((entry) => {
        if (entry.ability === 'none' || !entry.ability) return entry;

        const newAttackBonus = calculateSpellAttack(entry.ability);
        const newSaveDC = calculateSpellSaveDC(entry.ability);

        if (
          entry.attackBonus !== newAttackBonus ||
          entry.saveDC !== newSaveDC
        ) {
          return { ...entry, attackBonus: newAttackBonus, saveDC: newSaveDC };
        }
        return entry;
      });

      const hasChanges = updated.some(
        (entry, i) =>
          entry.attackBonus !== spellcastingEntries[i].attackBonus ||
          entry.saveDC !== spellcastingEntries[i].saveDC,
      );

      if (hasChanges) {
        setSpellcastingEntries(updated);
        updateCharacter(characterId, { spellcastingEntries: updated });
      }
      // `spellcastingEntries` в зависимостях дал бы цикл: эффект сам пишет
      // новый массив, и он же снова его запускал. Пересчёт нужен только при
      // смене характеристик/бонуса мастерства.
    }, [stats, proficiencyBonus]); // eslint-disable-line react-hooks/exhaustive-deps

    const handleSpellcastingFieldChange = (
      id: string,
      field: keyof SpellcastingEntry,
      value: string | number,
    ) => {
      setSpellcastingEntries((prev) =>
        prev.map((entry) => {
          if (entry.id !== id) return entry;
          const updated = { ...entry, [field]: value };
          if (field === 'ability' && typeof value === 'string') {
            const ability = value as DnDAbility | 'none';
            updated.attackBonus = calculateSpellAttack(ability);
            updated.saveDC = calculateSpellSaveDC(ability);
          }
          return updated;
        }),
      );
    };

    const addSpellcastingEntry = () => {
      const newEntry: SpellcastingEntry = {
        id: `spellcast-${Date.now()}`,
        ability: 'none',
        attackBonus: '+0',
        saveDC: 10,
      };
      setSpellcastingEntries([...spellcastingEntries, newEntry]);
    };

    const removeSpellcastingEntry = (id: string) => {
      setSpellcastingEntries(spellcastingEntries.filter((e) => e.id !== id));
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
            <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
              {t('dnd.combatStats')}
            </CardTitle>
            {(showEditButtons || isCombatStatsEditing) && (
              <EditSaveButton
                editing={isCombatStatsEditing}
                onEdit={() => setIsCombatStatsEditing(true)}
                onSave={handleSaveCombatStats}
              />
            )}
          </CardHeader>
          <CardContent className="grid grid-cols-3 gap-4 p-4 pt-0 text-center">
            <div className="bg-background rounded-lg border p-2">
              <Label className="text-muted-foreground text-10px font-bold uppercase">
                {t('dnd.armorClass')}
              </Label>
              {isCombatStatsEditing ? (
                <Input
                  type="number"
                  aria-label={t('dnd.armorClass')}
                  value={
                    combatStats.armorClass === 0 ? '' : combatStats.armorClass
                  }
                  onChange={(e) =>
                    setCombatStats({
                      ...combatStats,
                      armorClass: clampInt(e.target.value, 0, 100, 0),
                    })
                  }
                  className="h-9 w-full text-center"
                />
              ) : (
                <div className="text-sm font-bold">
                  {combatStats.armorClass}
                </div>
              )}
              <div className="text-muted-foreground text-9px mt-1 font-medium">
                {t('dnd.baseUnarmoredAC')} {10 + dexMod}
              </div>
            </div>
            <div className="bg-background rounded-lg border p-2">
              <Label className="text-muted-foreground text-10px font-bold uppercase">
                {t('dnd.initiative')}
              </Label>
              {isCombatStatsEditing ? (
                <Input
                  type="number"
                  aria-label={t('dnd.initiative')}
                  value={
                    combatStats.initiative === 0 ? '' : combatStats.initiative
                  }
                  onChange={(e) =>
                    setCombatStats({
                      ...combatStats,
                      initiative: clampInt(e.target.value, -100, 100, 0),
                    })
                  }
                  className="h-9 w-full text-center"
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
              <Label className="text-muted-foreground text-10px font-bold uppercase">
                {t('dnd.speed')}
              </Label>
              {isCombatStatsEditing ? (
                typeof combatStats.speed === 'string' ? (
                  <Input
                    type="text"
                    aria-label={t('dnd.speed')}
                    value={combatStats.speed}
                    onChange={(e) =>
                      setCombatStats({ ...combatStats, speed: e.target.value })
                    }
                    className="h-9 w-full text-center"
                  />
                ) : (
                  <Input
                    type="number"
                    aria-label={t('dnd.speed')}
                    value={combatStats.speed === 0 ? '' : combatStats.speed}
                    onChange={(e) =>
                      setCombatStats({
                        ...combatStats,
                        speed: clampInt(e.target.value, 0, 1000, 0),
                      })
                    }
                    className="h-9 w-full text-center"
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
              <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
                {t('dnd.hitPoints')}
              </CardTitle>
              {!hideNotes && (
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant={
                        combatStats.hitPointsNotes ? 'secondary' : 'ghost'
                      }
                      size="icon"
                      className="h-5 w-5 shrink-0"
                      title={t('dnd.healthNotes')}
                    >
                      <Info className="h-3 w-3" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-64">
                    <Label className="mb-2 block text-xs">
                      {t('dnd.healthNotes')}
                    </Label>
                    <Textarea
                      defaultValue={combatStats.hitPointsNotes || ''}
                      onBlur={(e) => {
                        const next = {
                          ...combatStats,
                          hitPointsNotes: e.target.value,
                        };
                        setCombatStats(next);
                        updateCharacter(characterId, {
                          hitPointsNotes: e.target.value,
                        });
                      }}
                      placeholder={t('common.notes')}
                      className="mt-2 min-h-[100px] text-sm"
                    />
                  </PopoverContent>
                </Popover>
              )}
            </div>
            {(showEditButtons || isHpEditing) && (
              <EditSaveButton
                editing={isHpEditing}
                onEdit={() => setIsHpEditing(true)}
                onSave={handleSaveHp}
              />
            )}
          </CardHeader>
          <CardContent className="space-y-4 p-4 pt-0">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-4">
                <div className="rounded border p-2 text-center">
                  <div className="text-muted-foreground text-9px mb-1 italic">
                    {t('dnd.baseValue')}: {baseMaxHp}
                  </div>
                  <Label className="text-10px font-bold uppercase">
                    {t('dnd.maximum')}
                  </Label>
                  {isHpEditing ? (
                    <Input
                      type="number"
                      aria-label={t('dnd.maximum')}
                      value={
                        combatStats.hitPoints.max === 0
                          ? ''
                          : combatStats.hitPoints.max
                      }
                      onChange={(e) =>
                        setCombatStats({
                          ...combatStats,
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
                      className="h-8 text-center"
                    />
                  ) : (
                    <div className="text-base font-bold">
                      {combatStats.hitPoints.max}
                    </div>
                  )}
                </div>
                <div className="rounded border p-2 text-center">
                  <Label className="text-10px font-bold uppercase">
                    {t('common.current')}
                  </Label>
                  {isHpEditing ? (
                    <Input
                      type="number"
                      aria-label={t('common.current')}
                      value={
                        combatStats.hitPoints.current === 0
                          ? ''
                          : combatStats.hitPoints.current
                      }
                      onChange={(e) =>
                        setCombatStats({
                          ...combatStats,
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
                      className="h-8 text-center"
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
                  <Label className="text-10px font-bold uppercase">
                    {t('dnd.temp')}
                  </Label>
                  {isHpEditing ? (
                    <Input
                      type="number"
                      aria-label={t('dnd.temp')}
                      value={
                        combatStats.temporaryHitPoints === 0
                          ? ''
                          : combatStats.temporaryHitPoints
                      }
                      onChange={(e) =>
                        setCombatStats({
                          ...combatStats,
                          temporaryHitPoints: clampInt(
                            e.target.value,
                            0,
                            FIELD_LIMITS.pool,
                            0,
                          ),
                        })
                      }
                      className="h-8 text-center"
                    />
                  ) : (
                    <div className="text-base font-bold">
                      {combatStats.temporaryHitPoints || 0}
                    </div>
                  )}
                </div>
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
                    className="h-8 text-center"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleHpMath('sub')}
                    >
                      {t('common.damage')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleHpMath('rec')}
                    >
                      {t('dnd.heal')}
                    </Button>
                  </div>
                </div>
              </div>
            </div>

            <div className="border-t pt-4">
              <Label className="text-10px mb-2 block font-bold uppercase">
                {t('dnd.hpTracking')}
              </Label>
              <Textarea
                value={combatStats.hpTracking || ''}
                onChange={(e) => {
                  const next = { ...combatStats, hpTracking: e.target.value };
                  setCombatStats(next);
                  updateCharacter(characterId, { hpTracking: e.target.value });
                }}
                placeholder={t('dnd.trackConditions')}
                className="min-h-[80px] resize-none text-xs"
              />
            </div>
          </CardContent>
        </Card>

        <Card id={`${idp}death-saves-exhaustion-card`}>
          <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
            <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
              {t('dnd.deathSavesAndExhaustion')}
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="text-10px h-6"
              onClick={resetDeathSaves}
            >
              {t('dnd.reset')}
            </Button>
          </CardHeader>
          <CardContent className="space-y-4 p-4 pt-0">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-10px text-success font-bold uppercase">
                  {t('dnd.successes')}
                </Label>
                <div className="flex items-center gap-2">
                  <Button
                    size="icon-xs"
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
                  <Button
                    size="icon-xs"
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
                </div>
              </div>
              <div className="space-y-2">
                <Label className="text-10px text-destructive-soft-foreground font-bold uppercase">
                  {t('dnd.failures')}
                </Label>
                <div className="flex items-center gap-2">
                  <Button
                    size="icon-xs"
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
                  <Button
                    size="icon-xs"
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
                </div>
              </div>
            </div>
            <div className="border-t pt-3">
              <div className="mb-2 flex items-center justify-between">
                <Label className="text-10px font-bold uppercase">
                  {t('dnd.exhaustion')}
                </Label>
                <div className="flex items-center gap-2">
                  <Button
                    size="icon-xs"
                    variant="outline"
                    aria-label={`${t('dnd.exhaustion')}: ${t('common.decrease')}`}
                    onClick={() => handleExhaustionChange(-1)}
                    disabled={exhaustion <= 0}
                  >
                    <Minus className="h-3 w-3" />
                  </Button>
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
                  <Button
                    size="icon-xs"
                    variant="outline"
                    aria-label={`${t('dnd.exhaustion')}: ${t('common.increase')}`}
                    onClick={() => handleExhaustionChange(1)}
                    disabled={exhaustion >= 6}
                  >
                    <Plus className="h-3 w-3" />
                  </Button>
                </div>
              </div>

              {exhaustion === 0 ? (
                <p className="text-10px dnd-severity-ok text-center font-medium">
                  {t('dnd.noExhaustionEffects')}
                </p>
              ) : (
                <ul className="space-y-1">
                  {exhaustionEffects
                    .slice(0, exhaustion)
                    .map((effect, index) => (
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
                        <span className="min-w-[12px] font-bold">
                          {index + 1}.
                        </span>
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
            <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
              {t('dnd.hitDice')}
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="text-10px h-6"
              onClick={onLongRest}
              disabled={!onLongRest || combatStats.hitPoints.current < 1}
              title={
                combatStats.hitPoints.current < 1
                  ? t('dnd.longRestNeedsHp')
                  : undefined
              }
            >
              {t('dnd.longRest')}
            </Button>
          </CardHeader>
          <CardContent className="space-y-3 p-4 pt-0">
            {hitDiceEntries.map((entry) => {
              const used = hitDiceUsed[entry.className] || 0;
              const remaining = entry.level - used;
              const isNpc = entry.className.toLowerCase() === 'npc';

              return (
                <div
                  key={entry.className}
                  className="bg-muted/10 flex items-center justify-between rounded border p-2"
                >
                  <div className="flex flex-col">
                    <span className="text-xs font-bold">{entry.className}</span>
                    <span className="text-muted-foreground text-9px uppercase">
                      {entry.level}d{entry.dieSize}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {isNpc &&
                      manualHitDice !== undefined &&
                      onManualHitDiceChange && (
                        <Select
                          value={`1d${entry.dieSize}`}
                          onValueChange={(v) => onManualHitDiceChange(v)}
                        >
                          <SelectTrigger className="h-8 w-20 text-xs font-bold">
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

                    <Button
                      size="icon-xs"
                      variant="outline"
                      onClick={() => handleHitDiceUse(entry.className, 1)}
                      disabled={remaining <= 0}
                    >
                      <Minus className="h-3 w-3" />
                    </Button>
                    <span className="w-12 text-center text-sm font-black">
                      {remaining} / {entry.level}
                    </span>
                    <Button
                      size="icon-xs"
                      variant="outline"
                      onClick={() => handleHitDiceUse(entry.className, -1)}
                      disabled={used <= 0}
                    >
                      <Plus className="h-3 w-3" />
                    </Button>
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
            <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
              {t('dnd.attacksAndSpellcasting')}
            </CardTitle>
            {(showEditButtons || isAttacksEditing || isSpellcastingEditing) && (
              <EditSaveButton
                editing={isAttacksEditing || isSpellcastingEditing}
                onEdit={() => {
                  setIsAttacksEditing(true);
                  setIsSpellcastingEditing(true);
                }}
                onSave={() => {
                  handleSaveAttacks();
                  handleSaveSpellcasting();
                }}
              />
            )}
          </CardHeader>
          <CardContent className="space-y-4 p-4 pt-0">
            {spellcastingEntries.map((entry) => (
              <div
                key={entry.id}
                className="border-muted/20 bg-muted/10 grid grid-cols-12 items-center gap-2 rounded border p-2"
              >
                <div className="col-span-4 w-full">
                  <div className="mb-1 flex items-center gap-1">
                    {!hideNotes && (
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button
                            variant={entry.notes ? 'secondary' : 'ghost'}
                            size="icon"
                            className="h-5 w-5 shrink-0"
                            title={t('common.notes')}
                          >
                            <Info className="h-3 w-3" />
                          </Button>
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
                            onBlur={(e) => {
                              const updated = spellcastingEntries.map((en) =>
                                en.id === entry.id
                                  ? { ...en, notes: e.target.value }
                                  : en,
                              );
                              setSpellcastingEntries(updated);
                              updateCharacter(characterId, {
                                spellcastingEntries: updated,
                              });
                            }}
                            placeholder={t('common.notes')}
                            className="mt-2 min-h-[100px] text-sm"
                          />
                        </PopoverContent>
                      </Popover>
                    )}
                    <Label className="text-muted-foreground text-9px uppercase">
                      {t('dnd.ability')}
                    </Label>
                  </div>
                  {isSpellcastingEditing ? (
                    <Select
                      value={entry.ability}
                      onValueChange={(v) =>
                        handleSpellcastingFieldChange(entry.id, 'ability', v)
                      }
                    >
                      <SelectTrigger className="h-8 text-xs">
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
                <div className="col-span-2 w-full">
                  <Label className="text-muted-foreground text-9px mb-1 block uppercase">
                    {t('dnd.spellcastingClass')}
                  </Label>
                  {isSpellcastingEditing ? (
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
                      <SelectTrigger className="h-8 text-xs">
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
                <div className="col-span-3 w-full">
                  <Label className="text-muted-foreground text-9px mb-1 block uppercase">
                    {t('dnd.atkBonus')}
                  </Label>
                  {isSpellcastingEditing ? (
                    <Input
                      value={entry.attackBonus}
                      onChange={(e) =>
                        handleSpellcastingFieldChange(
                          entry.id,
                          'attackBonus',
                          e.target.value,
                        )
                      }
                      className="h-8 text-center text-xs"
                    />
                  ) : (
                    <span className="text-xs font-bold">
                      {entry.attackBonus || '-'}
                    </span>
                  )}
                </div>
                <div className="col-span-2 w-full">
                  <Label className="text-muted-foreground text-9px mb-1 block uppercase">
                    {t('dnd.spellSaveDC')}
                  </Label>
                  {isSpellcastingEditing ? (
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
                      className="h-8 text-center text-xs"
                    />
                  ) : (
                    <span className="text-xs font-bold">
                      {entry.saveDC || '-'}
                    </span>
                  )}
                </div>
                <div className="col-span-1 flex justify-end">
                  {isSpellcastingEditing && (
                    <Button
                      variant="ghost"
                      size="icon-md"
                      className="text-destructive-soft-foreground shrink-0 max-md:h-10 max-md:w-10"
                      onClick={() => removeSpellcastingEntry(entry.id)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {isSpellcastingEditing && (
              <Button
                variant="outline"
                size="sm"
                className="text-10px mt-2 h-8 w-full"
                onClick={addSpellcastingEntry}
                disabled={usedAbilities.size >= 6}
              >
                <Plus className="mr-1 h-3 w-3" />{' '}
                {t('dnd.addSpellcastingEntry')}
              </Button>
            )}

            <div className="border-t pt-4">
              <Label className="text-muted-foreground text-10px mb-2 block font-bold uppercase">
                {t('dnd.attacksAndSpellcasting')}
              </Label>
              {attacks.map((atk) => (
                <div
                  key={atk.id}
                  className="border-muted/20 bg-muted/10 mb-2 grid grid-cols-12 items-center gap-2 rounded border p-2"
                >
                  <div className="col-span-2 w-full">
                    <Label className="text-muted-foreground text-9px mb-1 block uppercase">
                      {t('common.name')}
                    </Label>
                    {isAttacksEditing ? (
                      <Input
                        value={atk.name}
                        onChange={(e) =>
                          handleAttackFieldChange(
                            atk.id,
                            'name',
                            e.target.value,
                          )
                        }
                        className="h-8 text-xs"
                      />
                    ) : (
                      <span className="text-xs font-bold">{atk.name}</span>
                    )}
                  </div>
                  <div className="col-span-2 w-full">
                    <Label className="text-muted-foreground text-9px mb-1 block uppercase">
                      {t('dnd.ability')}
                    </Label>
                    {isAttacksEditing ? (
                      <Select
                        value={atk.ability || 'strength'}
                        onValueChange={(v) =>
                          handleAttackFieldChange(atk.id, 'ability', v)
                        }
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">
                            {t('common.none')}
                          </SelectItem>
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
                        {!atk.ability || atk.ability === 'none'
                          ? t('common.none')
                          : t(`common.${atk.ability}`)}
                      </span>
                    )}
                  </div>
                  <div className="col-span-1 w-full">
                    <Label className="text-muted-foreground text-9px mb-1 block uppercase">
                      {t('dnd.proficiency')}
                    </Label>
                    <div className="flex justify-center">
                      {isAttacksEditing ? (
                        <Checkbox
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
                  <div className="col-span-2 w-full">
                    <Label className="text-muted-foreground text-9px mb-1 block uppercase">
                      {t('dnd.atkBonus')}
                    </Label>
                    {isAttacksEditing ? (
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
                        className="h-8 text-center text-xs"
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
                  <div className="col-span-2 w-full">
                    <Label className="text-muted-foreground text-9px mb-1 block uppercase">
                      {t('dnd.dice')}
                    </Label>
                    {isAttacksEditing ? (
                      <Select
                        value={atk.damageDice}
                        onValueChange={(v) =>
                          handleAttackFieldChange(atk.id, 'damageDice', v)
                        }
                      >
                        <SelectTrigger className="h-8 text-xs">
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
                      <span className="text-xs font-bold">
                        {atk.damageDice}
                      </span>
                    )}
                  </div>
                  <div className="col-span-2 w-full">
                    <Label className="text-muted-foreground text-9px mb-1 block uppercase">
                      {t('dnd.modifier')}
                    </Label>
                    {isAttacksEditing ? (
                      <Input
                        value={atk.damageModifier}
                        onChange={(e) =>
                          handleAttackFieldChange(
                            atk.id,
                            'damageModifier',
                            e.target.value,
                          )
                        }
                        className="h-8 text-center text-xs"
                        placeholder="+0"
                      />
                    ) : (
                      <span className="text-xs font-bold">
                        {atk.damageModifier || '+0'}
                      </span>
                    )}
                  </div>
                  <div className="col-span-1 flex justify-end">
                    {isAttacksEditing && (
                      <Button
                        variant="ghost"
                        size="icon-md"
                        className="text-destructive-soft-foreground shrink-0 max-md:h-10 max-md:w-10"
                        onClick={() => removeAttack(atk.id)}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                  <div className="col-span-12 grid grid-cols-12 items-center gap-2 border-t pt-2">
                    <div className="col-span-4 w-full">
                      <Label className="text-muted-foreground text-9px mb-1 block uppercase">
                        {t('dnd.damageType')}
                      </Label>
                      {isAttacksEditing ? (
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
                          <SelectTrigger className="h-8 text-xs">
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
              {isAttacksEditing && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-10px mt-2 h-8 w-full"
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
            <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
              {t('dnd.combatResources')}
            </CardTitle>
            {(showEditButtons || isResourcesEditing) && (
              <EditSaveButton
                editing={isResourcesEditing}
                onEdit={() => setIsResourcesEditing(true)}
                onSave={handleSaveResources}
              />
            )}
          </CardHeader>
          <CardContent className="space-y-2 p-4 pt-0">
            {combatResources.length === 0 && !isResourcesEditing && (
              <p className="text-muted-foreground rounded-lg border border-dashed py-2 text-center text-xs italic">
                {t('dnd.noResources')}
              </p>
            )}
            {combatResources.map((res) => (
              <div
                key={res.id}
                className="border-muted/20 bg-muted/10 flex items-center justify-between rounded border p-2"
              >
                {isResourcesEditing ? (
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
                      className="h-7 text-xs"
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
                          handleResourceFieldChange(
                            res.id,
                            'max',
                            e.target.value,
                          )
                        }
                        className="text-10px h-7 w-16 text-center"
                        min={0}
                      />
                      {!hideNotes && (
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              variant={res.notes ? 'secondary' : 'ghost'}
                              size="icon-xs"
                              className="shrink-0"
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
                          <Button
                            variant={res.notes ? 'secondary' : 'ghost'}
                            size="icon"
                            className="h-5 w-5 shrink-0"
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
                            onBlur={(e) => {
                              const next = combatResources.map((r) =>
                                r.id === res.id
                                  ? { ...r, notes: e.target.value }
                                  : r,
                              );
                              setCombatResources(next);
                              updateCharacter(characterId, {
                                combatResources: next,
                              });
                            }}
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
                  <Button
                    size="icon-xs"
                    variant="outline"
                    onClick={() => handleResourceCurrentChange(res.id, -1)}
                    disabled={res.current <= 0}
                  >
                    <Minus className="h-3 w-3" />
                  </Button>
                  <span className="w-12 text-center text-sm font-black">
                    {res.current} / {res.max}
                  </span>
                  <Button
                    size="icon-xs"
                    variant="outline"
                    onClick={() => handleResourceCurrentChange(res.id, 1)}
                    disabled={res.current >= res.max}
                  >
                    <Plus className="h-3 w-3" />
                  </Button>
                  {isResourcesEditing && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="text-destructive-soft-foreground max-md:h-10 max-md:w-10"
                      onClick={() => removeResource(res.id)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {isResourcesEditing && (
              <div className="flex items-center gap-2 border-t pt-2">
                <Input
                  placeholder={t('common.resourceName')}
                  value={newResourceDesc}
                  onChange={(e) => setNewResourceDesc(e.target.value)}
                  className="h-8 flex-1 text-xs"
                />
                <Input
                  type="number"
                  aria-label={t('common.resourceName')}
                  value={newResourceMax === 0 ? '' : newResourceMax}
                  onChange={(e) =>
                    setNewResourceMax(parseInt(e.target.value) || 1)
                  }
                  className="h-8 w-16 text-center text-xs"
                  min={1}
                />
                <Button size="sm" className="h-8" onClick={addResource}>
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    );
  },
);

DndCombatSection.displayName = 'DndCombatSection';
