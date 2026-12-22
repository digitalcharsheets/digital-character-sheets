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
import {
  EMPTY_STAT_UPGRADE,
  pickAllowedStats,
  statRecord,
  type DarkHeresyStatKey,
} from './stats';
import type {
  DH1Character as Character,
  DarkHeresyStatUpgrade,
  DH1Character,
} from './types';

/** Шаг «−/+» для Безумия и Порчи: значение меняется сразу, ниже нуля не уходит. */
const PointsStepper = ({
  value,
  onChange,
  decreaseLabel,
  increaseLabel,
  testId,
  size,
  readOnly = false,
}: {
  value: number;
  onChange: (delta: number) => void;
  decreaseLabel: string;
  increaseLabel: string;
  testId: string;
  size: 'sm' | 'lg';
  /** Гостю шаги не показываем: он только читает значение. */
  readOnly?: boolean;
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
  if (readOnly) {
    return <span className={valueClass}>{value}</span>;
  }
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

/** Стабильные пустые значения: `source` черновиков не должен меняться по ссылке. */
const NO_CRITICAL_CONDITIONS: NonNullable<DH1Character['criticalConditions']> =
  [];

/** Одинаковые ли элементы по ссылкам — признак того, что патч ничего не меняет. */
function sameRefs<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

type PointsValue = { current: number; max: number; notes: string };
type SimplePointsValue = { total: number; notes: string };
type CharacteristicDraft = {
  stats: Record<DarkHeresyStatKey, number>;
  statUpgrades: Record<DarkHeresyStatKey, DarkHeresyStatUpgrade>;
  statNotes: Record<DarkHeresyStatKey, string>;
};

type SheetPointsDraft = {
  wounds: PointsValue;
  fatePoints: PointsValue;
  fatigue: { current: number; notes: string };
  insanity: SimplePointsValue;
  corruption: SimplePointsValue;
};

/**
 * Нормализация очков из листа: старые файлы могли не иметь заметок или
 * части полей, а черновик должен получить предсказуемую форму.
 */
function toPointsValue(value: unknown): PointsValue {
  const source = (value ?? {}) as {
    current?: unknown;
    max?: unknown;
    notes?: unknown;
  };
  return {
    current: typeof source.current === 'number' ? source.current : 0,
    max: typeof source.max === 'number' ? source.max : 0,
    notes: typeof source.notes === 'string' ? source.notes : '',
  };
}

function toSimpleValue(value: unknown): SimplePointsValue {
  const source = (value ?? {}) as { total?: unknown; notes?: unknown };
  return {
    total: typeof source.total === 'number' ? source.total : 0,
    notes: typeof source.notes === 'string' ? source.notes : '',
  };
}

function toFatigueValue(value: unknown): { current: number; notes: string } {
  const source = (value ?? {}) as { current?: unknown; notes?: unknown };
  return {
    current: Math.max(0, Number(source.current) || 0),
    notes: typeof source.notes === 'string' ? source.notes : '',
  };
}

/** Снять/поставить ступень апгрейда, погасив все последующие. */
function applyUpgrade(
  upgrades: Record<DarkHeresyStatKey, DarkHeresyStatUpgrade>,
  statKey: DarkHeresyStatKey,
  index: number,
  isChecked: boolean,
): Record<DarkHeresyStatKey, DarkHeresyStatUpgrade> {
  const next = { ...upgrades };
  const specific = [...(next[statKey] || [false, false, false, false])];
  specific[index] = isChecked;
  if (!isChecked) {
    for (let i = index + 1; i < specific.length; i++) specific[i] = false;
  }
  next[statKey] = specific as DarkHeresyStatUpgrade;
  return next;
}

export const Dh1Sheet = React.forwardRef<
  any,
  {
    character: DH1Character;
    isCompactView: boolean;
    isPhoneView: boolean;
    activeCompactSection: string;
  }
>(({ character, isCompactView, isPhoneView, activeCompactSection }, ref) => {
  const {
    updateCharacter,
    editMode,
    setEditMode,
    readOnly,
    hideNotes,
    isTabletScreen,
  } = useCharacterContext();
  const saveRegistry = useSheetSaveRegistry();
  const { t } = useTranslation();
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
  // Обязательные поля для фиксации: мир и карьера.
  const missingCreationFields = creationReview
    ? [
        !isFieldFilled(character.homeWorld) ? t('dh1.homeWorld') : null,
        !isFieldFilled(character.careerPath) ? t('dh1.careerPath') : null,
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

  // ─── LANDMARK: DH1 INLINE CHARACTERISTICS DRAFT ───
  // Телефон и планшет рисуют характеристики прямо в листе, десктоп — через
  // CharacteristicsSection; одновременно эти ветки не рендерятся, поэтому
  // черновики не пересекаются. Девять характеристик 1e; при сохранении
  // остаются только ключи редакции, поэтому influence из старого файла в
  // данные не возвращается.
  const inlineStatsSource = React.useMemo<CharacteristicDraft>(
    () => ({
      stats: statRecord<number>(character, 'stats', 0),
      statUpgrades: statRecord<DarkHeresyStatUpgrade>(
        character,
        'statUpgrades',
        EMPTY_STAT_UPGRADE,
      ),
      statNotes: statRecord<string>(character, 'statNotes', ''),
    }),
    // `statRecord` читает весь снимок листа; пересборка на его смену дешевле,
    // чем риск рассинхрона с внешним обновлением.
    [character],
  );

  const inlineStatsDraft = useSectionDraft<CharacteristicDraft>({
    source: inlineStatsSource,
    syncKey: character.id,
    save: (value) => {
      const patch: Partial<DH1Character> = {};
      if (value.stats !== inlineStatsSource.stats) {
        patch.stats = pickAllowedStats(value.stats) as Character['stats'];
      }
      if (value.statUpgrades !== inlineStatsSource.statUpgrades) {
        patch.statUpgrades = pickAllowedStats(
          value.statUpgrades,
        ) as Character['statUpgrades'];
      }
      if (value.statNotes !== inlineStatsSource.statNotes) {
        patch.statNotes = pickAllowedStats(
          value.statNotes,
        ) as Character['statNotes'];
      }
      if (Object.keys(patch).length === 0) return;
      updateCharacter(character.id, patch);
    },
  });
  const inlineStats = inlineStatsDraft.draft;

  /** Быстрое действие характеристик: в просмотре сразу, в правке в черновик. */
  const patchInlineStats = (
    updater: (prev: CharacteristicDraft) => CharacteristicDraft,
  ) => {
    if (readOnly) return;
    inlineStatsDraft.setDraft(updater);
    if (!editMode) inlineStatsDraft.flush();
  };

  const setInlineStatValue = (key: DarkHeresyStatKey, raw: string) => {
    patchInlineStats((prev) => ({
      ...prev,
      stats: { ...prev.stats, [key]: parseInt(raw, 10) || 0 },
    }));
  };

  const toggleInlineUpgrade = (
    key: DarkHeresyStatKey,
    index: number,
    checked: boolean,
  ) => {
    patchInlineStats((prev) => ({
      ...prev,
      statUpgrades: applyUpgrade(prev.statUpgrades, key, index, checked),
    }));
  };

  const setInlineStatNote = (key: DarkHeresyStatKey, note: string) => {
    patchInlineStats((prev) => ({
      ...prev,
      statNotes: { ...prev.statNotes, [key]: note },
    }));
  };

  // ─── LANDMARK: DH1 POINTS DRAFT ───
  // Очки (раны, судьба, усталость, безумие, порча) — один объектный
  // черновик: правка любого значения и заметки уходит одним патчем.
  const pointsSource = React.useMemo<SheetPointsDraft>(
    () => ({
      wounds: toPointsValue(character.wounds),
      fatePoints: toPointsValue(character.fatePoints),
      fatigue: toFatigueValue(character.fatigue1st),
      insanity: toSimpleValue(character.insanityPoints),
      corruption: toSimpleValue(character.corruptionPoints),
    }),
    [
      character.wounds,
      character.fatePoints,
      character.fatigue1st,
      character.insanityPoints,
      character.corruptionPoints,
    ],
  );

  const pointsDraft = useSectionDraft<SheetPointsDraft>({
    source: pointsSource,
    syncKey: character.id,
    save: (value) => {
      const patch: Partial<DH1Character> = {};
      if (value.wounds !== pointsSource.wounds) {
        patch.wounds = {
          ...value.wounds,
          current: clampWoundPoints(value.wounds.current, value.wounds.max),
        };
      }
      if (value.fatePoints !== pointsSource.fatePoints) {
        patch.fatePoints = {
          ...value.fatePoints,
          current: clampResourcePoints(
            value.fatePoints.current,
            value.fatePoints.max,
          ),
        };
      }
      if (value.fatigue !== pointsSource.fatigue) {
        const fatigue: NonNullable<DH1Character['fatigue1st']> = {
          current: Math.max(0, value.fatigue.current),
        };
        // Заметку пишем, только если она есть или была: иначе не добавляем
        // пустое поле в файл, где его не было.
        if (
          character.fatigue1st?.notes !== undefined ||
          value.fatigue.notes !== ''
        ) {
          fatigue.notes = value.fatigue.notes;
        }
        patch.fatigue1st = fatigue;
      }
      if (value.insanity !== pointsSource.insanity) {
        patch.insanityPoints = {
          ...value.insanity,
          total: Math.min(100, Math.max(0, value.insanity.total)),
        };
      }
      if (value.corruption !== pointsSource.corruption) {
        patch.corruptionPoints = {
          ...value.corruption,
          total: Math.min(100, Math.max(0, value.corruption.total)),
        };
      }
      if (Object.keys(patch).length === 0) return;
      updateCharacter(character.id, patch);
    },
  });
  const points = pointsDraft.draft;

  const patchPoints = (
    updater: (prev: SheetPointsDraft) => SheetPointsDraft,
  ) => {
    if (readOnly) return;
    pointsDraft.setDraft(updater);
    if (!editMode) pointsDraft.flush();
  };

  const handlePointChange = (
    pointType: 'wounds' | 'fatePoints' | 'insanityPoints' | 'corruptionPoints',
    delta: number,
  ) => {
    if (pointType === 'wounds' || pointType === 'fatePoints') {
      patchPoints((prev) => {
        const current = prev[pointType];
        const newVal = current.current + delta;
        return {
          ...prev,
          [pointType]: {
            ...current,
            current:
              pointType === 'wounds'
                ? clampWoundPoints(newVal, current.max)
                : clampResourcePoints(newVal, current.max),
          },
        };
      });
      return;
    }
    const key = pointType === 'insanityPoints' ? 'insanity' : 'corruption';
    patchPoints((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        total: Math.min(100, Math.max(0, prev[key].total + delta)),
      },
    }));
  };

  /** Безумие и Порча меняются сразу на 1, не ниже нуля. */
  const changeSimplePoints = (
    field: 'insanityPoints' | 'corruptionPoints',
    delta: number,
  ) => {
    handlePointChange(field, delta);
  };

  const handleNestedPointsChange = (
    pointType: 'wounds' | 'fatePoints',
    field: 'current' | 'max',
    value: string,
  ) => {
    patchPoints((prev) => ({
      ...prev,
      [pointType]: { ...prev[pointType], [field]: parseInt(value, 10) || 0 },
    }));
  };

  const setSimplePointValue = (key: 'insanity' | 'corruption', raw: string) => {
    patchPoints((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        total: Math.max(0, Math.min(100, parseInt(raw, 10) || 0)),
      },
    }));
  };

  const setPointNotes = (key: keyof SheetPointsDraft, value: string) => {
    patchPoints((prev) => ({
      ...prev,
      [key]: { ...prev[key], notes: value },
    }));
  };

  // ─── LANDMARK: DH1 CRITICAL CONDITIONS DRAFT ───
  const criticalSource = character.criticalConditions ?? NO_CRITICAL_CONDITIONS;
  const criticalDraft = useSectionDraft<
    NonNullable<DH1Character['criticalConditions']>
  >({
    source: criticalSource,
    syncKey: character.id,
    save: (value) => {
      const next = value.filter((condition) => condition.name.trim() !== '');
      if (sameRefs(next, criticalSource)) return;
      updateCharacter(character.id, { criticalConditions: next });
    },
  });
  const criticalConditions = criticalDraft.draft;

  const patchCriticalConditions = (
    updater: (
      prev: NonNullable<DH1Character['criticalConditions']>,
    ) => NonNullable<DH1Character['criticalConditions']>,
  ) => {
    if (readOnly) return;
    criticalDraft.setDraft(updater);
    if (!editMode) criticalDraft.flush();
  };

  /**
   * Add критического состояния: в просмотре кнопка включает правку и кладёт
   * в черновик пустую строку; имя вводится уже в строке, пустое не сохранится.
   */
  const addCriticalCondition = () => {
    if (readOnly) return;
    if (!editMode) setEditMode(true);
    patchCriticalConditions((prev) => [
      ...prev,
      { id: `new-cc-${Date.now()}`, name: '', notes: '' },
    ]);
    // Пустую строку save отфильтрует и сразу очистит dirty; reset уберёт её
    // при выходе, поэтому быстрый «Готово» не поднимет диалог.
    criticalDraft.flush();
  };

  const setCriticalConditionName = (id: string, name: string) => {
    patchCriticalConditions((prev) =>
      prev.map((condition) =>
        condition.id === id ? { ...condition, name } : condition,
      ),
    );
  };

  const removeCriticalCondition = (id: string) => {
    patchCriticalConditions((prev) =>
      prev.filter((condition) => condition.id !== id),
    );
  };

  React.useImperativeHandle(ref, () => ({
    saveAll: () => saveRegistry.saveAll(),
  }));

  // ─── LANDMARK: FATIGUE & CRITICAL CONDITIONS LOGIC (EXISTING) ───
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
  // У 1-й редакции ровно одно поле усталости.
  const fatigue = points.fatigue;
  const fatigueMax = Math.max(0, getStatMod(effectiveToughness));
  const handleFatigueChange = (delta: number) => {
    patchPoints((prev) => ({
      ...prev,
      fatigue: {
        ...prev.fatigue,
        current: Math.max(
          0,
          Math.min(prev.fatigue.current + delta, fatigueMax),
        ),
      },
    }));
  };
  const setFatigueValue = (raw: string) => {
    patchPoints((prev) => ({
      ...prev,
      fatigue: {
        ...prev.fatigue,
        current: Math.max(0, Math.min(parseInt(raw, 10) || 0, fatigueMax)),
      },
    }));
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
                      label: t('dh1.weaponSkillAbbr'),
                    },
                    {
                      key: 'ballisticSkill' as const,
                      label: t('dh1.ballisticSkillAbbr'),
                    },
                    { key: 'strength' as const, label: t('dh1.strengthAbbr') },
                    {
                      key: 'toughness' as const,
                      label: t('dh1.toughnessAbbr'),
                    },
                    { key: 'agility' as const, label: t('dh1.agilityAbbr') },
                    {
                      key: 'intelligence' as const,
                      label: t('dh1.intelligenceAbbr'),
                    },
                    {
                      key: 'perception' as const,
                      label: t('dh1.perceptionAbbr'),
                    },
                    {
                      key: 'willpower' as const,
                      label: t('dh1.willpowerAbbr'),
                    },
                    {
                      key: 'fellowship' as const,
                      label: t('dh1.fellowshipAbbr'),
                    },
                  ] as const
                ).map((char) => {
                  const val = inlineStats.stats[char.key] || 0;
                  const upgrades = (inlineStats.statUpgrades[char.key] ||
                    EMPTY_STAT_UPGRADE) as boolean[];
                  const bonus = upgradeBonus(upgrades);
                  const notes = inlineStats.statNotes[char.key] || '';
                  const statName = t(`dh1.${char.key}`);
                  return (
                    <div
                      key={char.key}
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
                                setInlineStatNote(char.key, e.target.value)
                              }
                              placeholder={t(
                                'dh1.addNotesCharacteristicPlaceholder',
                              )}
                              className="min-h-[80px] text-xs"
                            />
                          </PopoverContent>
                        </Popover>
                      )}
                      <div className="text-muted-foreground text-8px mt-1 font-semibold uppercase">
                        {char.label}
                      </div>
                      <div className="mt-1 mb-1 flex flex-col items-center justify-center gap-1">
                        {editMode ? (
                          <Input
                            type="number"
                            aria-label={statName}
                            value={val === 0 ? '' : val}
                            onChange={(e) =>
                              setInlineStatValue(char.key, e.target.value)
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
                              key={upgradeIdx}
                              aria-label={`${statName}: ${t('dh1.statUpgrades')} +${(upgradeIdx + 1) * STAT_UPGRADE_STEP}`}
                              checked={checked}
                              disabled={
                                readOnly ||
                                (!checked &&
                                  upgradeIdx > 0 &&
                                  !upgrades[upgradeIdx - 1])
                              }
                              onCheckedChange={(c) =>
                                toggleInlineUpgrade(char.key, upgradeIdx, !!c)
                              }
                              dot
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="mt-1 space-y-1 px-1 md:col-span-2">
              <div className="grid grid-cols-2 gap-1">
                <MetricBox
                  title={t('dh1.wounds')}
                  notes={points.wounds.notes}
                  onNoteChange={(val) => setPointNotes('wounds', val)}
                  isCompactView={isPhoneView}
                  hideNotes={hideNotes}
                >
                  <div className="flex items-center justify-center gap-1">
                    {editMode ? (
                      <>
                        <Input
                          type="number"
                          aria-label={`${t('dh1.wounds')}: ${t('common.current')}`}
                          value={points.wounds.current}
                          onChange={(e) =>
                            handleNestedPointsChange(
                              'wounds',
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
                          aria-label={`${t('dh1.wounds')}: ${t('common.max')}`}
                          value={points.wounds.max}
                          onChange={(e) =>
                            handleNestedPointsChange(
                              'wounds',
                              'max',
                              e.target.value,
                            )
                          }
                          className="h-6 w-10 px-1 text-center text-xs max-md:h-10"
                        />
                      </>
                    ) : (
                      // 40-пиксельные кнопки + значение и «/ max» влезают в
                      // карточку 412 px только с минимальным зазором.
                      <div className="flex items-center justify-center gap-0.5">
                        {!readOnly && (
                          <MicroButton
                            variant="outline"
                            aria-label={`${t('dh1.wounds')}: ${t('common.decrease')}`}
                            onClick={() => handlePointChange('wounds', -1)}
                          >
                            <Minus className="h-3 w-3" />
                          </MicroButton>
                        )}
                        <span className="min-w-[1.2rem] text-center text-sm font-bold">
                          {points.wounds.current}
                        </span>
                        {!readOnly && (
                          <MicroButton
                            variant="outline"
                            aria-label={`${t('dh1.wounds')}: ${t('common.increase')}`}
                            onClick={() => handlePointChange('wounds', 1)}
                          >
                            <Plus className="h-3 w-3" />
                          </MicroButton>
                        )}
                        <span className="text-muted-foreground text-10px mx-0.5">
                          /
                        </span>
                        <span className="text-sm">{points.wounds.max}</span>
                      </div>
                    )}
                  </div>
                </MetricBox>
                <MetricBox
                  title={t('dh1.fatePoints')}
                  notes={points.fatePoints.notes}
                  onNoteChange={(val) => setPointNotes('fatePoints', val)}
                  isCompactView={isPhoneView}
                  hideNotes={hideNotes}
                >
                  <div className="flex items-center justify-center gap-1">
                    {editMode ? (
                      <>
                        <Input
                          type="number"
                          aria-label={`${t('dh1.fatePoints')}: ${t('common.current')}`}
                          value={points.fatePoints.current}
                          onChange={(e) =>
                            handleNestedPointsChange(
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
                          aria-label={`${t('dh1.fatePoints')}: ${t('common.max')}`}
                          value={points.fatePoints.max}
                          onChange={(e) =>
                            handleNestedPointsChange(
                              'fatePoints',
                              'max',
                              e.target.value,
                            )
                          }
                          className="h-6 w-10 px-1 text-center text-xs max-md:h-10"
                        />
                      </>
                    ) : (
                      <div className="flex items-center justify-center gap-0.5">
                        {!readOnly && (
                          <MicroButton
                            variant="outline"
                            aria-label={`${t('dh1.fatePoints')}: ${t('common.decrease')}`}
                            onClick={() => handlePointChange('fatePoints', -1)}
                          >
                            <Minus className="h-3 w-3" />
                          </MicroButton>
                        )}
                        <span className="min-w-[1.2rem] text-center text-sm font-bold">
                          {points.fatePoints.current}
                        </span>
                        {!readOnly && (
                          <MicroButton
                            variant="outline"
                            aria-label={`${t('dh1.fatePoints')}: ${t('common.increase')}`}
                            onClick={() => handlePointChange('fatePoints', 1)}
                          >
                            <Plus className="h-3 w-3" />
                          </MicroButton>
                        )}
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
              {/* У 1-й редакции одно поле усталости — fatigue1st. */}
              <MetricBox
                title={t('dh1.fatigue')}
                notes={fatigue.notes}
                onNoteChange={(val) => setPointNotes('fatigue', val)}
                isCompactView={isPhoneView}
                hideNotes={hideNotes}
              >
                <div className="flex items-center justify-center gap-1">
                  {editMode ? (
                    <>
                      <Input
                        type="number"
                        aria-label={`${t('dh1.fatigue')}: ${t('common.current')}`}
                        value={fatigue.current}
                        onChange={(e) => setFatigueValue(e.target.value)}
                        className="h-6 w-10 px-1 text-center text-xs max-md:h-10"
                      />
                      <span className="text-muted-foreground text-10px">/</span>
                      <span className="text-sm">{fatigueMax}</span>
                    </>
                  ) : (
                    <div className="flex items-center justify-center gap-1">
                      {!readOnly && (
                        <MicroButton
                          variant="outline"
                          aria-label={`${t('dh1.fatigue')}: ${t('common.decrease')}`}
                          onClick={() => handleFatigueChange(-1)}
                        >
                          <Minus className="h-3 w-3" />
                        </MicroButton>
                      )}
                      <span className="min-w-[1.2rem] text-center text-sm font-bold">
                        {fatigue.current ?? 0}
                      </span>
                      {!readOnly && (
                        <MicroButton
                          variant="outline"
                          aria-label={`${t('dh1.fatigue')}: ${t('common.increase')}`}
                          onClick={() => handleFatigueChange(1)}
                        >
                          <Plus className="h-3 w-3" />
                        </MicroButton>
                      )}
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
                  {t('dh1.criticalConditions')}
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
                          aria-label={`${t('dh1.criticalConditions')}: ${t('dh1.condition')}`}
                          placeholder={t('dh1.addCriticalCondition')}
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
                          aria-label={t('common.delete')}
                          onClick={() => removeCriticalCondition(condition.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  ))}
                  {!readOnly && (
                    <div className="flex gap-2 pt-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={addCriticalCondition}
                        aria-label={t('dh1.addCriticalCondition')}
                      >
                        <Plus className="mr-2 h-4 w-4" /> {t('common.add')}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1">
                <MetricBox
                  title={t('dh1.insanity')}
                  notes={points.insanity.notes}
                  onNoteChange={(val) => setPointNotes('insanity', val)}
                  isCompactView={isPhoneView}
                  hideNotes={hideNotes}
                >
                  <div className="flex items-center justify-center">
                    {editMode ? (
                      <Input
                        type="number"
                        aria-label={t('dh1.insanity')}
                        value={points.insanity.total}
                        onChange={(e) =>
                          setSimplePointValue('insanity', e.target.value)
                        }
                        className="h-7 w-14 text-center text-sm font-bold max-md:h-10"
                      />
                    ) : (
                      <PointsStepper
                        value={points.insanity.total}
                        onChange={(delta) =>
                          changeSimplePoints('insanityPoints', delta)
                        }
                        decreaseLabel={t('dh1.decreaseInsanity')}
                        increaseLabel={t('dh1.increaseInsanity')}
                        testId="insanity-points"
                        size="sm"
                        readOnly={readOnly}
                      />
                    )}
                  </div>
                </MetricBox>
                <MetricBox
                  title={t('dh1.corruption')}
                  notes={points.corruption.notes}
                  onNoteChange={(val) => setPointNotes('corruption', val)}
                  isCompactView={isPhoneView}
                  hideNotes={hideNotes}
                >
                  <div className="flex items-center justify-center">
                    {editMode ? (
                      <Input
                        type="number"
                        aria-label={t('dh1.corruption')}
                        value={points.corruption.total}
                        onChange={(e) =>
                          setSimplePointValue('corruption', e.target.value)
                        }
                        className="h-7 w-14 text-center text-sm font-bold max-md:h-10"
                      />
                    ) : (
                      <PointsStepper
                        value={points.corruption.total}
                        onChange={(delta) =>
                          changeSimplePoints('corruptionPoints', delta)
                        }
                        decreaseLabel={t('dh1.decreaseCorruption')}
                        increaseLabel={t('dh1.increaseCorruption')}
                        testId="corruption-points"
                        size="sm"
                        readOnly={readOnly}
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
                        {t('dh1.halfMove')}
                      </div>
                      <div className="text-xs font-bold">
                        {formatMovementValue(movement.walkHalf)}
                      </div>
                    </div>
                    <div className="bg-background/50 rounded border p-1 text-center">
                      <div className="text-muted-foreground text-8px uppercase">
                        {t('dh1.moveFull')}
                      </div>
                      <div className="text-xs font-bold">
                        {formatMovementValue(movement.walkFull)}
                      </div>
                    </div>
                    <div className="bg-background/50 rounded border p-1 text-center">
                      <div className="text-muted-foreground text-8px uppercase">
                        {t('dh1.charge')}
                      </div>
                      <div className="text-xs font-bold">
                        {formatMovementValue(movement.charge)}
                      </div>
                    </div>
                    <div className="bg-background/50 rounded border p-1 text-center">
                      <div className="text-muted-foreground text-8px uppercase">
                        {t('dh1.run')}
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
            creationReview={creationReview}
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
                  {t('common.skills')}, {t('dh1.talentsAndTraits')},{' '}
                  {t('dh1.wounds')} &amp; {t('dh1.fate')}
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
                  aria-label={t('dh1.collapsePanel')}
                  data-testid="collapse-skills-panel"
                  data-readonly-allow=""
                  className={cn('shrink-0', isPhoneView && 'hidden')}
                >
                  <ChevronLeft className="h-5 w-5" />
                </Button>
                <CardTitle className="font-headline">
                  {t('common.skills')}, {t('dh1.talentsAndTraits')},{' '}
                  {t('dh1.wounds')} &amp; {t('dh1.fate')}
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
                      title={t('dh1.wounds')}
                      notes={points.wounds.notes}
                      onNoteChange={(val) => setPointNotes('wounds', val)}
                      isCompactView={isPhoneView}
                      hideNotes={hideNotes}
                    >
                      <div className="flex h-full flex-col items-center justify-center text-center">
                        {editMode ? (
                          <div className="flex items-center justify-center gap-2">
                            <Input
                              type="number"
                              aria-label={`${t('dh1.wounds')}: ${t('common.current')}`}
                              value={points.wounds.current}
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
                              aria-label={`${t('dh1.wounds')}: ${t('common.max')}`}
                              value={points.wounds.max}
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
                            {!readOnly && (
                              <Button
                                aria-label={`${t('dh1.wounds')}: ${t('common.decrease')}`}
                                variant="outline"
                                onClick={() => handlePointChange('wounds', -1)}
                              >
                                <Minus className="h-4 w-4" />
                              </Button>
                            )}
                            <p className="text-primary w-12 text-center text-2xl font-bold">
                              {points.wounds.current}
                            </p>
                            {!readOnly && (
                              <Button
                                aria-label={`${t('dh1.wounds')}: ${t('common.increase')}`}
                                variant="outline"
                                onClick={() => handlePointChange('wounds', 1)}
                              >
                                <Plus className="h-4 w-4" />
                              </Button>
                            )}
                            <p className="text-muted-foreground ml-2 text-xl font-medium">
                              / {points.wounds.max}
                            </p>
                          </div>
                        )}
                      </div>
                    </MetricBox>
                    <MetricBox
                      title={t('dh1.fatePoints')}
                      notes={points.fatePoints.notes}
                      onNoteChange={(val) => setPointNotes('fatePoints', val)}
                      isCompactView={isPhoneView}
                      hideNotes={hideNotes}
                    >
                      <div className="flex h-full flex-col items-center justify-center text-center">
                        {editMode ? (
                          <div className="flex items-center justify-center gap-2">
                            <Input
                              type="number"
                              aria-label={`${t('dh1.fatePoints')}: ${t('common.current')}`}
                              value={points.fatePoints.current}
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
                              aria-label={`${t('dh1.fatePoints')}: ${t('common.max')}`}
                              value={points.fatePoints.max}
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
                            {!readOnly && (
                              <Button
                                size="icon-xs-touch"
                                variant="outline"
                                aria-label={`${t('dh1.fatePoints')}: ${t('common.decrease')}`}
                                onClick={() =>
                                  handlePointChange('fatePoints', -1)
                                }
                              >
                                <Minus className="h-4 w-4" />
                              </Button>
                            )}
                            <p className="text-primary w-12 text-center text-2xl font-bold">
                              {points.fatePoints.current}
                            </p>
                            {!readOnly && (
                              <Button
                                size="icon-xs-touch"
                                variant="outline"
                                aria-label={`${t('dh1.fatePoints')}: ${t('common.increase')}`}
                                onClick={() =>
                                  handlePointChange('fatePoints', 1)
                                }
                              >
                                <Plus className="h-4 w-4" />
                              </Button>
                            )}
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
                        {t('dh1.fatigueAndCriticalConditions')}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4 pt-0">
                      <div className="flex flex-wrap gap-4">
                        <div className="min-w-[140px] flex-1">
                          <MetricBox
                            title={t('dh1.fatigue')}
                            notes={fatigue.notes}
                            onNoteChange={(val) =>
                              setPointNotes('fatigue', val)
                            }
                            isCompactView={isPhoneView}
                            hideNotes={hideNotes}
                          >
                            <div className="flex h-full flex-col items-center justify-center text-center">
                              {editMode ? (
                                <div className="flex items-center justify-center gap-2">
                                  <Input
                                    type="number"
                                    aria-label={`${t('dh1.fatigue')}: ${t('common.current')}`}
                                    value={fatigue.current}
                                    onChange={(e) =>
                                      setFatigueValue(e.target.value)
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
                                  {!readOnly && (
                                    <Button
                                      aria-label={`${t('dh1.fatigue')}: ${t('common.decrease')}`}
                                      variant="outline"
                                      onClick={() => handleFatigueChange(-1)}
                                    >
                                      <Minus className="h-4 w-4" />
                                    </Button>
                                  )}
                                  <p className="text-primary w-12 text-center text-2xl font-bold">
                                    {fatigue.current ?? 0}
                                  </p>
                                  {!readOnly && (
                                    <Button
                                      aria-label={`${t('dh1.fatigue')}: ${t('common.increase')}`}
                                      variant="outline"
                                      onClick={() => handleFatigueChange(1)}
                                    >
                                      <Plus className="h-4 w-4" />
                                    </Button>
                                  )}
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
                          {t('dh1.criticalConditions')}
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
                                  aria-label={`${t('dh1.criticalConditions')}: ${t('dh1.condition')}`}
                                  placeholder={t('dh1.addCriticalCondition')}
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
                                  aria-label={t('common.delete')}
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
                            <div className="flex gap-2 pt-2">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={addCriticalCondition}
                                aria-label={t('dh1.addCriticalCondition')}
                              >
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
                </CardHeader>
                <CardContent className="space-y-4 pt-0">
                  <div className="grid grid-cols-5 gap-1">
                    {(
                      [
                        {
                          key: 'weaponSkill' as const,
                          label: t('dh1.weaponSkillAbbr'),
                        },
                        {
                          key: 'ballisticSkill' as const,
                          label: t('dh1.ballisticSkillAbbr'),
                        },
                        {
                          key: 'strength' as const,
                          label: t('dh1.strengthAbbr'),
                        },
                        {
                          key: 'toughness' as const,
                          label: t('dh1.toughnessAbbr'),
                        },
                        {
                          key: 'agility' as const,
                          label: t('dh1.agilityAbbr'),
                        },
                        {
                          key: 'intelligence' as const,
                          label: t('dh1.intelligenceAbbr'),
                        },
                        {
                          key: 'perception' as const,
                          label: t('dh1.perceptionAbbr'),
                        },
                        {
                          key: 'willpower' as const,
                          label: t('dh1.willpowerAbbr'),
                        },
                        {
                          key: 'fellowship' as const,
                          label: t('dh1.fellowshipAbbr'),
                        },
                      ] as const
                    ).map((char) => {
                      const val = inlineStats.stats[char.key] || 0;
                      const upgrades = (inlineStats.statUpgrades[char.key] ||
                        EMPTY_STAT_UPGRADE) as boolean[];
                      const bonus = upgradeBonus(upgrades);
                      const notes = inlineStats.statNotes[char.key] || '';
                      const statName = t(`dh1.${char.key}`);
                      return (
                        <div
                          key={char.key}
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
                                    setInlineStatNote(char.key, e.target.value)
                                  }
                                  placeholder={t(
                                    'dh1.addNotesCharacteristicPlaceholder',
                                  )}
                                  className="min-h-[80px] text-xs"
                                />
                              </PopoverContent>
                            </Popover>
                          )}
                          <div className="text-muted-foreground text-8px mt-1 font-semibold uppercase">
                            {char.label}
                          </div>
                          <div className="mt-1 mb-1 flex flex-col items-center justify-center gap-1">
                            {editMode ? (
                              <Input
                                type="number"
                                aria-label={statName}
                                value={val === 0 ? '' : val}
                                onChange={(e) =>
                                  setInlineStatValue(char.key, e.target.value)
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
                                  key={upgradeIdx}
                                  aria-label={`${statName}: ${t('dh1.statUpgrades')} +${(upgradeIdx + 1) * STAT_UPGRADE_STEP}`}
                                  checked={checked}
                                  disabled={
                                    readOnly ||
                                    (!checked &&
                                      upgradeIdx > 0 &&
                                      !upgrades[upgradeIdx - 1])
                                  }
                                  onCheckedChange={(c) =>
                                    toggleInlineUpgrade(
                                      char.key,
                                      upgradeIdx,
                                      !!c,
                                    )
                                  }
                                  dot
                                />
                              ))}
                            </div>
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
                              {t('dh1.halfMove')}
                            </div>
                            <div className="text-xs font-bold">
                              {formatMovementValue(movement.walkHalf)}
                            </div>
                          </div>
                          <div className="bg-background/50 rounded border p-1 text-center">
                            <div className="text-muted-foreground text-8px uppercase">
                              {t('dh1.moveFull')}
                            </div>
                            <div className="text-xs font-bold">
                              {formatMovementValue(movement.walkFull)}
                            </div>
                          </div>
                          <div className="bg-background/50 rounded border p-1 text-center">
                            <div className="text-muted-foreground text-8px uppercase">
                              {t('dh1.charge')}
                            </div>
                            <div className="text-xs font-bold">
                              {formatMovementValue(movement.charge)}
                            </div>
                          </div>
                          <div className="bg-background/50 rounded border p-1 text-center">
                            <div className="text-muted-foreground text-8px uppercase">
                              {t('dh1.run')}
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
                  {t('dh1.equipment')}, {t('common.inventory')} &amp;{' '}
                  {t('dh1.corruption')}
                </span>
              </Button>
            </Card>
          ) : (
            <Card>
              <CardHeader className="flex-row items-center justify-between gap-2 px-6 pt-3 pb-6">
                <CardTitle className="font-headline">
                  {t('dh1.equipment')}, {t('common.inventory')} &amp;{' '}
                  {t('dh1.corruption')}
                </CardTitle>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setIsEquipmentPanelCollapsed(true)}
                  aria-label={t('dh1.collapsePanel')}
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
                    title={t('dh1.insanity')}
                    notes={points.insanity.notes}
                    onNoteChange={(val) => setPointNotes('insanity', val)}
                    isCompactView={isPhoneView}
                    hideNotes={hideNotes}
                  >
                    {' '}
                    <div className="flex h-full items-center justify-center">
                      {editMode ? (
                        <Input
                          type="number"
                          aria-label={t('dh1.insanity')}
                          value={points.insanity.total}
                          onChange={(e) =>
                            setSimplePointValue('insanity', e.target.value)
                          }
                          className="h-7 w-14 text-center text-sm font-bold max-md:h-10"
                        />
                      ) : (
                        <PointsStepper
                          value={points.insanity.total}
                          onChange={(delta) =>
                            changeSimplePoints('insanityPoints', delta)
                          }
                          decreaseLabel={t('dh1.decreaseInsanity')}
                          increaseLabel={t('dh1.increaseInsanity')}
                          testId="insanity-points"
                          size="lg"
                          readOnly={readOnly}
                        />
                      )}
                    </div>
                  </MetricBox>
                  <MetricBox
                    title={t('dh1.corruption')}
                    notes={points.corruption.notes}
                    onNoteChange={(val) => setPointNotes('corruption', val)}
                    isCompactView={isPhoneView}
                    hideNotes={hideNotes}
                  >
                    {' '}
                    <div className="flex h-full items-center justify-center">
                      {editMode ? (
                        <Input
                          type="number"
                          aria-label={t('dh1.corruption')}
                          value={points.corruption.total}
                          onChange={(e) =>
                            setSimplePointValue('corruption', e.target.value)
                          }
                          className="h-7 w-14 text-center text-sm font-bold max-md:h-10"
                        />
                      ) : (
                        <PointsStepper
                          value={points.corruption.total}
                          onChange={(delta) =>
                            changeSimplePoints('corruptionPoints', delta)
                          }
                          decreaseLabel={t('dh1.decreaseCorruption')}
                          increaseLabel={t('dh1.increaseCorruption')}
                          testId="corruption-points"
                          size="lg"
                          readOnly={readOnly}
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
Dh1Sheet.displayName = 'Dh1Sheet';
