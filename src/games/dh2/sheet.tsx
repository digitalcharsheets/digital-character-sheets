'use client';

import * as React from 'react';

import {
  ChevronLeft,
  ChevronRight,
  Info,
  Minus,
  Plus,
  Trash2,
} from 'lucide-react';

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
import { Textarea } from '@/components/ui/textarea';
import { useCharacterContext, useTranslation } from '@/games/plugin-host';
import {
  finishCreationReview,
  isCreationReview,
} from '@/games/shared/creation-review';
import { clampResourcePoints, clampWoundPoints } from '@/games/shared/points';
import { cn } from '@/lib/utils';

import { getDarkHeresyCapabilities } from './capabilities';
import { CreationReviewBanner } from './creation-review-banner';
import { statBonus, upgradeBonus } from './dh-stats';
import { isFieldFilled } from './field-policy';
import { formatMovementValue, movementFromCharacter } from './movement';
import { ArmorDisplay } from './sections/armor-display';
import { CharacteristicsSection } from './sections/characteristics-section';
import { EditSaveButton, MetricBox } from './sections/dh-ui-helpers';
import { EquipmentInventorySection } from './sections/equipment-inventory-section';
import {
  InfoSection,
  ProgressionSection,
} from './sections/info-progression-section';
import { SkillsTalentsSection } from './sections/skills-talents-section';
import styles from './sheet.module.css';
import { EMPTY_STAT_UPGRADE, pickAllowedStats, statRecord } from './stats';
import type {
  DH2Character as Character,
  DarkHeresyStatUpgrade,
  DH2Character,
} from './types';

/** Шаг «−/+» для Безумия и Порчи: значение меняется сразу, ниже нуля не уходит. */
const PointsStepper = ({
  value,
  onChange,
  decreaseLabel,
  increaseLabel,
  testId,
  size,
}: {
  value: number;
  onChange: (delta: number) => void;
  decreaseLabel: string;
  increaseLabel: string;
  testId: string;
  size: 'sm' | 'lg';
}) => {
  const buttonClass = size === 'sm' ? 'h-5 w-5' : 'h-6 w-6';
  const iconClass = size === 'sm' ? 'h-3 w-3' : 'h-4 w-4';
  const valueClass =
    size === 'sm'
      ? 'min-w-[1.2rem] text-center text-sm font-bold'
      : 'text-primary min-w-[1.5rem] text-center text-2xl font-bold';
  return (
    <div className="flex items-center justify-center gap-1">
      <Button
        type="button"
        size="icon"
        variant="outline"
        className={buttonClass}
        onClick={() => onChange(-1)}
        disabled={value <= 0}
        aria-label={decreaseLabel}
        data-testid={`${testId}-decrease`}
      >
        <Minus className={iconClass} />
      </Button>
      <span className={valueClass}>{value}</span>
      <Button
        type="button"
        size="icon"
        variant="outline"
        className={buttonClass}
        onClick={() => onChange(1)}
        aria-label={increaseLabel}
        data-testid={`${testId}-increase`}
      >
        <Plus className={iconClass} />
      </Button>
    </div>
  );
};

type PointKey = 'wounds' | 'fatePoints' | 'fatigue' | 'insanity' | 'corruption';

const POINT_KEYS: readonly PointKey[] = [
  'wounds',
  'fatePoints',
  'fatigue',
  'insanity',
  'corruption',
];

const EMPTY_POINT_EDITING: Record<PointKey, boolean> = {
  wounds: false,
  fatePoints: false,
  fatigue: false,
  insanity: false,
  corruption: false,
};

export const Dh2Sheet = React.forwardRef<
  any,
  {
    character: DH2Character;
    isCompactView: boolean;
    isPhoneView: boolean;
    activeCompactSection: string;
  }
