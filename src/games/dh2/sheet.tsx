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
import {
  useCharacterContext,
  useSectionDraft,
  useSheetCollapse,
  useSheetSaveRegistry,
  useTranslation,
} from '@/games/plugin-host';
import {
  finishCreationReview,
  isCreationReview,
} from '@/games/shared/creation-review';
import { clampResourcePoints, clampWoundPoints } from '@/games/shared/points';
import { cn } from '@/lib/utils';

import { getDarkHeresyCapabilities } from './capabilities';
import {
  characteristicsPatch,
  characteristicsSource,
  toggleStatUpgrade,
  type CharacteristicsDraft,
} from './characteristics-draft';
import { CreationReviewBanner } from './creation-review-banner';
import { STAT_UPGRADE_STEP, statBonus, upgradeBonus } from './dh-stats';
import { isFieldFilled } from './field-policy';
import { MicroButton, TinyIcon } from './kit';
import { formatMovementValue, movementFromCharacter } from './movement';
import { ArmorDisplay } from './sections/armor-display';
import { CharacteristicsSection } from './sections/characteristics-section';
import { MetricBox } from './sections/dh-ui-helpers';
import { EquipmentInventorySection } from './sections/equipment-inventory-section';
import {
  InfoSection,
  ProgressionSection,
} from './sections/info-progression-section';
import { SkillsTalentsSection } from './sections/skills-talents-section';
import styles from './sheet.module.css';
import type { DarkHeresyStatKey } from './stats';
import type { DH2Character } from './types';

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
  // На телефоне «−/+» — самостоятельная тач-цель 40 px, на десктопе остаётся
  // плотный размер 20/24 px. Иконка на телефоне растёт до 16 px, чтобы не
  // теряться в увеличенном боксе.
  const buttonClass =
    size === 'sm'
      ? 'h-5 w-5 max-md:h-10 max-md:w-10'
      : 'h-6 w-6 max-md:h-10 max-md:w-10';
  const iconClass = size === 'sm' ? 'h-3 w-3 max-md:h-4 max-md:w-4' : 'h-4 w-4';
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

type PointPair = { current: number; max: number; notes: string };
type SimplePoints = { total: number; notes: string };
type PointsLike =
  | { current?: number; max?: number; total?: number; notes?: string }
  | null
  | undefined;

/** Черновик очков листа: раны, судьба, усталость, безумие и порча. */
type SheetPoints = {
  wounds: PointPair;
  fatePoints: PointPair;
  fatigue: { current: number; notes: string };
  insanity: SimplePoints;
  corruption: SimplePoints;
};

/** Критическое состояние в черновике: заметка всегда строка. */
type CriticalConditionDraft = {
  id: string;
  name: string;
  notes: string;
};

function getPointsObject(points: PointsLike): PointPair {
  if (
    typeof points === 'object' &&
    points !== null &&
    'max' in points &&
    'current' in points
  ) {
    return {
      current: points.current ?? 0,
      max: points.max ?? 0,
      notes: points.notes ?? '',
    };
  }
  return { current: 0, max: 0, notes: '' };
}

function getSimplePointsObject(points: PointsLike): SimplePoints {
  if (typeof points === 'object' && points !== null && 'total' in points) {
    return { total: points.total ?? 0, notes: points.notes ?? '' };
  }
  return { total: 0, notes: '' };
}

function samePointPair(left: PointPair, right: PointPair): boolean {
  return (
    left.current === right.current &&
    left.max === right.max &&
    left.notes === right.notes
  );
}

function sameSimplePoints(left: SimplePoints, right: SimplePoints): boolean {
  return left.total === right.total && left.notes === right.notes;
}