>(({ character, isCompactView, isPhoneView, activeCompactSection }, ref) => {
  const {
    updateCharacter,
    setHasUnsavedChanges,
    hideNotes,
    showEditButtons,
    isTabletScreen,
  } = useCharacterContext();
  const { t } = useTranslation();
  const capabilities = getDarkHeresyCapabilities(character);
  // LANDMARK: CREATION REVIEW STATE
  // Импортированный лист открывается с открытыми замками до фиксации.
  // Отметка живёт в sessionStorage вкладки и привязана к id: лист может
  // остаться смонтированным при переходе между персонажами. Стартуем с
  // false, а реальное значение читаем в эффекте: иначе сервер и клиент
  // отрисовали бы баннер по-разному (отметка есть только в браузере).
  const [creationReview, setCreationReview] = React.useState(false);
  React.useEffect(() => {
    setCreationReview(isCreationReview(character.id));
  }, [character.id]);
  // Обязательные поля для фиксации: мир, бэкграунд и роль.
  const missingCreationFields = creationReview
    ? [
        !isFieldFilled(character.homeWorld) ? t('dh2.homeWorld') : null,
        !isFieldFilled(character.background) ? t('dh2.background') : null,
        !isFieldFilled(character.role) ? t('dh2.role') : null,
      ].filter((label): label is string => label !== null)
    : [];
  const handleCreationReviewConfirm = () => {
    finishCreationReview(character.id);
    setCreationReview(false);
  };
  const [editingPoints, setEditingPoints] =
    React.useState<Record<PointKey, boolean>>(EMPTY_POINT_EDITING);
  const [isSkillsPanelCollapsed, setIsSkillsPanelCollapsed] =
    React.useState(false);
  const [isEquipmentPanelCollapsed, setIsEquipmentPanelCollapsed] =
    React.useState(false);
  const [isCharacteristicsEditing, setIsCharacteristicsEditing] =
    React.useState(false);
  // ─── LANDMARK: EDITION-AGNOSTIC STAT VIEW ───
  // Обе редакции используют один словарь (девять + influence); при
  // сохранении ключи, которых нет в редакции, отфильтровываются.
  const [editableStats, setEditableStats] = React.useState(() =>
    statRecord<number>(character, 'stats', 0),
  );
  const [editableStatUpgrades, setEditableStatUpgrades] = React.useState(() =>
    statRecord(character, 'statUpgrades', EMPTY_STAT_UPGRADE),
  );

  React.useEffect(() => {
    setEditableStats(statRecord<number>(character, 'stats', 0));
    setEditableStatUpgrades(
      statRecord(character, 'statUpgrades', EMPTY_STAT_UPGRADE),
    );
  }, [character]);

  const handleSaveCharacteristics = React.useCallback(() => {
    updateCharacter(character.id, {
      stats: pickAllowedStats(editableStats, capabilities.influence),
      statUpgrades: pickAllowedStats(
        editableStatUpgrades,
        capabilities.influence,
      ),
    } as Partial<Character>);
    setIsCharacteristicsEditing(false);
  }, [
    character.id,
    editableStats,
    editableStatUpgrades,
    updateCharacter,
    capabilities.influence,
  ]);

  const characteristicsRef = React.useRef<{ saveAll: () => void }>(null);
  const skillsTalentsRef = React.useRef<{ saveAll: () => void }>(null);
  const equipmentInventoryRef = React.useRef<{ saveAll: () => void }>(null);
  const [sectionEditing, setSectionEditing] = React.useState<
    Record<string, boolean>
  >({});
  const reportSectionEditing = React.useCallback(
    (key: string, val: boolean) => {
      setSectionEditing((prev) =>
        prev[key] === val ? prev : { ...prev, [key]: val },
      );
    },
    [],
  );

  const getPointsObject = (p: any) => {
    if (typeof p === 'object' && p !== null && 'max' in p && 'current' in p)
      return { current: p.current, max: p.max, notes: p.notes || '' };
    return { current: 0, max: 0, notes: '' };
  };
  const getSimplePointsObject = (p: any) => {
    if (typeof p === 'object' && p !== null && 'total' in p)
      return { total: p.total, notes: p.notes || '' };
    return { total: 0, notes: '' };
  };

  const [editablePoints, setEditablePoints] = React.useState({
    wounds: getPointsObject(character.wounds),
    fatePoints: getPointsObject(character.fatePoints),
  });

  React.useEffect(() => {
    setEditablePoints({
      wounds: getPointsObject(character.wounds),
      fatePoints: getPointsObject(character.fatePoints),
    });
  }, [character.wounds, character.fatePoints]);

  const [editableFatigue, setEditableFatigue] = React.useState(
    Math.max(0, Number(character.fatigue2nd?.current) || 0),
  );
  const [editableSimplePoints, setEditableSimplePoints] = React.useState({
    insanity: getSimplePointsObject(character.insanityPoints).total,
    corruption: getSimplePointsObject(character.corruptionPoints).total,
  });

  const isAnyPointsEditing = Object.values(editingPoints).some(Boolean);
  const isAnyEditing =
    isAnyPointsEditing || Object.values(sectionEditing).some(Boolean);
  React.useEffect(() => {
    setHasUnsavedChanges(isAnyEditing);
  }, [isAnyEditing, setHasUnsavedChanges]);

  const openPointEditing = (key: PointKey) => {
    // Черновик берём из листа в момент открытия правки, а не эффектом:
    // иначе сохранение заметки сбрасывало бы недописанное значение.
    if (key === 'fatigue') {
      setEditableFatigue(
        Math.max(0, Number(character.fatigue2nd?.current) || 0),
      );
    }
    if (key === 'insanity' || key === 'corruption') {
      const field = key === 'insanity' ? 'insanityPoints' : 'corruptionPoints';
      setEditableSimplePoints((prev) => ({
        ...prev,
        [key]: getSimplePointsObject(character[field]).total,
      }));
    }
    setEditingPoints((prev) => ({ ...prev, [key]: true }));
  };
  const closePointEditing = (key: PointKey) => {
    setEditingPoints((prev) => ({ ...prev, [key]: false }));
  };

  /** Патч одного блока: общий билдер держит сохранение одного и всех вместе. */
  const pointPatch = (key: PointKey): Partial<DH2Character> => {
    if (key === 'wounds') {
      return {
        wounds: {
          ...editablePoints.wounds,
          current: clampWoundPoints(
            editablePoints.wounds.current,
            editablePoints.wounds.max,
          ),
        },
      };
    }
    if (key === 'fatePoints') {
      return {
        fatePoints: {
          ...editablePoints.fatePoints,
          current: clampResourcePoints(
            editablePoints.fatePoints.current,
            editablePoints.fatePoints.max,
          ),
        },
      };
    }
    if (key === 'fatigue') {
      return {
        fatigue2nd: {
          ...(character.fatigue2nd || {}),
          current: Math.max(0, editableFatigue),
        },
      };
    }
    const field = key === 'insanity' ? 'insanityPoints' : 'corruptionPoints';
    const current = getSimplePointsObject(character[field]);
    const total = Math.min(100, Math.max(0, editableSimplePoints[key]));
    return { [field]: { ...current, total } } as Partial<DH2Character>;
  };

  const savePoint = (key: PointKey) => {
    updateCharacter(character.id, pointPatch(key));
    closePointEditing(key);
  };

  const saveAllPoints = () => {
    const patch: Partial<DH2Character> = {};
    for (const key of POINT_KEYS) {
      if (editingPoints[key]) Object.assign(patch, pointPatch(key));
    }
    if (Object.keys(patch).length > 0) updateCharacter(character.id, patch);
    setEditingPoints(EMPTY_POINT_EDITING);
  };

  /** Безумие и Порча меняются сразу на 1, не ниже нуля. */
  const changeSimplePoints = (
    field: 'insanityPoints' | 'corruptionPoints',
    delta: number,
  ) => {
    const current = getSimplePointsObject(character[field]);
    const next = Math.max(0, current.total + delta);
    if (next === current.total) return;
    updateCharacter(character.id, {
      [field]: { ...current, total: next },
    });
  };

  /** Влияние не покупают за опыт: шаг меняет базовое значение сразу. */
  const changeInfluence = (delta: number) => {
    if (isCharacteristicsEditing) {
      setEditableStats((prev) => ({
        ...prev,
        influence: Math.max(0, (prev.influence || 0) + delta),
      }));
      return;
    }
    const stats = statRecord<number>(character, 'stats', 0);
    const current = stats.influence || 0;
    const next = Math.max(0, current + delta);
    if (next === current) return;
    updateCharacter(character.id, {
      stats: { ...stats, influence: next },
    } as Partial<Character>);
  };

  const handleSaveAll = () => {
    saveAllPoints();
    characteristicsRef.current?.saveAll();
    skillsTalentsRef.current?.saveAll();
    equipmentInventoryRef.current?.saveAll();
  };

  React.useImperativeHandle(ref, () => ({ saveAll: handleSaveAll }));

  const handlePointChange = (
    pointType: 'wounds' | 'fatePoints' | 'insanityPoints' | 'corruptionPoints',
    delta: number,
  ) => {
    const dataToUpdate: Partial<DH2Character> = {};
    if (pointType === 'wounds' || pointType === 'fatePoints') {
      const currentPoints = getPointsObject(character[pointType]);
      const newVal = currentPoints.current + delta;
      dataToUpdate[pointType] = {
        ...currentPoints,
        current:
          pointType === 'wounds'
            ? clampWoundPoints(newVal, currentPoints.max)
            : clampResourcePoints(newVal, currentPoints.max),
      };
    } else {
      const currentPoints = getSimplePointsObject(character[pointType]);
      dataToUpdate[pointType] = {
        ...currentPoints,
        total: Math.min(currentPoints.total + delta, 100),
      };
    }
    updateCharacter(character.id, dataToUpdate);
  };

  // ─── LANDMARK: FATIGUE & CRITICAL CONDITIONS LOGIC (EXISTING) ───
  const [newCriticalCondition, setNewCriticalCondition] = React.useState('');
  const getEffectiveStat = (statKey: keyof typeof character.stats) => {
    const baseStat = character.stats[statKey];
    const upgrades = character.statUpgrades?.[statKey] || [
      false,
      false,
      false,
      false,
    ];
    const bonus = upgradeBonus(upgrades);
    return baseStat + bonus;
  };
  const getStatMod = (stat: number) => statBonus(stat);
  const effectiveToughness = getEffectiveStat('toughness');
  const effectiveWillpower = getEffectiveStat('willpower');
  // У 2-й редакции одно поле усталости — fatigue2nd.
  const fatigue = character.fatigue2nd;
  const fatigueMax = Math.max(
    0,
    getStatMod(effectiveToughness) + getStatMod(effectiveWillpower),
  );
  const handleFatigueChange = (delta: number) => {
    const currentVal = fatigue?.current ?? 0;
    const newVal = Math.max(0, Math.min(currentVal + delta, fatigueMax));
    const next = { ...(fatigue || {}), current: newVal };
    updateCharacter(character.id, {
      fatigue2nd: next,
    } as Partial<Character>);
  };
  const updateFatigue = (patch: { current?: number; notes?: string }) => {
    updateCharacter(character.id, {
      fatigue2nd: {
        ...(fatigue || {}),
        ...patch,
      },
    } as Partial<Character>);
  };
  const addCriticalCondition = () => {
    if (newCriticalCondition.trim() !== '') {
      const currentConditions = character.criticalConditions || [];
      updateCharacter(character.id, {
        criticalConditions: [
          ...currentConditions,
          {
            id: `new-cc-${Date.now()}`,
            name: newCriticalCondition.trim(),
            notes: '',
          },
        ],
      });
      setNewCriticalCondition('');
    }
  };
  const removeCriticalCondition = (id: string) => {
    const currentConditions = character.criticalConditions || [];
    updateCharacter(character.id, {
      criticalConditions: currentConditions.filter((c) => c.id !== id),
    });
  };
  // ─── END FATIGUE & CRITICAL CONDITIONS LOGIC ───

  const handleNestedPointsChange = (
    pointType: 'wounds' | 'fatePoints',
    field: 'current' | 'max',
    value: string,
  ) => {
    setEditablePoints((prev) => ({
      ...prev,
      [pointType]: { ...prev[pointType], [field]: parseInt(value, 10) || 0 },
    }));
  };

  return (
    <div
      className={cn(
        styles.sheet,
        'dh-sheet space-y-6',
        isCompactView && 'is-compact',
      )}
    >
      {isPhoneView && (
        <div
          data-testid="characteristics-compact"
          className="bg-card space-y-3 border-b px-4 py-3 shadow-sm"
        >
          <div className="grid grid-cols-1 items-start gap-1 md:grid-cols-5">
            <div className="md:col-span-3">
              <div className="flex flex-row items-center justify-between">
                <div className="flex h-auto flex-1 items-center justify-start p-0 hover:bg-transparent">
                  <CardTitle className="font-headline text-base">
                    {t('common.characteristics')}
                  </CardTitle>
                </div>
                {(showEditButtons || isCharacteristicsEditing) && (
                  <EditSaveButton
                    editing={isCharacteristicsEditing}
                    onEdit={() => setIsCharacteristicsEditing(true)}
                    onSave={handleSaveCharacteristics}
                  />
                )}
              </div>
              <div className="mt-2 grid grid-cols-5 gap-0.5">
                {(
                  [
                    {
                      key: 'weaponSkill' as const,
                      label: t('dh2.weaponSkillAbbr'),
                    },
                    {
                      key: 'ballisticSkill' as const,
                      label: t('dh2.ballisticSkillAbbr'),
                    },
                    { key: 'strength' as const, label: t('dh2.strengthAbbr') },
                    {
                      key: 'toughness' as const,
                      label: t('dh2.toughnessAbbr'),
                    },
                    { key: 'agility' as const, label: t('dh2.agilityAbbr') },
                    {
                      key: 'intelligence' as const,
                      label: t('dh2.intelligenceAbbr'),
                    },
                    {
                      key: 'perception' as const,
                      label: t('dh2.perceptionAbbr'),
                    },
                    {
                      key: 'willpower' as const,
                      label: t('dh2.willpowerAbbr'),
                    },
                    {
                      key: 'fellowship' as const,
                      label: t('dh2.fellowshipAbbr'),
                    },
                    {
                      key: 'influence' as const,
                      label: t('dh2.influenceAbbr'),
                    },
                  ] as const
                )
                  .filter((c) =>
                    capabilities.influence ? true : c.key !== 'influence',
                  )
                  .map((char, idx) => {
                    const stats = isCharacteristicsEditing
                      ? editableStats
                      : statRecord<number>(character, 'stats', 0);
                    const statUpgrades = isCharacteristicsEditing
                      ? editableStatUpgrades
                      : statRecord(
                          character,
                          'statUpgrades',
                          EMPTY_STAT_UPGRADE,
                        );
                    const statNotes = statRecord<string>(
                      character,
                      'statNotes',
                      '',
                    );
                    const val = stats[char.key] || 0;
                    const upgrades = (statUpgrades[char.key] ||
                      EMPTY_STAT_UPGRADE) as boolean[];
                    const bonus = upgradeBonus(upgrades);
                    const notes = statNotes[char.key] || '';
                    return (
                      <div
                        key={char.key}
                        data-testid={`stat-${char.key}`}
                        className="bg-background relative flex min-h-[60px] flex-col justify-between rounded-md border px-0.5 py-1 text-center"
                      >
                        {!hideNotes && (
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                variant={notes ? 'secondary' : 'ghost'}
                                size="icon"
                                aria-label={`${char.label} - ${t('common.notes')}`}
                                className="absolute top-0.5 right-0.5 h-4 w-4"
                              >
                                <Info className="h-2.5 w-2.5" />
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent
                              className="w-64 p-3"
                              side="top"
                              align="center"
                            >
                              <Label className="mb-2 block text-xs font-semibold">
                                {char.label} - {t('common.notes')}
                              </Label>
                              <Textarea
                                defaultValue={notes}
                                onBlur={(e) => {
                                  const nextNotes = {
                                    ...statRecord<string>(
                                      character,
                                      'statNotes',
                                      '',
                                    ),
                                    [char.key]: e.target.value,
                                  };
                                  updateCharacter(character.id, {
                                    statNotes: pickAllowedStats(
                                      nextNotes,
                                      capabilities.influence,
                                    ),
                                  } as Partial<Character>);
                                }}
                                placeholder={t(
                                  'dh2.addNotesCharacteristicPlaceholder',
                                )}
                                className="min-h-[80px] text-xs"
                              />
                            </PopoverContent>
                          </Popover>
                        )}
                        <div className="text-muted-foreground text-8px mt-1 font-semibold uppercase">
                          {char.label}
                        </div>
                        <div
                          className={cn(
                            'mt-1 mb-1 flex flex-col items-center justify-center gap-1',
                            char.key === 'influence' && 'flex-1 justify-center',
                          )}
                        >
                          {char.key === 'influence' ? (
                            /*
                             * На телефоне ячейка узкая: −/+ по бокам не
                             * помещаются рядом с полем, поэтому стоят
                             * сверху и снизу, как спиннер числа.
                             */
                            <div className="flex flex-col items-center justify-center gap-0.5">
                              <Button
                                type="button"
                                size="icon"
                                variant="outline"
                                className="h-5 w-5"
                                onClick={() => changeInfluence(1)}
                                aria-label={t('dh2.increaseInfluence')}
                                data-testid="influence-increase"
                              >
                                <Plus className="h-3 w-3" />
                              </Button>
                              {isCharacteristicsEditing ? (
                                <Input
                                  type="number"
                                  value={val === 0 ? '' : val}
                                  onChange={(e) =>
                                    setEditableStats((prev) => ({
                                      ...prev,
                                      [char.key]:
                                        parseInt(e.target.value, 10) || 0,
                                    }))
                                  }
                                  aria-label={t('dh2.influence')}
                                  data-testid="influence-input"
                                  className="text-primary h-6 w-10 [appearance:textfield] px-1 text-center text-xs leading-tight font-bold [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                />
                              ) : (
                                <div
                                  data-testid="influence-value"
                                  className="text-primary text-sm leading-tight font-bold"
                                >
                                  {val + bonus}
                                </div>
                              )}
                              <Button
                                type="button"
                                size="icon"
                                variant="outline"
                                className="h-5 w-5"
                                onClick={() => changeInfluence(-1)}
                                disabled={val <= 0}
                                aria-label={t('dh2.decreaseInfluence')}
                                data-testid="influence-decrease"
                              >
                                <Minus className="h-3 w-3" />
                              </Button>
                            </div>
                          ) : (
                            <>
                              {isCharacteristicsEditing ? (
                                <Input
                                  type="number"
                                  value={val === 0 ? '' : val}
                                  onChange={(e) =>
                                    setEditableStats((prev) => ({
                                      ...prev,
                                      [char.key]:
                                        parseInt(e.target.value, 10) || 0,
                                    }))
                                  }
                                  className="text-primary h-6 w-10 [appearance:textfield] px-1 text-center text-xs leading-tight font-bold [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                />
                              ) : (
                                <div className="text-primary text-sm leading-tight font-bold">
                                  {val + bonus}
                                </div>
                              )}
                              <div className="grid grid-cols-2 justify-items-center gap-1">
                                {upgrades.map((checked, upgradeIdx) => (
                                  <Checkbox
                                    key={upgradeIdx}
                                    checked={checked}
                                    disabled={
                                      !checked &&
                                      upgradeIdx > 0 &&
                                      !upgrades[upgradeIdx - 1]
                                    }
                                    onCheckedChange={(c) => {
                                      const currentUpgrades =
                                        isCharacteristicsEditing
                                          ? editableStatUpgrades
                                          : statRecord(
                                              character,
                                              'statUpgrades',
                                              EMPTY_STAT_UPGRADE,
                                            );
                                      const nextUpgrades = {
                                        ...currentUpgrades,
                                      };
                                      const specific = [
                                        ...(nextUpgrades[char.key] || [
                                          false,
                                          false,
                                          false,
                                          false,
                                        ]),
                                      ];
                                      specific[upgradeIdx] = !!c;
                                      if (!c) {
                                        for (
                                          let i = upgradeIdx + 1;
                                          i < specific.length;
                                          i++
                                        ) {
                                          specific[i] = false;
                                        }
                                      }
                                      nextUpgrades[char.key] =
                                        specific as DarkHeresyStatUpgrade;
                                      if (isCharacteristicsEditing) {
                                        setEditableStatUpgrades(nextUpgrades);
                                      } else {
                                        updateCharacter(character.id, {
                                          statUpgrades: pickAllowedStats(
                                            nextUpgrades,
                                            capabilities.influence,
                                          ),
                                        } as Partial<Character>);
                                      }
                                    }}
                                    dot
                                  />
                                ))}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
            <div className="mt-1 space-y-1 px-1 md:col-span-2">
              <div className="grid grid-cols-2 gap-1">
                <MetricBox
                  title={t('dh2.wounds')}
                  notes={getPointsObject(character.wounds).notes}
                  onNoteChange={(val) =>
                    updateCharacter(character.id, {
                      wounds: {
                        ...getPointsObject(character.wounds),
                        notes: val,
                      },
                    })
                  }
                  editing={editingPoints.wounds}
                  onEdit={() => openPointEditing('wounds')}
                  onSave={() => savePoint('wounds')}
                  isCompactView={isPhoneView}
                  hideNotes={hideNotes}
                  showEditButtons={showEditButtons}
                >
                  <div className="flex items-center justify-center gap-1">
                    {editingPoints.wounds ? (
                      <>
                        <Input
                          type="number"
                          value={editablePoints.wounds.current}
                          onChange={(e) =>
                            handleNestedPointsChange(
                              'wounds',
                              'current',
                              e.target.value,
                            )
                          }
                          className="h-6 w-10 px-1 text-center text-xs"
                        />
                        <span className="text-muted-foreground text-10px">
                          /
                        </span>
                        <Input
                          type="number"
                          value={editablePoints.wounds.max}
                          onChange={(e) =>
                            handleNestedPointsChange(
                              'wounds',
                              'max',
                              e.target.value,
                            )
                          }
                          className="h-6 w-10 px-1 text-center text-xs"
                        />
                      </>
                    ) : (
                      <div className="flex items-center justify-center gap-1">
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-5 w-5"
                          onClick={() => handlePointChange('wounds', -1)}
                        >
                          <Minus className="h-3 w-3" />
                        </Button>
                        <span className="min-w-[1.2rem] text-center text-sm font-bold">
                          {getPointsObject(character.wounds).current}
                        </span>
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-5 w-5"
                          onClick={() => handlePointChange('wounds', 1)}
                        >
                          <Plus className="h-3 w-3" />
                        </Button>
                        <span className="text-muted-foreground text-10px mx-0.5">
                          /
                        </span>
                        <span className="text-sm">
                          {getPointsObject(character.wounds).max}
                        </span>
                      </div>
                    )}
                  </div>
                </MetricBox>
                <MetricBox
                  title={t('dh2.fatePoints')}
                  notes={getPointsObject(character.fatePoints).notes}
                  onNoteChange={(val) =>
                    updateCharacter(character.id, {
                      fatePoints: {
                        ...getPointsObject(character.fatePoints),
                        notes: val,
                      },
                    })
                  }
                  editing={editingPoints.fatePoints}
                  onEdit={() => openPointEditing('fatePoints')}
                  onSave={() => savePoint('fatePoints')}
                  isCompactView={isPhoneView}
                  hideNotes={hideNotes}
                  showEditButtons={showEditButtons}
                >
                  <div className="flex items-center justify-center gap-1">
                    {editingPoints.fatePoints ? (
                      <>
                        <Input
                          type="number"
                          value={editablePoints.fatePoints.current}
                          onChange={(e) =>
                            handleNestedPointsChange(
                              'fatePoints',
                              'current',
                              e.target.value,
                            )
                          }
                          className="h-6 w-10 px-1 text-center text-xs"
                        />
                        <span className="text-muted-foreground text-10px">
                          /
                        </span>
                        <Input
                          type="number"
                          value={editablePoints.fatePoints.max}
                          onChange={(e) =>
                            handleNestedPointsChange(
                              'fatePoints',
                              'max',
                              e.target.value,
                            )
                          }
                          className="h-6 w-10 px-1 text-center text-xs"
                        />
                      </>
                    ) : (
                      <div className="flex items-center justify-center gap-1">
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-5 w-5"
                          onClick={() => handlePointChange('fatePoints', -1)}
                        >
                          <Minus className="h-3 w-3" />
                        </Button>
                        <span className="min-w-[1.2rem] text-center text-sm font-bold">
                          {getPointsObject(character.fatePoints).current}
                        </span>
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-5 w-5"
                          onClick={() => handlePointChange('fatePoints', 1)}
                        >
                          <Plus className="h-3 w-3" />
                        </Button>
                        <span className="text-muted-foreground text-10px mx-0.5">
                          /
                        </span>
                        <span className="text-sm">
                          {getPointsObject(character.fatePoints).max}
                        </span>
                      </div>
                    )}
                  </div>
                </MetricBox>
              </div>
              {/* ─── LANDMARK: COMPACT VIEW FATIGUE COUNTERS ─── */}
              {/* У 2-й редакции одно поле усталости — fatigue2nd. */}
              <MetricBox
                title={t('dh2.fatigue')}
                notes={fatigue.notes}
                onNoteChange={(val) => updateFatigue({ notes: val })}
                editing={editingPoints.fatigue}
                onEdit={() => openPointEditing('fatigue')}
                onSave={() => savePoint('fatigue')}
                isCompactView={isPhoneView}
                hideNotes={hideNotes}
                showEditButtons={showEditButtons}
              >
                <div className="flex items-center justify-center gap-1">
                  {editingPoints.fatigue ? (
                    <>
                      <Input
                        type="number"
                        value={editableFatigue}
                        onChange={(e) =>
                          setEditableFatigue(
                            Math.max(
                              0,
                              Math.min(
                                parseInt(e.target.value, 10) || 0,
                                fatigueMax,
                              ),
                            ),
                          )
                        }
                        className="h-6 w-10 px-1 text-center text-xs"
                      />
                      <span className="text-muted-foreground text-10px">/</span>
                      <span className="text-sm">{fatigueMax}</span>
                    </>
                  ) : (
                    <div className="flex items-center justify-center gap-1">
                      <Button
                        size="icon"
                        variant="outline"
                        className="h-5 w-5"
                        onClick={() => handleFatigueChange(-1)}
                      >
                        <Minus className="h-3 w-3" />
                      </Button>
                      <span className="min-w-[1.2rem] text-center text-sm font-bold">
                        {fatigue.current ?? 0}
                      </span>
                      <Button
                        size="icon"
                        variant="outline"
                        className="h-5 w-5"
                        onClick={() => handleFatigueChange(1)}
                      >
                        <Plus className="h-3 w-3" />
                      </Button>
                      <span className="text-muted-foreground text-10px mx-0.5">
                        /
                      </span>
                      <span className="text-sm">{fatigueMax}</span>
                    </div>
                  )}
                </div>
              </MetricBox>
              {/* ─── END COMPACT VIEW FATIGUE COUNTERS ─── */}
              <div className="rounded-lg border p-2">
                <h4 className="mb-2 text-sm font-semibold">
                  {t('dh2.criticalConditions')}
                </h4>
                <div className="space-y-2">
                  {(character.criticalConditions || []).map((condition) => (
                    <div
                      key={condition.id}
                      className="bg-muted/50 flex items-center justify-between gap-2 rounded-md p-2"
                    >
                      <span className="flex-1 text-sm break-words">
                        {condition.name}
                      </span>
                      {showEditButtons && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="text-destructive-soft-foreground hover:text-destructive-soft-foreground h-6 w-6"
                          onClick={() => removeCriticalCondition(condition.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  ))}
                  {showEditButtons && (
                    <div className="flex gap-2 pt-2">
                      <Input
                        placeholder={t('dh2.addCriticalCondition')}
                        value={newCriticalCondition}
                        onChange={(e) =>
                          setNewCriticalCondition(e.target.value)
                        }
                        onKeyDown={(e) =>
                          e.key === 'Enter' && addCriticalCondition()
                        }
                      />
                      <Button onClick={addCriticalCondition} size="sm">
                        <Plus className="mr-2 h-4 w-4" /> {t('common.add')}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1">
                <MetricBox
                  title={t('dh2.insanity')}
                  notes={getSimplePointsObject(character.insanityPoints).notes}
                  onNoteChange={(val) =>
                    updateCharacter(character.id, {
                      insanityPoints: {
                        ...getSimplePointsObject(character.insanityPoints),
                        notes: val,
                      },
                    })
                  }
                  editing={editingPoints.insanity}
                  onEdit={() => openPointEditing('insanity')}
                  onSave={() => savePoint('insanity')}
                  isCompactView={isPhoneView}
                  hideNotes={hideNotes}
                  showEditButtons={showEditButtons}
                >
                  <div className="flex items-center justify-center">
                    {editingPoints.insanity ? (
                      <Input
                        type="number"
                        value={editableSimplePoints.insanity}
                        onChange={(e) =>
                          setEditableSimplePoints((prev) => ({
                            ...prev,
                            insanity: Math.max(
                              0,
                              Math.min(100, parseInt(e.target.value, 10) || 0),
                            ),
                          }))
                        }
                        className="h-7 w-14 text-center text-sm font-bold"
                      />
                    ) : (
                      <PointsStepper
                        value={
                          getSimplePointsObject(character.insanityPoints).total
                        }
                        onChange={(delta) =>
                          changeSimplePoints('insanityPoints', delta)
                        }
                        decreaseLabel={t('dh2.decreaseInsanity')}
                        increaseLabel={t('dh2.increaseInsanity')}
                        testId="insanity-points"
                        size="sm"
                      />
                    )}
                  </div>
                </MetricBox>
                <MetricBox
                  title={t('dh2.corruption')}
                  notes={
                    getSimplePointsObject(character.corruptionPoints).notes
                  }
                  onNoteChange={(val) =>
                    updateCharacter(character.id, {
                      corruptionPoints: {
                        ...getSimplePointsObject(character.corruptionPoints),
                        notes: val,
                      },
                    })
                  }
                  editing={editingPoints.corruption}
                  onEdit={() => openPointEditing('corruption')}
                  onSave={() => savePoint('corruption')}
                  isCompactView={isPhoneView}
                  hideNotes={hideNotes}
                  showEditButtons={showEditButtons}
                >
                  <div className="flex items-center justify-center">
                    {editingPoints.corruption ? (
                      <Input
                        type="number"
                        value={editableSimplePoints.corruption}
                        onChange={(e) =>
                          setEditableSimplePoints((prev) => ({
                            ...prev,
                            corruption: Math.max(
                              0,
                              Math.min(100, parseInt(e.target.value, 10) || 0),
                            ),
                          }))
                        }
                        className="h-7 w-14 text-center text-sm font-bold"
                      />
                    ) : (
                      <PointsStepper
                        value={
                          getSimplePointsObject(character.corruptionPoints)
                            .total
                        }
                        onChange={(delta) =>
                          changeSimplePoints('corruptionPoints', delta)
                        }
                        decreaseLabel={t('dh2.decreaseCorruption')}
                        increaseLabel={t('dh2.increaseCorruption')}
                        testId="corruption-points"
                        size="sm"
                      />
                    )}
                  </div>
                </MetricBox>
              </div>
            </div>
            <div className="mt-2 grid grid-cols-4 gap-1 px-1 md:col-span-2">
              {(() => {
                const movement = movementFromCharacter(character);
                return (
                  <>
                    <div className="bg-background/50 rounded border p-1 text-center">
                      <div className="text-muted-foreground text-8px uppercase">
                        {t('dh2.halfMove')}
                      </div>
                      <div className="text-xs font-bold">
                        {formatMovementValue(movement.walkHalf)}
                      </div>
                    </div>
                    <div className="bg-background/50 rounded border p-1 text-center">
                      <div className="text-muted-foreground text-8px uppercase">
                        {t('dh2.moveFull')}
                      </div>
                      <div className="text-xs font-bold">
                        {formatMovementValue(movement.walkFull)}
                      </div>
                    </div>
                    <div className="bg-background/50 rounded border p-1 text-center">
                      <div className="text-muted-foreground text-8px uppercase">
                        {t('dh2.charge')}
                      </div>
                      <div className="text-xs font-bold">
                        {formatMovementValue(movement.charge)}
                      </div>
                    </div>
                    <div className="bg-background/50 rounded border p-1 text-center">
                      <div className="text-muted-foreground text-8px uppercase">
                        {t('dh2.run')}
                      </div>
                      <div className="text-xs font-bold">
                        {formatMovementValue(movement.run)}
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}
      {creationReview && (
        <CreationReviewBanner
          title={t('common.creationReviewTitle')}
          description={t('common.creationReviewDescription')}
          missingLabel={t('common.creationReviewMissing')}
          missing={missingCreationFields}
          confirmLabel={t('common.creationReviewConfirm')}
          onConfirm={handleCreationReviewConfirm}
        />
      )}
      <div
        className={cn(
          'sheet-info-grid grid grid-cols-1 gap-6 lg:grid-cols-12',
          isPhoneView &&
            !['info-section', 'progression-section'].includes(
              activeCompactSection,
            ) &&
            'hidden',
        )}
      >
        <div
          id="info-section"
          className={cn(
            'lg:col-span-5',
            isPhoneView &&
              activeCompactSection &&
              activeCompactSection !== 'info-section' &&
              'hidden',
          )}
        >
          <InfoSection
            character={character}
            isCompactView={isPhoneView}
            isPhoneView={isPhoneView}
            activeCompactSection={activeCompactSection}
            creationReview={creationReview}
            onEditingChange={(v: boolean) => reportSectionEditing('info', v)}
          />
          {isPhoneView && (
            <div className="bg-card text-card-foreground mt-6 rounded-lg border p-4">
              <ArmorDisplay character={character} isCompactView embedded />
            </div>
          )}
        </div>
        <div
          className={cn(
            'lg:col-span-4',
            isPhoneView &&
              activeCompactSection &&
              activeCompactSection !== 'progression-section' &&
              'hidden',
          )}
        >
          <ProgressionSection
            character={character}
            isCompactView={isPhoneView}
            isPhoneView={isPhoneView}
            activeCompactSection={activeCompactSection}
            onEditingChange={(v: boolean) =>
              reportSectionEditing('progression', v)
            }
          />
        </div>
        {!isPhoneView && (
          <div className="overflow-hidden md:col-span-3">
            <ArmorDisplay character={character} isCompactView={isPhoneView} />
          </div>
        )}
      </div>
      <div
        className={cn(
          'sheet-panels flex flex-row items-stretch gap-2 md:gap-6',
          isPhoneView &&
            ![
              'skills-section',
              'talents-section',
              'equipment-section',
              'inventory-section',
            ].includes(activeCompactSection) &&
            'hidden',
        )}
      >
        {/* DH-COMPACT-SKILLS-PANEL-START */}
        <div
          className={cn(
            'min-w-0 transition-all duration-300 ease-in-out',
            isPhoneView
              ? activeCompactSection &&
                !['skills-section', 'talents-section'].includes(
                  activeCompactSection,
                )
                ? 'hidden'
                : 'flex-1'
              : isSkillsPanelCollapsed
                ? 'w-12 shrink-0'
                : 'min-w-0 flex-1',
          )}
        >
          {isPhoneView ? (
            <div className="w-full min-w-0">
              <SkillsTalentsSection
                ref={skillsTalentsRef}
                onEditingChange={(v) => reportSectionEditing('skills', v)}
                character={character}
                isCompactView={isPhoneView}
                isPhoneView={isPhoneView}
                activeCompactSection={activeCompactSection}
              />
            </div>
          ) : isSkillsPanelCollapsed ? (
            <Card className="flex h-full items-center justify-center">
              <Button
                variant="ghost"
                className="h-full w-full py-4"
                onClick={() => setIsSkillsPanelCollapsed(false)}
              >
                <span className="text-muted-foreground rotate-180 transform text-center text-sm font-semibold tracking-widest whitespace-nowrap uppercase [writing-mode:vertical-rl]">
                  {t('dh2.skills')}, {t('dh2.talentsAndTraits')},{' '}
                  {t('dh2.wounds')} &amp; {t('dh2.fate')}
                </span>
              </Button>
            </Card>
          ) : (
            <Card id="skills-talents-panel">
              <CardHeader className="flex-row items-center gap-2 px-6 pt-3 pb-6">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setIsSkillsPanelCollapsed(true)}
                  aria-label={t('dh2.collapsePanel')}
                  data-testid="collapse-skills-panel"
                  className={cn('shrink-0', isPhoneView && 'hidden')}
                >
                  <ChevronLeft className="h-5 w-5" />
                </Button>
                <CardTitle className="font-headline">
                  {t('dh2.skills')}, {t('dh2.talentsAndTraits')},{' '}
                  {t('dh2.wounds')} &amp; {t('dh2.fate')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-8 pt-0">
                <SkillsTalentsSection
                  ref={skillsTalentsRef}
                  onEditingChange={(v) => reportSectionEditing('skills', v)}
                  character={character}
                  isCompactView={isPhoneView}
                  isPhoneView={isPhoneView}
                  activeCompactSection={activeCompactSection}
                />
                {/* DH-COMPACT-SKILLS-PANEL-END */}
                {!isPhoneView && (
                  <div className="grid grid-cols-2 gap-4">
                    <MetricBox
                      title={t('dh2.wounds')}
                      notes={getPointsObject(character.wounds).notes}
                      onNoteChange={(val) =>
                        updateCharacter(character.id, {
                          wounds: {
                            ...getPointsObject(character.wounds),
                            notes: val,
                          },
                        })
                      }
                      editing={editingPoints.wounds}
                      onEdit={() => openPointEditing('wounds')}
                      onSave={() => savePoint('wounds')}
                      isCompactView={isPhoneView}
                      hideNotes={hideNotes}
                      showEditButtons={showEditButtons}
                    >
                      <div className="flex h-full flex-col items-center justify-center text-center">
                        {editingPoints.wounds ? (
                          <div className="flex items-center justify-center gap-2">
                            <Input
                              type="number"
                              value={editablePoints.wounds.current}
                              onChange={(e) =>
                                handleNestedPointsChange(
                                  'wounds',
                                  'current',
                                  e.target.value,
                                )
                              }
                              className="h-8 w-16 text-center text-lg font-bold"
                            />
                            <span className="text-muted-foreground">/</span>
                            <Input
                              type="number"
                              value={editablePoints.wounds.max}
                              onChange={(e) =>
                                handleNestedPointsChange(
                                  'wounds',
                                  'max',
                                  e.target.value,
                                )
                              }
                              className="h-8 w-16 text-center text-lg font-bold"
                            />
                          </div>
                        ) : (
                          <div className="flex items-center justify-center gap-2">
                            <Button
                              size="icon"
                              variant="outline"
                              className="h-6 w-6"
                              onClick={() => handlePointChange('wounds', -1)}
                            >
                              <Minus className="h-4 w-4" />
                            </Button>
                            <p className="text-primary w-12 text-center text-2xl font-bold">
                              {getPointsObject(character.wounds).current}
                            </p>
                            <Button
                              size="icon"
                              variant="outline"
                              className="h-6 w-6"
                              onClick={() => handlePointChange('wounds', 1)}
                            >
                              <Plus className="h-4 w-4" />
                            </Button>
                            <p className="text-muted-foreground ml-2 text-xl font-medium">
                              / {getPointsObject(character.wounds).max}
                            </p>
                          </div>
                        )}
                      </div>
                    </MetricBox>
                    <MetricBox
                      title={t('dh2.fatePoints')}
                      notes={getPointsObject(character.fatePoints).notes}
                      onNoteChange={(val) =>
                        updateCharacter(character.id, {
                          fatePoints: {
                            ...getPointsObject(character.fatePoints),
                            notes: val,
                          },
                        })
                      }
                      editing={editingPoints.fatePoints}
                      onEdit={() => openPointEditing('fatePoints')}
                      onSave={() => savePoint('fatePoints')}
                      isCompactView={isPhoneView}
                      hideNotes={hideNotes}
                      showEditButtons={showEditButtons}
                    >
                      <div className="flex h-full flex-col items-center justify-center text-center">
                        {editingPoints.fatePoints ? (
                          <div className="flex items-center justify-center gap-2">
                            <Input
                              type="number"
                              value={editablePoints.fatePoints.current}
                              onChange={(e) =>
                                handleNestedPointsChange(
                                  'fatePoints',
                                  'current',
                                  e.target.value,
                                )
                              }
                              className="h-8 w-16 text-center text-lg font-bold"
                            />
                            <span className="text-muted-foreground">/</span>
                            <Input
                              type="number"
                              value={editablePoints.fatePoints.max}
                              onChange={(e) =>
                                handleNestedPointsChange(
                                  'fatePoints',
                                  'max',
                                  e.target.value,
                                )
                              }
                              className="h-8 w-16 text-center text-lg font-bold"
                            />
                          </div>
                        ) : (
                          <div className="flex items-center justify-center gap-2">
                            <Button
                              size="icon"
                              variant="outline"
                              className="h-6 w-6"
                              onClick={() =>
                                handlePointChange('fatePoints', -1)
                              }
                            >
                              <Minus className="h-4 w-4" />
                            </Button>
                            <p className="text-primary w-12 text-center text-2xl font-bold">
                              {getPointsObject(character.fatePoints).current}
                            </p>
                            <Button
                              size="icon"
                              variant="outline"
                              className="h-6 w-6"
                              onClick={() => handlePointChange('fatePoints', 1)}
                            >
                              <Plus className="h-4 w-4" />
                            </Button>
                            <p className="text-muted-foreground ml-2 text-xl font-medium">
                              / {getPointsObject(character.fatePoints).max}
                            </p>
                          </div>
                        )}
                      </div>
                    </MetricBox>
                  </div>
                )}

                {!isPhoneView && (
                  <Card>
                    <CardHeader className="flex-row items-center justify-between px-6 pt-3 pb-2">
                      <CardTitle className="font-headline text-base">
                        {t('dh2.fatigueAndCriticalConditions')}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4 pt-0">
                      <div className="flex flex-wrap gap-4">
                        <div className="min-w-[140px] flex-1">
                          <MetricBox
                            title={t('dh2.fatigue')}
                            notes={fatigue.notes}
                            onNoteChange={(val) =>
                              updateFatigue({ notes: val })
                            }
                            editing={editingPoints.fatigue}
                            onEdit={() => openPointEditing('fatigue')}
                            onSave={() => savePoint('fatigue')}
                            isCompactView={isPhoneView}
                            hideNotes={hideNotes}
                            showEditButtons={showEditButtons}
                          >
                            <div className="flex h-full flex-col items-center justify-center text-center">
                              {editingPoints.fatigue ? (
                                <div className="flex items-center justify-center gap-2">
                                  <Input
                                    type="number"
                                    value={editableFatigue}
                                    onChange={(e) =>
                                      setEditableFatigue(
                                        Math.max(
                                          0,
                                          Math.min(
                                            parseInt(e.target.value, 10) || 0,
                                            fatigueMax,
                                          ),
                                        ),
                                      )
                                    }
                                    className="h-8 w-16 text-center text-lg font-bold"
                                  />
                                  <span className="text-muted-foreground">
                                    /
                                  </span>
                                  <span className="flex h-8 w-16 items-center justify-center text-center text-lg font-bold">
                                    {fatigueMax}
                                  </span>
                                </div>
                              ) : (
                                <div className="flex items-center justify-center gap-2">
                                  <Button
                                    size="icon"
                                    variant="outline"
                                    className="h-6 w-6"
                                    onClick={() => handleFatigueChange(-1)}
                                  >
                                    <Minus className="h-4 w-4" />
                                  </Button>
                                  <p className="text-primary w-12 text-center text-2xl font-bold">
                                    {fatigue.current ?? 0}
                                  </p>
                                  <Button
                                    size="icon"
                                    variant="outline"
                                    className="h-6 w-6"
                                    onClick={() => handleFatigueChange(1)}
                                  >
                                    <Plus className="h-4 w-4" />
                                  </Button>
                                  <p className="text-muted-foreground ml-2 text-xl font-medium">
                                    / {fatigueMax}
                                  </p>
                                </div>
                              )}
                            </div>
                          </MetricBox>
                        </div>
                      </div>

                      <div className="border-t pt-2">
                        <h4 className="mb-2 text-sm font-semibold">
                          {t('dh2.criticalConditions')}
                        </h4>
                        <div className="space-y-2">
                          {(character.criticalConditions || []).map(
                            (condition) => (
                              <div
                                key={condition.id}
                                className="bg-muted/50 flex items-center justify-between gap-2 rounded-md p-2"
                              >
                                <span className="flex-1 text-sm break-words">
                                  {condition.name}
                                </span>
                                {showEditButtons && (
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="text-destructive-soft-foreground hover:text-destructive-soft-foreground h-6 w-6"
                                    onClick={() =>
                                      removeCriticalCondition(condition.id)
                                    }
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                )}
                              </div>
                            ),
                          )}
                          {showEditButtons && (
                            <div className="flex gap-2 pt-2">
                              <Input
                                placeholder={t('dh2.addCriticalCondition')}
                                value={newCriticalCondition}
                                onChange={(e) =>
                                  setNewCriticalCondition(e.target.value)
                                }
                                onKeyDown={(e) =>
                                  e.key === 'Enter' && addCriticalCondition()
                                }
                              />
                              <Button onClick={addCriticalCondition} size="sm">
                                <Plus className="mr-2 h-4 w-4" />{' '}
                                {t('common.add')}
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}
              </CardContent>
            </Card>
          )}
        </div>
        {/* ─── LANDMARK: MIDDLE COLUMN - ORIGINAL WIDTH RESTORED ─── */}
        {!isPhoneView && (
          <div
            className={cn(
              'shrink-0 transition-all duration-300 ease-in-out',
              isSkillsPanelCollapsed && isEquipmentPanelCollapsed
                ? 'flex-1'
                : // Ширину колонки задавал контент: EN и RU давали разные
                  // значения, и ячейки характеристик «скакали». На
                  // десктопе фиксируем её, планшет и телефон не трогаем.
                  'w-auto xl:w-64',
            )}
          >
            {isTabletScreen ? (
              <Card id="characteristics-card">
                <CardHeader className="flex-row items-center justify-between px-6 pt-3 pb-6">
                  <CardTitle className="font-headline">
                    {t('common.characteristics')}
                  </CardTitle>
                  {(showEditButtons || isCharacteristicsEditing) && (
                    <EditSaveButton
                      editing={isCharacteristicsEditing}
                      onEdit={() => setIsCharacteristicsEditing(true)}
                      onSave={handleSaveCharacteristics}
                    />
                  )}
                </CardHeader>
                <CardContent className="space-y-4 pt-0">
                  <div className="grid grid-cols-5 gap-1">
                    {(
                      [
                        {
                          key: 'weaponSkill' as const,
                          label: t('dh2.weaponSkillAbbr'),
                        },
                        {
                          key: 'ballisticSkill' as const,
                          label: t('dh2.ballisticSkillAbbr'),
                        },
                        {
                          key: 'strength' as const,
                          label: t('dh2.strengthAbbr'),
                        },
                        {
                          key: 'toughness' as const,
                          label: t('dh2.toughnessAbbr'),
                        },
                        {
                          key: 'agility' as const,
                          label: t('dh2.agilityAbbr'),
                        },
                        {
                          key: 'intelligence' as const,
                          label: t('dh2.intelligenceAbbr'),
                        },
                        {
                          key: 'perception' as const,
                          label: t('dh2.perceptionAbbr'),
                        },
                        {
                          key: 'willpower' as const,
                          label: t('dh2.willpowerAbbr'),
                        },
                        {
                          key: 'fellowship' as const,
                          label: t('dh2.fellowshipAbbr'),
                        },
                        {
                          key: 'influence' as const,
                          label: t('dh2.influenceAbbr'),
                        },
                      ] as const
                    )
                      .filter((c) =>
                        capabilities.influence ? true : c.key !== 'influence',
                      )
                      .map((char) => {
                        const stats = isCharacteristicsEditing
                          ? editableStats
                          : statRecord<number>(character, 'stats', 0);
                        const statUpgrades = isCharacteristicsEditing
                          ? editableStatUpgrades
                          : statRecord(
                              character,
                              'statUpgrades',
                              EMPTY_STAT_UPGRADE,
                            );
                        const statNotes = statRecord<string>(
                          character,
                          'statNotes',
                          '',
                        );
                        const val = stats[char.key] || 0;
                        const upgrades = (statUpgrades[char.key] ||
                          EMPTY_STAT_UPGRADE) as boolean[];
                        const bonus = upgradeBonus(upgrades);
                        const notes = statNotes[char.key] || '';
                        return (
                          <div
                            key={char.key}
                            data-testid={`stat-${char.key}`}
                            className="bg-background relative flex min-h-[60px] flex-col justify-between rounded-md border px-0.5 py-1 text-center"
                          >
                            {!hideNotes && (
                              <Popover>
                                <PopoverTrigger asChild>
                                  <Button
                                    variant={notes ? 'secondary' : 'ghost'}
                                    size="icon"
                                    aria-label={`${char.label} - ${t('common.notes')}`}
                                    className="absolute top-0.5 right-0.5 h-4 w-4"
                                  >
                                    <Info className="h-2.5 w-2.5" />
                                  </Button>
                                </PopoverTrigger>
                                <PopoverContent
                                  className="w-64 p-3"
                                  side="top"
                                  align="center"
                                >
                                  <Label className="mb-2 block text-xs font-semibold">
                                    {char.label} - {t('common.notes')}
                                  </Label>
                                  <Textarea
                                    defaultValue={notes}
                                    onBlur={(e) => {
                                      const nextNotes = {
                                        ...statRecord<string>(
                                          character,
                                          'statNotes',
                                          '',
                                        ),
                                        [char.key]: e.target.value,
                                      };
                                      updateCharacter(character.id, {
                                        statNotes: pickAllowedStats(
                                          nextNotes,
                                          capabilities.influence,
                                        ),
                                      } as Partial<Character>);
                                    }}
                                    placeholder={t(
                                      'dh2.addNotesCharacteristicPlaceholder',
                                    )}
                                    className="min-h-[80px] text-xs"
                                  />
                                </PopoverContent>
                              </Popover>
                            )}
                            <div className="text-muted-foreground text-8px mt-1 font-semibold uppercase">
                              {char.label}
                            </div>
                            <div
                              className={cn(
                                'mt-1 mb-1 flex flex-col items-center justify-center gap-1',
                                char.key === 'influence' &&
                                  'flex-1 justify-center',
                              )}
                            >
                              {char.key === 'influence' ? (
                                <div className="flex items-center justify-center gap-0.5">
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="outline"
                                    className="h-5 w-5"
                                    onClick={() => changeInfluence(-1)}
                                    disabled={val <= 0}
                                    aria-label={t('dh2.decreaseInfluence')}
                                    data-testid="influence-decrease"
                                  >
                                    <Minus className="h-3 w-3" />
                                  </Button>
                                  {isCharacteristicsEditing ? (
                                    <Input
                                      type="number"
                                      value={val === 0 ? '' : val}
                                      onChange={(e) =>
                                        setEditableStats((prev) => ({
                                          ...prev,
                                          [char.key]:
                                            parseInt(e.target.value, 10) || 0,
                                        }))
                                      }
                                      aria-label={t('dh2.influence')}
                                      data-testid="influence-input"
                                      className="text-primary h-6 w-10 [appearance:textfield] px-1 text-center text-xs leading-tight font-bold [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                    />
                                  ) : (
                                    <div
                                      data-testid="influence-value"
                                      className="text-primary text-sm leading-tight font-bold"
                                    >
                                      {val + bonus}
                                    </div>
                                  )}
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="outline"
                                    className="h-5 w-5"
                                    onClick={() => changeInfluence(1)}
                                    aria-label={t('dh2.increaseInfluence')}
                                    data-testid="influence-increase"
                                  >
                                    <Plus className="h-3 w-3" />
                                  </Button>
                                </div>
                              ) : (
                                <>
                                  {isCharacteristicsEditing ? (
                                    <Input
                                      type="number"
                                      value={val === 0 ? '' : val}
                                      onChange={(e) =>
                                        setEditableStats((prev) => ({
                                          ...prev,
                                          [char.key]:
                                            parseInt(e.target.value, 10) || 0,
                                        }))
                                      }
                                      className="text-primary h-6 w-10 [appearance:textfield] px-1 text-center text-xs leading-tight font-bold [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                    />
                                  ) : (
                                    <div className="text-primary text-sm leading-tight font-bold">
                                      {val + bonus}
                                    </div>
                                  )}
                                  <div className="grid grid-cols-2 justify-items-center gap-1">
                                    {upgrades.map((checked, upgradeIdx) => (
                                      <Checkbox
                                        key={upgradeIdx}
                                        checked={checked}
                                        disabled={
                                          !checked &&
                                          upgradeIdx > 0 &&
                                          !upgrades[upgradeIdx - 1]
                                        }
                                        onCheckedChange={(c) => {
                                          const currentUpgrades =
                                            isCharacteristicsEditing
                                              ? editableStatUpgrades
                                              : statRecord(
                                                  character,
                                                  'statUpgrades',
                                                  EMPTY_STAT_UPGRADE,
                                                );
                                          const nextUpgrades = {
                                            ...currentUpgrades,
                                          };
                                          const specific = [
                                            ...(nextUpgrades[char.key] || [
                                              false,
                                              false,
                                              false,
                                              false,
                                            ]),
                                          ];
                                          specific[upgradeIdx] = !!c;
                                          if (!c) {
                                            for (
                                              let i = upgradeIdx + 1;
                                              i < specific.length;
                                              i++
                                            ) {
                                              specific[i] = false;
                                            }
                                          }
                                          nextUpgrades[char.key] =
                                            specific as DarkHeresyStatUpgrade;
                                          if (isCharacteristicsEditing) {
                                            setEditableStatUpgrades(
                                              nextUpgrades,
                                            );
                                          } else {
                                            updateCharacter(character.id, {
                                              statUpgrades: pickAllowedStats(
                                                nextUpgrades,
                                                capabilities.influence,
                                              ),
                                            } as Partial<Character>);
                                          }
                                        }}
                                        dot
                                      />
                                    ))}
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {(() => {
                      const movement = movementFromCharacter(character);
                      return (
                        <>
                          <div className="bg-background/50 rounded border p-1 text-center">
                            <div className="text-muted-foreground text-8px uppercase">
                              {t('dh2.halfMove')}
                            </div>
                            <div className="text-xs font-bold">
                              {formatMovementValue(movement.walkHalf)}
                            </div>
                          </div>
                          <div className="bg-background/50 rounded border p-1 text-center">
                            <div className="text-muted-foreground text-8px uppercase">
                              {t('dh2.moveFull')}
                            </div>
                            <div className="text-xs font-bold">
                              {formatMovementValue(movement.walkFull)}
                            </div>
                          </div>
                          <div className="bg-background/50 rounded border p-1 text-center">
                            <div className="text-muted-foreground text-8px uppercase">
                              {t('dh2.charge')}
                            </div>
                            <div className="text-xs font-bold">
                              {formatMovementValue(movement.charge)}
                            </div>
                          </div>
                          <div className="bg-background/50 rounded border p-1 text-center">
                            <div className="text-muted-foreground text-8px uppercase">
                              {t('dh2.run')}
                            </div>
                            <div className="text-xs font-bold">
                              {formatMovementValue(movement.run)}
                            </div>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </CardContent>
              </Card>
            ) : (
              <CharacteristicsSection
                ref={characteristicsRef}
                onEditingChange={(v: boolean) =>
                  reportSectionEditing('characteristics', v)
                }
                character={character}
                isCompactView={isPhoneView}
                isPhoneView={isPhoneView}
                isSkillsPanelCollapsed={isSkillsPanelCollapsed}
                isEquipmentPanelCollapsed={isEquipmentPanelCollapsed}
              />
            )}
          </div>
        )}
        {/* DH-COMPACT-EQUIPMENT-PANEL-START */}
        <div
          className={cn(
            'min-w-0 transition-all duration-300 ease-in-out',
            isPhoneView
              ? activeCompactSection &&
                !['equipment-section', 'inventory-section'].includes(
                  activeCompactSection,
                )
                ? 'hidden'
                : 'flex-1'
              : isEquipmentPanelCollapsed
                ? 'w-12 shrink-0'
                : 'min-w-0 flex-1',
          )}
        >
          {isPhoneView ? (
            <div className="w-full min-w-0">
              <EquipmentInventorySection
                ref={equipmentInventoryRef}
                onEditingChange={(v) => reportSectionEditing('equipment', v)}
                character={character}
                isCompactView={isPhoneView}
                isPhoneView={isPhoneView}
                activeCompactSection={activeCompactSection}
              />
            </div>
          ) : isEquipmentPanelCollapsed ? (
            <Card className="flex h-full items-center justify-center">
              <Button
                variant="ghost"
                className="h-full w-full py-4"
                onClick={() => setIsEquipmentPanelCollapsed(false)}
              >
                <span className="text-muted-foreground rotate-180 transform text-center text-sm font-semibold tracking-widest whitespace-nowrap uppercase [writing-mode:vertical-rl]">
                  {t('dh2.equipment')}, {t('common.inventory')} &amp;{' '}
                  {t('dh2.corruption')}
                </span>
              </Button>
            </Card>
          ) : (
            <Card>
              <CardHeader className="flex-row items-center justify-between gap-2 px-6 pt-3 pb-6">
                <CardTitle className="font-headline">
                  {t('dh2.equipment')}, {t('common.inventory')} &amp;{' '}
                  {t('dh2.corruption')}
                </CardTitle>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setIsEquipmentPanelCollapsed(true)}
                  aria-label={t('dh2.collapsePanel')}
                  data-testid="collapse-equipment-panel"
                  className="shrink-0"
                >
                  <ChevronRight className="h-5 w-5" />
                </Button>
              </CardHeader>
              <CardContent className="space-y-8 pt-0">
                <EquipmentInventorySection
                  ref={equipmentInventoryRef}
                  onEditingChange={(v) => reportSectionEditing('equipment', v)}
                  character={character}
                  isCompactView={isPhoneView}
                  isPhoneView={isPhoneView}
                  activeCompactSection={activeCompactSection}
                />
                <div className="grid grid-cols-2 gap-4">
                  <MetricBox
                    title={t('dh2.insanity')}
                    notes={
                      getSimplePointsObject(character.insanityPoints).notes
                    }
                    onNoteChange={(val) =>
                      updateCharacter(character.id, {
                        insanityPoints: {
                          ...getSimplePointsObject(character.insanityPoints),
                          notes: val,
                        },
                      })
                    }
                    editing={editingPoints.insanity}
                    onEdit={() => openPointEditing('insanity')}
                    onSave={() => savePoint('insanity')}
                    isCompactView={isPhoneView}
                    hideNotes={hideNotes}
                    showEditButtons={showEditButtons}
                  >
                    {' '}
                    <div className="flex h-full items-center justify-center">
                      {editingPoints.insanity ? (
                        <Input
                          type="number"
                          value={editableSimplePoints.insanity}
                          onChange={(e) =>
                            setEditableSimplePoints((prev) => ({
                              ...prev,
                              insanity: Math.max(
                                0,
                                Math.min(
                                  100,
                                  parseInt(e.target.value, 10) || 0,
                                ),
                              ),
                            }))
                          }
                          className="h-7 w-14 text-center text-sm font-bold"
                        />
                      ) : (
                        <PointsStepper
                          value={
                            getSimplePointsObject(character.insanityPoints)
                              .total
                          }
                          onChange={(delta) =>
                            changeSimplePoints('insanityPoints', delta)
                          }
                          decreaseLabel={t('dh2.decreaseInsanity')}
                          increaseLabel={t('dh2.increaseInsanity')}
                          testId="insanity-points"
                          size="lg"
                        />
                      )}
                    </div>
                  </MetricBox>
                  <MetricBox
                    title={t('dh2.corruption')}
                    notes={
                      getSimplePointsObject(character.corruptionPoints).notes
                    }
                    onNoteChange={(val) =>
                      updateCharacter(character.id, {
                        corruptionPoints: {
                          ...getSimplePointsObject(character.corruptionPoints),
                          notes: val,
                        },
                      })
                    }
                    editing={editingPoints.corruption}
                    onEdit={() => openPointEditing('corruption')}
                    onSave={() => savePoint('corruption')}
                    isCompactView={isPhoneView}
                    hideNotes={hideNotes}
                    showEditButtons={showEditButtons}
                  >
                    {' '}
                    <div className="flex h-full items-center justify-center">
                      {editingPoints.corruption ? (
                        <Input
                          type="number"
                          value={editableSimplePoints.corruption}
                          onChange={(e) =>
                            setEditableSimplePoints((prev) => ({
                              ...prev,
                              corruption: Math.max(
                                0,
                                Math.min(
                                  100,
                                  parseInt(e.target.value, 10) || 0,
                                ),
                              ),
                            }))
                          }
                          className="h-7 w-14 text-center text-sm font-bold"
                        />
                      ) : (
                        <PointsStepper
                          value={
                            getSimplePointsObject(character.corruptionPoints)
                              .total
                          }
                          onChange={(delta) =>
                            changeSimplePoints('corruptionPoints', delta)
                          }
                          decreaseLabel={t('dh2.decreaseCorruption')}
                          increaseLabel={t('dh2.increaseCorruption')}
                          testId="corruption-points"
                          size="lg"
                        />
                      )}
                    </div>
                  </MetricBox>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
        {/* DH-COMPACT-EQUIPMENT-PANEL-END */}
      </div>
    </div>
  );
});
Dh2Sheet.displayName = 'Dh2Sheet';