function sameCriticalConditions(
  left: readonly CriticalConditionDraft[],
  right: readonly CriticalConditionDraft[],
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (condition, index) =>
        condition.id === right[index].id &&
        condition.name === right[index].name &&
        condition.notes === right[index].notes,
    )
  );
}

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
    editMode,
    setEditMode,
    hideNotes,
    isTabletScreen,
    readOnly,
  } = useCharacterContext();
  const saveRegistry = useSheetSaveRegistry();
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
  // Свёрнутость боковых панелей — раскладка устройства: игрок сворачивает
  // снаряжение ради широких талантов и ждёт тот же вид после перезагрузки.
  const [isSkillsPanelCollapsed, setIsSkillsPanelCollapsed] = useSheetCollapse(
    'skills-panel-collapsed',
    false,
  );
  const [isEquipmentPanelCollapsed, setIsEquipmentPanelCollapsed] =
    useSheetCollapse('equipment-panel-collapsed', false);

  // ─── LANDMARK: SHEET POINTS DRAFT ───
  // Очки листа (раны, судьба, усталость, безумие, порча) — один черновик:
  // ± и заметки в просмотре пишут сразу, в правке копятся до паузы/blur.
  const pointsSource = React.useMemo<SheetPoints>(
    () => ({
      wounds: getPointsObject(character.wounds),
      fatePoints: getPointsObject(character.fatePoints),
      fatigue: {
        current: Math.max(0, Number(character.fatigue2nd?.current) || 0),
        notes: character.fatigue2nd?.notes ?? '',
      },
      insanity: getSimplePointsObject(character.insanityPoints),
      corruption: getSimplePointsObject(character.corruptionPoints),
    }),
    [
      character.wounds,
      character.fatePoints,
      character.fatigue2nd,
      character.insanityPoints,
      character.corruptionPoints,
    ],
  );

  const {
    draft: points,
    setDraft: setPoints,
    flush: flushPoints,
  } = useSectionDraft({
    source: pointsSource,
    syncKey: character.id,
    save: (value) => {
      const patch: Partial<DH2Character> = {};
      if (!samePointPair(value.wounds, pointsSource.wounds)) {
        patch.wounds = {
          ...value.wounds,
          current: clampWoundPoints(value.wounds.current, value.wounds.max),
        };
      }
      if (!samePointPair(value.fatePoints, pointsSource.fatePoints)) {
        patch.fatePoints = {
          ...value.fatePoints,
          current: clampResourcePoints(
            value.fatePoints.current,
            value.fatePoints.max,
          ),
        };
      }
      if (
        value.fatigue.current !== pointsSource.fatigue.current ||
        value.fatigue.notes !== pointsSource.fatigue.notes
      ) {
        patch.fatigue2nd = {
          ...(character.fatigue2nd || {}),
          current: Math.max(0, value.fatigue.current),
          notes: value.fatigue.notes,
        };
      }
      if (!sameSimplePoints(value.insanity, pointsSource.insanity)) {
        patch.insanityPoints = {
          ...getSimplePointsObject(character.insanityPoints),
          total: Math.min(100, Math.max(0, value.insanity.total)),
          notes: value.insanity.notes,
        };
      }
      if (!sameSimplePoints(value.corruption, pointsSource.corruption)) {
        patch.corruptionPoints = {
          ...getSimplePointsObject(character.corruptionPoints),
          total: Math.min(100, Math.max(0, value.corruption.total)),
          notes: value.corruption.notes,
        };
      }
      if (Object.keys(patch).length === 0) return;
      updateCharacter(character.id, patch);
    },
  });

  // ─── LANDMARK: INLINE CHARACTERISTICS DRAFT ───
  // Телефонная и планшетная карточки характеристик делят тот же черновик,
  // что и десктопная секция, но рендерятся только вместо неё.
  const {
    stats: inlineStatsValue,
    statUpgrades: inlineUpgradesValue,
    statNotes: inlineNotesValue,
  } = character;
  const statsSource = React.useMemo(
    () =>
      characteristicsSource({
        stats: inlineStatsValue,
        statUpgrades: inlineUpgradesValue,
        statNotes: inlineNotesValue,
      }),
    [inlineStatsValue, inlineUpgradesValue, inlineNotesValue],
  );
  const {
    draft: statsDraft,
    setDraft: setStatsDraft,
    setPatch: setStatsPatch,
    flush: flushStats,
  } = useSectionDraft({
    source: statsSource,
    syncKey: character.id,
    save: (value) => {
      const patch = characteristicsPatch(
        value,
        statsSource,
        capabilities.influence,
      );
      if (Object.keys(patch).length === 0) return;
      updateCharacter(character.id, patch);
    },
  });

  // ─── LANDMARK: CRITICAL CONDITIONS DRAFT ───
  const criticalSource = React.useMemo<CriticalConditionDraft[]>(
    () =>
      (character.criticalConditions ?? []).map((condition) => ({
        id: condition.id,
        name: condition.name,
        notes: condition.notes ?? '',
      })),
    [character.criticalConditions],
  );
  const {
    draft: criticalConditions,
    setDraft: setCriticalConditions,
    flush: flushCriticalConditions,
  } = useSectionDraft({
    source: criticalSource,
    syncKey: character.id,
    save: (value) => {
      // Пустое имя — нетронутый Add: в файл не попадает.
      const next = value.filter((condition) => condition.name.trim() !== '');
      if (sameCriticalConditions(next, criticalSource)) return;
      updateCharacter(character.id, { criticalConditions: next });
    },
  });

  /** В просмотре изменение уходит сразу, в правке — в черновик. */
  const applyPoints = (updater: (prev: SheetPoints) => SheetPoints) => {
    if (readOnly) return;
    setPoints(updater);
    if (!editMode) flushPoints();
  };

  const applyStats = (
    updater: (prev: CharacteristicsDraft) => CharacteristicsDraft,
  ) => {
    if (readOnly) return;
    setStatsDraft(updater);
    if (!editMode) flushStats();
  };

  const updatePointNotes = (key: PointKey, note: string) => {
    applyPoints((prev) => {
      if (key === 'wounds')
        return { ...prev, wounds: { ...prev.wounds, notes: note } };
      if (key === 'fatePoints')
        return { ...prev, fatePoints: { ...prev.fatePoints, notes: note } };
      if (key === 'fatigue')
        return { ...prev, fatigue: { ...prev.fatigue, notes: note } };
      if (key === 'insanity')
        return { ...prev, insanity: { ...prev.insanity, notes: note } };
      return { ...prev, corruption: { ...prev.corruption, notes: note } };
    });
  };

  const handlePointChange = (
    pointType: 'wounds' | 'fatePoints' | 'insanityPoints' | 'corruptionPoints',
    delta: number,
  ) => {
    if (pointType === 'wounds' || pointType === 'fatePoints') {
      const current = points[pointType];
      const next = current.current + delta;
      const clamped =
        pointType === 'wounds'
          ? clampWoundPoints(next, current.max)
          : clampResourcePoints(next, current.max);
      if (clamped === current.current) return;
      applyPoints((prev) =>
        pointType === 'wounds'
          ? { ...prev, wounds: { ...prev.wounds, current: clamped } }
          : { ...prev, fatePoints: { ...prev.fatePoints, current: clamped } },
      );
      return;
    }
    const key = pointType === 'insanityPoints' ? 'insanity' : 'corruption';
    const current = points[key];
    const total = Math.max(0, Math.min(100, current.total + delta));
    if (total === current.total) return;
    applyPoints((prev) =>
      key === 'insanity'
        ? { ...prev, insanity: { ...prev.insanity, total } }
        : { ...prev, corruption: { ...prev.corruption, total } },
    );
  };

  const setPointField = (
    pointType: 'wounds' | 'fatePoints',
    field: 'current' | 'max',
    value: string,
  ) => {
    if (readOnly) return;
    const parsed = parseInt(value, 10) || 0;
    setPoints((prev) =>
      pointType === 'wounds'
        ? { ...prev, wounds: { ...prev.wounds, [field]: parsed } }
        : { ...prev, fatePoints: { ...prev.fatePoints, [field]: parsed } },
    );
  };

  /** Влияние не покупают за опыт: шаг меняет базовое значение сразу. */
  const changeInfluence = (delta: number) => {
    const current = statsDraft.stats.influence || 0;
    const next = Math.max(0, current + delta);
    if (next === current) return;
    applyStats((prev) => ({
      ...prev,
      stats: { ...prev.stats, influence: next },
    }));
  };

  const handleInlineUpgradeChange = (
    statKey: DarkHeresyStatKey,
    index: number,
    isChecked: boolean,
  ) => {
    if (readOnly) return;
    setStatsPatch({
      statUpgrades: toggleStatUpgrade(
        statsDraft.statUpgrades,
        statKey,
        index,
        isChecked,
      ),
    });
    if (!editMode) flushStats();
  };

  const changeStatNote = (statKey: DarkHeresyStatKey, note: string) => {
    applyStats((prev) => ({
      ...prev,
      statNotes: { ...prev.statNotes, [statKey]: note },
    }));
  };

  const addCriticalCondition = () => {
    if (readOnly) return;
    if (!editMode) setEditMode(true);
    setCriticalConditions((prev) => [
      ...prev,
      { id: `new-cc-${Date.now()}`, name: '', notes: '' },
    ]);
    // Пустое имя не ждёт паузы: save отфильтрует строку и снимет dirty.
    flushCriticalConditions();
  };

  const removeCriticalCondition = (id: string) => {
    if (readOnly) return;
    setCriticalConditions((prev) =>
      prev.filter((condition) => condition.id !== id),
    );
  };

  const setCriticalConditionName = (id: string, name: string) => {
    if (readOnly) return;
    setCriticalConditions((prev) =>
      prev.map((condition) =>
        condition.id === id ? { ...condition, name } : condition,
      ),
    );
  };

  React.useImperativeHandle(ref, () => ({
    saveAll: () => saveRegistry.saveAll(),
  }));

  // ─── LANDMARK: FATIGUE & CRITICAL CONDITIONS LOGIC ───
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
  const fatigueMax = Math.max(
    0,
    getStatMod(effectiveToughness) + getStatMod(effectiveWillpower),
  );
  const handleFatigueChange = (delta: number) => {
    const current = points.fatigue.current ?? 0;
    const next = Math.max(0, Math.min(current + delta, fatigueMax));
    if (next === current) return;
    applyPoints((prev) => ({
      ...prev,
      fatigue: { ...prev.fatigue, current: next },
    }));
  };
  const setFatigueInput = (value: string) => {
    if (readOnly) return;
    const parsed = Math.max(0, Math.min(parseInt(value, 10) || 0, fatigueMax));
    setPoints((prev) => ({
      ...prev,
      fatigue: { ...prev.fatigue, current: parsed },
    }));
  };
  const setSimpleInput = (key: 'insanity' | 'corruption', value: string) => {
    if (readOnly) return;
    const total = Math.max(0, Math.min(100, parseInt(value, 10) || 0));
    setPoints((prev) =>
      key === 'insanity'
        ? { ...prev, insanity: { ...prev.insanity, total } }
        : { ...prev, corruption: { ...prev.corruption, total } },
    );
  };
  // ─── END FATIGUE & CRITICAL CONDITIONS LOGIC ───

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
                  .map((char) => {
                    const stats = statsDraft.stats;
                    const statUpgrades = statsDraft.statUpgrades;
                    const statNotes = statsDraft.statNotes;
                    const val = stats[char.key] || 0;
                    const upgrades = statUpgrades[char.key] as boolean[];
                    const bonus = upgradeBonus(upgrades);
                    const notes = statNotes[char.key] || '';
                    const statName = t(`dh2.${char.key}`);
                    // У Влияния иконка заметок не расширяется: стопка «+/−»
                    // 40 px начинается сразу под заголовком, и зона 32 px
                    // перекрыла бы «+».
                    return (
                      <div
                        key={char.key}
                        data-testid={`stat-${char.key}`}
                        className="bg-background relative flex min-h-[60px] flex-col justify-between rounded-md border px-0.5 py-1 text-center"
                      >
                        {!hideNotes && (
                          <Popover>
                            <PopoverTrigger asChild>
                              <TinyIcon
                                variant={notes ? 'secondary' : 'ghost'}
                                aria-label={`${char.label} - ${t('common.notes')}`}
                                className="absolute top-0.5 right-0.5"
                                touch={char.key !== 'influence'}
                              >
                                <Info className="h-2.5 w-2.5" />
                              </TinyIcon>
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
                                onBlur={(e) =>
                                  changeStatNote(char.key, e.target.value)
                                }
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
                              <MicroButton
                                type="button"
                                variant="outline"
                                onClick={() => changeInfluence(1)}
                                aria-label={t('dh2.increaseInfluence')}
                                data-testid="influence-increase"
                              >
                                <Plus className="h-3 w-3" />
                              </MicroButton>
                              {editMode ? (
                                <Input
                                  type="number"
                                  value={val === 0 ? '' : val}
                                  onChange={(e) =>
                                    setStatsDraft((prev) => ({
                                      ...prev,
                                      stats: {
                                        ...prev.stats,
                                        [char.key]:
                                          parseInt(e.target.value, 10) || 0,
                                      },
                                    }))
                                  }
                                  aria-label={t('dh2.influence')}
                                  data-testid="influence-input"
                                  className="text-primary h-6 w-10 [appearance:textfield] px-1 text-center text-xs leading-tight font-bold max-md:h-10 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                />
                              ) : (
                                <div
                                  data-testid="influence-value"
                                  className="text-primary text-sm leading-tight font-bold"
                                >
                                  {val + bonus}
                                </div>
                              )}
                              <MicroButton
                                type="button"
                                variant="outline"
                                onClick={() => changeInfluence(-1)}
                                disabled={val <= 0}
                                aria-label={t('dh2.decreaseInfluence')}
                                data-testid="influence-decrease"
                              >
                                <Minus className="h-3 w-3" />
                              </MicroButton>
                            </div>
                          ) : (
                            <>
                              {editMode ? (
                                <Input
                                  aria-label={statName}
                                  type="number"
                                  value={val === 0 ? '' : val}
                                  onChange={(e) =>
                                    setStatsDraft((prev) => ({
                                      ...prev,
                                      stats: {
                                        ...prev.stats,
                                        [char.key]:
                                          parseInt(e.target.value, 10) || 0,
                                      },
                                    }))
                                  }
                                  className="text-primary h-6 w-10 [appearance:textfield] px-1 text-center text-xs leading-tight font-bold max-md:h-10 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                />
                              ) : (
                                <div className="text-primary text-sm leading-tight font-bold">
                                  {val + bonus}
                                </div>
                              )}
                              <div className="grid grid-cols-2 justify-items-center gap-1">
                                {upgrades.map((checked, upgradeIdx) => (
                                  <Checkbox
                                    aria-label={`${statName}: ${t('dh2.statUpgrades')} +${(upgradeIdx + 1) * STAT_UPGRADE_STEP}`}
                                    key={upgradeIdx}
                                    checked={checked}
                                    disabled={
                                      !checked &&
                                      upgradeIdx > 0 &&
                                      !upgrades[upgradeIdx - 1]
                                    }
                                    onCheckedChange={(c) =>
                                      handleInlineUpgradeChange(
                                        char.key,
                                        upgradeIdx,
                                        !!c,
                                      )
                                    }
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
                  notes={points.wounds.notes}
                  onNoteChange={(val) => updatePointNotes('wounds', val)}
                  isCompactView={isPhoneView}
                  hideNotes={hideNotes}
                >
                  <div className="flex items-center justify-center gap-1">
                    {editMode ? (
                      <>
                        <Input
                          type="number"
                          aria-label={`${t('dh2.wounds')}: ${t('common.current')}`}
                          value={points.wounds.current}
                          onChange={(e) =>
                            setPointField('wounds', 'current', e.target.value)
                          }
                          className="h-6 w-10 px-1 text-center text-xs max-md:h-10"
                        />
                        <span className="text-muted-foreground text-10px">
                          /
                        </span>
                        <Input
                          type="number"
                          aria-label={`${t('dh2.wounds')}: ${t('common.max')}`}
                          value={points.wounds.max}
                          onChange={(e) =>
                            setPointField('wounds', 'max', e.target.value)
                          }
                          className="h-6 w-10 px-1 text-center text-xs max-md:h-10"
                        />
                      </>
                    ) : (
                      // 40-пиксельные кнопки + значение и «/ max» влезают в
                      // карточку 412 px только с минимальным зазором.
                      <div className="flex items-center justify-center gap-0.5">
                        <MicroButton
                          variant="outline"
                          aria-label={`${t('dh2.wounds')}: ${t('common.decrease')}`}
                          onClick={() => handlePointChange('wounds', -1)}
                        >
                          <Minus className="h-3 w-3" />
                        </MicroButton>
                        <span className="min-w-[1.2rem] text-center text-sm font-bold">
                          {points.wounds.current}
                        </span>
                        <MicroButton
                          variant="outline"
                          aria-label={`${t('dh2.wounds')}: ${t('common.increase')}`}
                          onClick={() => handlePointChange('wounds', 1)}
                        >
                          <Plus className="h-3 w-3" />
                        </MicroButton>
                        <span className="text-muted-foreground text-10px mx-0.5">
                          /
                        </span>
                        <span className="text-sm">{points.wounds.max}</span>
                      </div>
                    )}
                  </div>
                </MetricBox>
                <MetricBox
                  title={t('dh2.fatePoints')}
                  notes={points.fatePoints.notes}
                  onNoteChange={(val) => updatePointNotes('fatePoints', val)}
                  isCompactView={isPhoneView}
                  hideNotes={hideNotes}
                >
                  <div className="flex items-center justify-center gap-1">
                    {editMode ? (
                      <>
                        <Input
                          type="number"
                          aria-label={`${t('dh2.fatePoints')}: ${t('common.current')}`}
                          value={points.fatePoints.current}
                          onChange={(e) =>
                            setPointField(
                              'fatePoints',
                              'current',
                              e.target.value,
                            )
                          }
                          className="h-6 w-10 px-1 text-center text-xs max-md:h-10"
                        />
                        <span className="text-muted-foreground text-10px">
                          /
                        </span>
                        <Input
                          type="number"
                          aria-label={`${t('dh2.fatePoints')}: ${t('common.max')}`}
                          value={points.fatePoints.max}
                          onChange={(e) =>
                            setPointField('fatePoints', 'max', e.target.value)
                          }
                          className="h-6 w-10 px-1 text-center text-xs max-md:h-10"
                        />
                      </>
                    ) : (
                      <div className="flex items-center justify-center gap-0.5">
                        <MicroButton
                          variant="outline"
                          aria-label={`${t('dh2.fatePoints')}: ${t('common.decrease')}`}
                          onClick={() => handlePointChange('fatePoints', -1)}
                        >
                          <Minus className="h-3 w-3" />
                        </MicroButton>
                        <span className="min-w-[1.2rem] text-center text-sm font-bold">
                          {points.fatePoints.current}
                        </span>
                        <MicroButton
                          variant="outline"
                          aria-label={`${t('dh2.fatePoints')}: ${t('common.increase')}`}
                          onClick={() => handlePointChange('fatePoints', 1)}
                        >
                          <Plus className="h-3 w-3" />
                        </MicroButton>
                        <span className="text-muted-foreground text-10px mx-0.5">
                          /
                        </span>
                        <span className="text-sm">{points.fatePoints.max}</span>
                      </div>
                    )}
                  </div>
                </MetricBox>
              </div>
              {/* ─── LANDMARK: COMPACT VIEW FATIGUE COUNTERS ─── */}
              {/* У 2-й редакции одно поле усталости — fatigue2nd. */}
              <MetricBox
                title={t('dh2.fatigue')}
                notes={points.fatigue.notes}
                onNoteChange={(val) => updatePointNotes('fatigue', val)}
                isCompactView={isPhoneView}
                hideNotes={hideNotes}
              >
                <div className="flex items-center justify-center gap-1">
                  {editMode ? (
                    <>
                      <Input
                        type="number"
                        aria-label={`${t('dh2.fatigue')}: ${t('common.current')}`}
                        value={points.fatigue.current}
                        onChange={(e) => setFatigueInput(e.target.value)}
                        className="h-6 w-10 px-1 text-center text-xs max-md:h-10"
                      />
                      <span className="text-muted-foreground text-10px">/</span>
                      <span className="text-sm">{fatigueMax}</span>
                    </>
                  ) : (
                    <div className="flex items-center justify-center gap-1">
                      <MicroButton
                        variant="outline"
                        aria-label={`${t('dh2.fatigue')}: ${t('common.decrease')}`}
                        onClick={() => handleFatigueChange(-1)}
                      >
                        <Minus className="h-3 w-3" />
                      </MicroButton>
                      <span className="min-w-[1.2rem] text-center text-sm font-bold">
                        {points.fatigue.current}
                      </span>
                      <MicroButton
                        variant="outline"
                        aria-label={`${t('dh2.fatigue')}: ${t('common.increase')}`}
                        onClick={() => handleFatigueChange(1)}
                      >
                        <Plus className="h-3 w-3" />
                      </MicroButton>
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
                  {criticalConditions.map((condition) => (
                    <div
                      key={condition.id}
                      className="bg-muted/50 flex items-center justify-between gap-2 rounded-md p-2"
                    >
                      {editMode ? (
                        <Input
                          value={condition.name}
                          placeholder={t('dh2.addCriticalCondition')}
                          aria-label={t('dh2.criticalConditions')}
                          onChange={(e) =>
                            setCriticalConditionName(
                              condition.id,
                              e.target.value,
                            )
                          }
                          className="flex-1"
                        />
                      ) : (
                        <span className="flex-1 text-sm break-words">
                          {condition.name}
                        </span>
                      )}
                      {editMode && (
                        <Button
                          size="icon-xs-touch"
                          variant="ghost"
                          className="text-destructive-soft-foreground hover:text-destructive-soft-foreground"
                          aria-label={
                            condition.name
                              ? `${t('common.delete')}: ${condition.name}`
                              : t('common.delete')
                          }
                          onClick={() => removeCriticalCondition(condition.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  ))}
                  {!readOnly && (
                    <Button
                      onClick={addCriticalCondition}
                      size="sm"
                      className="w-full"
                    >
                      <Plus className="mr-2 h-4 w-4" /> {t('common.add')}
                    </Button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1">
                <MetricBox
                  title={t('dh2.insanity')}
                  notes={points.insanity.notes}
                  onNoteChange={(val) => updatePointNotes('insanity', val)}
                  isCompactView={isPhoneView}
                  hideNotes={hideNotes}
                >
                  <div className="flex items-center justify-center">
                    {editMode ? (
                      <Input
                        type="number"
                        aria-label={t('dh2.insanity')}
                        value={points.insanity.total}
                        onChange={(e) =>
                          setSimpleInput('insanity', e.target.value)
                        }
                        className="h-7 w-14 text-center text-sm font-bold max-md:h-10"
                      />
                    ) : (
                      <PointsStepper
                        value={points.insanity.total}
                        onChange={(delta) =>
                          handlePointChange('insanityPoints', delta)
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
                  notes={points.corruption.notes}
                  onNoteChange={(val) => updatePointNotes('corruption', val)}
                  isCompactView={isPhoneView}
                  hideNotes={hideNotes}
                >
                  <div className="flex items-center justify-center">
                    {editMode ? (
                      <Input
                        type="number"
                        aria-label={t('dh2.corruption')}
                        value={points.corruption.total}
                        onChange={(e) =>
                          setSimpleInput('corruption', e.target.value)
                        }
                        className="h-7 w-14 text-center text-sm font-bold max-md:h-10"
                      />
                    ) : (
                      <PointsStepper
                        value={points.corruption.total}
                        onChange={(delta) =>
                          handlePointChange('corruptionPoints', delta)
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
                data-readonly-allow=""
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
                  data-readonly-allow=""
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
                      notes={points.wounds.notes}
                      onNoteChange={(val) => updatePointNotes('wounds', val)}
                      isCompactView={isPhoneView}
                      hideNotes={hideNotes}
                    >
                      <div className="flex h-full flex-col items-center justify-center text-center">
                        {editMode ? (
                          <div className="flex items-center justify-center gap-2">
                            <Input
                              type="number"
                              aria-label={`${t('dh2.wounds')}: ${t('common.current')}`}
                              value={points.wounds.current}
                              onChange={(e) =>
                                setPointField(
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
                              aria-label={`${t('dh2.wounds')}: ${t('common.max')}`}
                              value={points.wounds.max}
                              onChange={(e) =>
                                setPointField('wounds', 'max', e.target.value)
                              }
                              className="h-8 w-16 text-center text-lg font-bold"
                            />
                          </div>
                        ) : (
                          <div className="flex items-center justify-center gap-2">
                            <Button
                              size="icon-xs-touch"
                              variant="outline"
                              aria-label={`${t('dh2.wounds')}: ${t('common.decrease')}`}
                              onClick={() => handlePointChange('wounds', -1)}
                            >
                              <Minus className="h-4 w-4" />
                            </Button>
                            <p className="text-primary w-12 text-center text-2xl font-bold">
                              {points.wounds.current}
                            </p>
                            <Button
                              size="icon-xs-touch"
                              variant="outline"
                              aria-label={`${t('dh2.wounds')}: ${t('common.increase')}`}
                              onClick={() => handlePointChange('wounds', 1)}
                            >
                              <Plus className="h-4 w-4" />
                            </Button>
                            <p className="text-muted-foreground ml-2 text-xl font-medium">
                              / {points.wounds.max}
                            </p>
                          </div>
                        )}
                      </div>
                    </MetricBox>
                    <MetricBox
                      title={t('dh2.fatePoints')}
                      notes={points.fatePoints.notes}
                      onNoteChange={(val) =>
                        updatePointNotes('fatePoints', val)
                      }
                      isCompactView={isPhoneView}
                      hideNotes={hideNotes}
                    >
                      <div className="flex h-full flex-col items-center justify-center text-center">
                        {editMode ? (
                          <div className="flex items-center justify-center gap-2">
                            <Input
                              type="number"
                              aria-label={`${t('dh2.fatePoints')}: ${t('common.current')}`}
                              value={points.fatePoints.current}
                              onChange={(e) =>
                                setPointField(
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
                              aria-label={`${t('dh2.fatePoints')}: ${t('common.max')}`}
                              value={points.fatePoints.max}
                              onChange={(e) =>
                                setPointField(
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
                              size="icon-xs-touch"
                              variant="outline"
                              aria-label={`${t('dh2.fatePoints')}: ${t('common.decrease')}`}
                              onClick={() =>
                                handlePointChange('fatePoints', -1)
                              }
                            >
                              <Minus className="h-4 w-4" />
                            </Button>
                            <p className="text-primary w-12 text-center text-2xl font-bold">
                              {points.fatePoints.current}
                            </p>
                            <Button
                              size="icon-xs-touch"
                              variant="outline"
                              aria-label={`${t('dh2.fatePoints')}: ${t('common.increase')}`}
                              onClick={() => handlePointChange('fatePoints', 1)}
                            >
                              <Plus className="h-4 w-4" />
                            </Button>
                            <p className="text-muted-foreground ml-2 text-xl font-medium">
                              / {points.fatePoints.max}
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
                            notes={points.fatigue.notes}
                            onNoteChange={(val) =>
                              updatePointNotes('fatigue', val)
                            }
                            isCompactView={isPhoneView}
                            hideNotes={hideNotes}
                          >
                            <div className="flex h-full flex-col items-center justify-center text-center">
                              {editMode ? (
                                <div className="flex items-center justify-center gap-2">
                                  <Input
                                    type="number"
                                    aria-label={`${t('dh2.fatigue')}: ${t('common.current')}`}
                                    value={points.fatigue.current}
                                    onChange={(e) =>
                                      setFatigueInput(e.target.value)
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
                                    size="icon-xs-touch"
                                    variant="outline"
                                    aria-label={`${t('dh2.fatigue')}: ${t('common.decrease')}`}
                                    onClick={() => handleFatigueChange(-1)}
                                  >
                                    <Minus className="h-4 w-4" />
                                  </Button>
                                  <p className="text-primary w-12 text-center text-2xl font-bold">
                                    {points.fatigue.current}
                                  </p>
                                  <Button
                                    size="icon-xs-touch"
                                    variant="outline"
                                    aria-label={`${t('dh2.fatigue')}: ${t('common.increase')}`}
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
                          {criticalConditions.map((condition) => (
                            <div
                              key={condition.id}
                              className="bg-muted/50 flex items-center justify-between gap-2 rounded-md p-2"
                            >
                              {editMode ? (
                                <Input
                                  value={condition.name}
                                  placeholder={t('dh2.addCriticalCondition')}
                                  aria-label={t('dh2.criticalConditions')}
                                  onChange={(e) =>
                                    setCriticalConditionName(
                                      condition.id,
                                      e.target.value,
                                    )
                                  }
                                  className="flex-1"
                                />
                              ) : (
                                <span className="flex-1 text-sm break-words">
                                  {condition.name}
                                </span>
                              )}
                              {editMode && (
                                <Button
                                  size="icon-xs-touch"
                                  variant="ghost"
                                  className="text-destructive-soft-foreground hover:text-destructive-soft-foreground"
                                  aria-label={
                                    condition.name
                                      ? `${t('common.delete')}: ${condition.name}`
                                      : t('common.delete')
                                  }
                                  onClick={() =>
                                    removeCriticalCondition(condition.id)
                                  }
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              )}
                            </div>
                          ))}
                          {!readOnly && (
                            <Button
                              onClick={addCriticalCondition}
                              size="sm"
                              className="w-full"
                            >
                              <Plus className="mr-2 h-4 w-4" />{' '}
                              {t('common.add')}
                            </Button>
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
                        const stats = statsDraft.stats;
                        const statUpgrades = statsDraft.statUpgrades;
                        const statNotes = statsDraft.statNotes;
                        const val = stats[char.key] || 0;
                        const upgrades = statUpgrades[char.key] as boolean[];
                        const bonus = upgradeBonus(upgrades);
                        const notes = statNotes[char.key] || '';
                        const statName = t(`dh2.${char.key}`);
                        return (
                          <div
                            key={char.key}
                            data-testid={`stat-${char.key}`}
                            className="bg-background relative flex min-h-[60px] flex-col justify-between rounded-md border px-0.5 py-1 text-center"
                          >
                            {!hideNotes && (
                              <Popover>
                                <PopoverTrigger asChild>
                                  <TinyIcon
                                    variant={notes ? 'secondary' : 'ghost'}
                                    aria-label={`${char.label} - ${t('common.notes')}`}
                                    className="absolute top-0.5 right-0.5"
                                  >
                                    <Info className="h-2.5 w-2.5" />
                                  </TinyIcon>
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
                                    onBlur={(e) =>
                                      changeStatNote(char.key, e.target.value)
                                    }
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
                                  <MicroButton
                                    type="button"
                                    variant="outline"
                                    onClick={() => changeInfluence(-1)}
                                    disabled={val <= 0}
                                    aria-label={t('dh2.decreaseInfluence')}
                                    data-testid="influence-decrease"
                                  >
                                    <Minus className="h-3 w-3" />
                                  </MicroButton>
                                  {editMode ? (
                                    <Input
                                      type="number"
                                      value={val === 0 ? '' : val}
                                      onChange={(e) =>
                                        setStatsDraft((prev) => ({
                                          ...prev,
                                          stats: {
                                            ...prev.stats,
                                            [char.key]:
                                              parseInt(e.target.value, 10) || 0,
                                          },
                                        }))
                                      }
                                      aria-label={t('dh2.influence')}
                                      data-testid="influence-input"
                                      className="text-primary h-6 w-10 [appearance:textfield] px-1 text-center text-xs leading-tight font-bold max-md:h-10 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                    />
                                  ) : (
                                    <div
                                      data-testid="influence-value"
                                      className="text-primary text-sm leading-tight font-bold"
                                    >
                                      {val + bonus}
                                    </div>
                                  )}
                                  <MicroButton
                                    type="button"
                                    variant="outline"
                                    onClick={() => changeInfluence(1)}
                                    aria-label={t('dh2.increaseInfluence')}
                                    data-testid="influence-increase"
                                  >
                                    <Plus className="h-3 w-3" />
                                  </MicroButton>
                                </div>
                              ) : (
                                <>
                                  {editMode ? (
                                    <Input
                                      aria-label={statName}
                                      type="number"
                                      value={val === 0 ? '' : val}
                                      onChange={(e) =>
                                        setStatsDraft((prev) => ({
                                          ...prev,
                                          stats: {
                                            ...prev.stats,
                                            [char.key]:
                                              parseInt(e.target.value, 10) || 0,
                                          },
                                        }))
                                      }
                                      className="text-primary h-6 w-10 [appearance:textfield] px-1 text-center text-xs leading-tight font-bold max-md:h-10 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                    />
                                  ) : (
                                    <div className="text-primary text-sm leading-tight font-bold">
                                      {val + bonus}
                                    </div>
                                  )}
                                  <div className="grid grid-cols-2 justify-items-center gap-1">
                                    {upgrades.map((checked, upgradeIdx) => (
                                      <Checkbox
                                        aria-label={`${statName}: ${t('dh2.statUpgrades')} +${(upgradeIdx + 1) * STAT_UPGRADE_STEP}`}
                                        key={upgradeIdx}
                                        checked={checked}
                                        disabled={
                                          !checked &&
                                          upgradeIdx > 0 &&
                                          !upgrades[upgradeIdx - 1]
                                        }
                                        onCheckedChange={(c) =>
                                          handleInlineUpgradeChange(
                                            char.key,
                                            upgradeIdx,
                                            !!c,
                                          )
                                        }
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
                data-readonly-allow=""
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
                  data-readonly-allow=""
                  className="shrink-0"
                >
                  <ChevronRight className="h-5 w-5" />
                </Button>
              </CardHeader>
              <CardContent className="space-y-8 pt-0">
                <EquipmentInventorySection
                  character={character}
                  isCompactView={isPhoneView}
                  isPhoneView={isPhoneView}
                  activeCompactSection={activeCompactSection}
                />
                <div className="grid grid-cols-2 gap-4">
                  <MetricBox
                    title={t('dh2.insanity')}
                    notes={points.insanity.notes}
                    onNoteChange={(val) => updatePointNotes('insanity', val)}
                    isCompactView={isPhoneView}
                    hideNotes={hideNotes}
                  >
                    {' '}
                    <div className="flex h-full items-center justify-center">
                      {editMode ? (
                        <Input
                          type="number"
                          aria-label={t('dh2.insanity')}
                          value={points.insanity.total}
                          onChange={(e) =>
                            setSimpleInput('insanity', e.target.value)
                          }
                          className="h-7 w-14 text-center text-sm font-bold max-md:h-10"
                        />
                      ) : (
                        <PointsStepper
                          value={points.insanity.total}
                          onChange={(delta) =>
                            handlePointChange('insanityPoints', delta)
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
                    notes={points.corruption.notes}
                    onNoteChange={(val) => updatePointNotes('corruption', val)}
                    isCompactView={isPhoneView}
                    hideNotes={hideNotes}
                  >
                    {' '}
                    <div className="flex h-full items-center justify-center">
                      {editMode ? (
                        <Input
                          type="number"
                          aria-label={t('dh2.corruption')}
                          value={points.corruption.total}
                          onChange={(e) =>
                            setSimpleInput('corruption', e.target.value)
                          }
                          className="h-7 w-14 text-center text-sm font-bold max-md:h-10"
                        />
                      ) : (
                        <PointsStepper
                          value={points.corruption.total}
                          onChange={(delta) =>
                            handlePointChange('corruptionPoints', delta)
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
