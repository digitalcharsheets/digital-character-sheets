'use client';

import * as React from 'react';

import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useCharacterContext, useTranslation } from '@/games/plugin-host';
import { cn } from '@/lib/utils';

import { DND_CLASS_NAMES } from '../classes';
import { calculateLevelFromExp } from '../experience';
import {
  activeMulticlassLevel,
  clampMulticlassLevel,
  firstAvailableMulticlass,
  MULTICLASS_REQUIREMENTS,
  syncMulticlassDisabled,
  toggleMulticlass,
  type MulticlassStats,
  type ProgressionData,
} from '../progression-rules';

// Внутренние имена классов английские (они же в данных листа); для UI
// нужен ключ словаря, поэтому перевод идёт через отдельную карту.
const CLASS_TRANSLATION_KEYS: Record<string, string> = {
  Artificer: 'dnd.classArtificer',
  Barbarian: 'dnd.classBarbarian',
  Bard: 'dnd.classBard',
  Cleric: 'dnd.classCleric',
  Druid: 'dnd.classDruid',
  Fighter: 'dnd.classFighter',
  Monk: 'dnd.classMonk',
  Paladin: 'dnd.classPaladin',
  Ranger: 'dnd.classRanger',
  Rogue: 'dnd.classRogue',
  Sorcerer: 'dnd.classSorcerer',
  Warlock: 'dnd.classWarlock',
  Wizard: 'dnd.classWizard',
};

interface ProgressionSectionProps {
  /**
   * Префикс для `id`: нужен, когда секция рендерится ещё и в листе
   * компаньона — иначе на странице появляются дубли `id`, а на них
   * держатся `htmlFor`, `aria-*`, якоря и селекторы `#...` в тестах.
   */
  idPrefix?: string;
  /** Черновик прогрессии (лист или общий черновик компаньона). */
  progressionData: ProgressionData;
  setProgressionData: (next: ProgressionData) => void;
  /** Дослать черновик сразу — для быстрых действий в просмотре. */
  flushProgression: () => void;
  expToCount: number;
  setExpToCount: React.Dispatch<React.SetStateAction<number>>;
  stats: MulticlassStats;
}

export function DndProgressionSection({
  progressionData,
  setProgressionData,
  flushProgression,
  expToCount,
  setExpToCount,
  stats,
  idPrefix,
}: ProgressionSectionProps) {
  const idp = idPrefix ? `${idPrefix}-` : '';
  const { editMode, setEditMode, readOnly } = useCharacterContext();
  const { t } = useTranslation();

  const [isOpen, setIsOpen] = React.useState(true);
  const [isMulticlassOpen, setIsMulticlassOpen] = React.useState(false);

  // Отключение веток, не помещающихся в уровень, — производное от уровня:
  // показываем и сохраняем уже согласованный набор, чтобы не отправить
  // инвариантно неверный лист.
  const data = syncMulticlassDisabled(progressionData);

  const persist = React.useCallback(
    (next: ProgressionData) => {
      const synced = syncMulticlassDisabled(next);
      setProgressionData(synced);
      // Просмотр: быстрое действие (тумблер мультикласса) пишется сразу.
      if (!editMode) flushProgression();
    },
    [editMode, flushProgression, setProgressionData],
  );

  const persistExperience = React.useCallback(
    (rawExperience: number) => {
      const experiencePoints = Math.max(0, Math.trunc(rawExperience) || 0);
      const level = Math.min(20, calculateLevelFromExp(experiencePoints));
      persist({ ...data, experiencePoints, level });
    },
    [data, persist],
  );

  const handleExperienceChange = (raw: string) => {
    if (readOnly) return;
    persistExperience(parseInt(raw, 10) || 0);
  };

  const handleAddExperience = () => {
    if (readOnly) return;
    if (!editMode) {
      // Просмотр: Add-кнопка только открывает правку; поле суммы — в правке.
      setEditMode(true);
      return;
    }
    if (!expToCount) return;
    persistExperience((data.experiencePoints || 0) + expToCount);
    setExpToCount(0);
  };

  const activeMcLevelSum = activeMulticlassLevel(data);
  const mainClassLevel = data.isMulticlass
    ? Math.max(1, data.level - activeMcLevelSum)
    : data.level;

  // Включить мультикласс нельзя, если уровень ещё первый (нет второго
  // уровня, которым берут второй класс) или ни один класс не проходит
  // проверку характеристик: сервер отклонил бы такой лист.
  const multiclassLocked =
    !data.isMulticlass &&
    (data.level < 2 || firstAvailableMulticlass(data, stats) === undefined);
  const multiclassLockedReason =
    data.level < 2
      ? t('dnd.multiclassNeedsLevel2')
      : t('dnd.multiclassNoClassAvailable');

  const renderClassSelectItems = (
    currentClass: string,
    currentIndex: number = -1,
  ) => {
    const isMulticlassSelect = currentIndex >= 0;

    return DND_CLASS_NAMES.map((c) => {
      const meetsRequirements = isMulticlassSelect
        ? (MULTICLASS_REQUIREMENTS[c]?.(stats) ?? true)
        : true;

      const isAlreadyUsed =
        currentIndex === -1
          ? data.multiclasses.some((m) => m.class === c)
          : data.characterClass === c ||
            data.multiclasses.some(
              (m, i) => m.class === c && i !== currentIndex,
            );

      return (
        <SelectItem
          key={c}
          value={c}
          disabled={!meetsRequirements || isAlreadyUsed}
          className={
            !meetsRequirements
              ? 'text-muted-foreground/60 cursor-not-allowed'
              : ''
          }
        >
          <div className="flex w-full items-center justify-between">
            <span>{t(CLASS_TRANSLATION_KEYS[c])}</span>
            {!meetsRequirements && (
              <span className="text-destructive-soft-foreground text-10px ml-2 font-semibold">
                13+
              </span>
            )}
          </div>
        </SelectItem>
      );
    });
  };

  const handleClassChange = (characterClass: string) => {
    if (readOnly) return;
    setProgressionData(syncMulticlassDisabled({ ...data, characterClass }));
  };

  const handleMulticlassClassChange = (index: number, className: string) => {
    if (readOnly) return;
    const n = [...data.multiclasses];
    n[index] = { ...n[index], class: className };
    setProgressionData(syncMulticlassDisabled({ ...data, multiclasses: n }));
  };

  const handleMulticlassLevelChange = (index: number, raw: string) => {
    if (readOnly) return;
    setProgressionData(
      syncMulticlassDisabled(
        clampMulticlassLevel(data, index, parseInt(raw, 10) || 1),
      ),
    );
  };

  const handleRemoveMulticlass = (index: number) => {
    if (readOnly) return;
    setProgressionData(
      syncMulticlassDisabled({
        ...data,
        multiclasses: data.multiclasses.filter((_, i) => i !== index),
      }),
    );
  };

  // Add класса виден и в просмотре; нельзя добавить пустой класс (его не
  // примет инвариант), поэтому берём первый доступный и оставляем в черновике.
  const handleAddClass = () => {
    if (readOnly) return;
    const used = [
      data.characterClass,
      ...data.multiclasses.map((m) => m.class),
    ];
    const avail = DND_CLASS_NAMES.filter(
      (c) => !used.includes(c) && (MULTICLASS_REQUIREMENTS[c]?.(stats) ?? true),
    );
    if (!(avail.length > 0 && data.level < 20)) return;
    if (!editMode) setEditMode(true);
    setProgressionData(
      syncMulticlassDisabled({
        ...data,
        multiclasses: [
          ...data.multiclasses,
          { class: avail[0], level: 1, isDisabled: false },
        ],
      }),
    );
    setIsMulticlassOpen(true);
  };

  return (
    <Accordion
      type="single"
      collapsible
      defaultValue="expanded"
      onValueChange={(val) => setIsOpen(val === 'expanded')}
      className={cn('w-full md:max-w-xl', !isOpen && 'md:self-start')}
    >
      <AccordionItem value="expanded" className="border-0">
        <Card
          id={`${idp}progression-section`}
          className="flex h-full shrink-0 flex-col overflow-hidden border-2"
        >
          <CardHeader className="bg-muted/5 flex flex-row items-center justify-between px-4 pt-2 pb-2">
            <AccordionTrigger className="flex flex-1 items-center justify-between py-0 hover:no-underline">
              <Label className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
                {t('common.progression')}
              </Label>
            </AccordionTrigger>
          </CardHeader>
          <AccordionContent>
            <CardContent className="space-y-4 p-4">
              <div className="grid grid-cols-3 gap-4">
                <div className="flex flex-col gap-1">
                  <Label className="text-muted-foreground text-10px font-bold uppercase">
                    {t('common.class')}
                  </Label>
                  {editMode ? (
                    <Select
                      value={data.characterClass}
                      onValueChange={handleClassChange}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {renderClassSelectItems(data.characterClass)}
                      </SelectContent>
                    </Select>
                  ) : (
                    <span className="truncate text-base font-bold">
                      {t(
                        CLASS_TRANSLATION_KEYS[data.characterClass] ||
                          data.characterClass,
                      )}
                    </span>
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <Label className="text-muted-foreground text-10px font-bold uppercase">
                    {t('dnd.classLevel')}
                  </Label>
                  <span className="truncate text-base font-bold">
                    {mainClassLevel}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <Label className="text-muted-foreground text-10px font-bold uppercase">
                    {t('dnd.totalLevel')}
                  </Label>
                  <span className="truncate text-base font-bold">
                    {data.level}
                  </span>
                </div>
              </div>

              <div className="space-y-4 border-t pt-2">
                <div
                  className="hover:bg-muted/50 flex cursor-pointer items-center justify-between rounded-md p-1.5 transition-colors"
                  onClick={() => setIsMulticlassOpen(!isMulticlassOpen)}
                >
                  <div className="flex items-center gap-1.5">
                    {isMulticlassOpen ? (
                      <ChevronDown className="text-muted-foreground h-4 w-4" />
                    ) : (
                      <ChevronRight className="text-muted-foreground h-4 w-4" />
                    )}
                    <Label className="text-10px cursor-pointer font-bold uppercase select-none">
                      {t('dnd.multiclass')}
                      {data.isMulticlass && data.multiclasses.length > 0 && (
                        <span className="text-muted-foreground text-9px ml-1.5 normal-case">
                          (
                          {
                            data.multiclasses.filter((m) => !m.isDisabled)
                              .length
                          }{' '}
                          {t('dnd.active')})
                        </span>
                      )}
                    </Label>
                  </div>

                  {/* LANDMARK: MULTICLASS_TOGGLE */}
                  {/* Тумблер виден и вне режима редактирования: в просмотре
                      включается сразу, в правке меняет черновик. */}
                  <Checkbox
                    aria-label={t('dnd.multiclass')}
                    checked={data.isMulticlass}
                    disabled={multiclassLocked || readOnly}
                    title={
                      multiclassLocked ? multiclassLockedReason : undefined
                    }
                    onCheckedChange={(v) => {
                      if (readOnly) return;
                      const isChecked = !!v;
                      const next = toggleMulticlass(data, isChecked, stats);
                      if (next === data) return;
                      persist(next);
                      if (isChecked) setIsMulticlassOpen(true);
                    }}
                    onClick={(e) => e.stopPropagation()}
                  />
                </div>

                {isMulticlassOpen && data.isMulticlass && (
                  <div className="border-muted ml-1.5 space-y-2 border-l-2 pt-2 pl-6">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {data.multiclasses.map((mc, idx) => (
                        <div
                          key={idx}
                          className={`flex items-center gap-2 rounded-md border p-2 ${mc.isDisabled ? 'border-muted bg-muted/50 opacity-75' : 'bg-background'}`}
                        >
                          {editMode ? (
                            <>
                              <Select
                                value={mc.class}
                                onValueChange={(v) =>
                                  handleMulticlassClassChange(idx, v)
                                }
                              >
                                <SelectTrigger className="h-8 flex-1 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {renderClassSelectItems(mc.class, idx)}
                                </SelectContent>
                              </Select>
                              <Input
                                type="number"
                                aria-label={t('dnd.classLevel')}
                                value={mc.level}
                                onChange={(e) =>
                                  handleMulticlassLevelChange(
                                    idx,
                                    e.target.value,
                                  )
                                }
                                className="h-8 w-16 text-center"
                              />
                              <Button
                                variant="ghost"
                                size="icon-md"
                                className="text-destructive-soft-foreground shrink-0"
                                onClick={() => handleRemoveMulticlass(idx)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </>
                          ) : (
                            <div
                              className={`flex w-full flex-1 items-center justify-between ${mc.isDisabled ? 'opacity-60' : ''}`}
                            >
                              <span className="text-xs font-semibold">
                                {t(
                                  CLASS_TRANSLATION_KEYS[mc.class] || mc.class,
                                )}{' '}
                                ({t('dnd.lvl')} {mc.level})
                              </span>
                              {mc.isDisabled && (
                                <span className="border-destructive/20 bg-destructive/10 text-destructive-soft-foreground text-10px rounded border px-1.5 py-0.5 font-semibold">
                                  {t('dnd.disabled')}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                    {!readOnly && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-10px mt-2 h-7 w-full"
                        disabled={
                          data.level >= 20 || data.multiclasses.length >= 12
                        }
                        onClick={handleAddClass}
                      >
                        <Plus className="mr-1 h-3 w-3" /> {t('dnd.addClass')}
                      </Button>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-4 border-t pt-2">
                <div className="flex flex-col gap-1">
                  <Label className="text-muted-foreground text-10px font-bold uppercase">
                    {t('dnd.experiencePoints')}
                  </Label>
                  {editMode ? (
                    <Input
                      value={data.experiencePoints}
                      onChange={(v) => handleExperienceChange(v.target.value)}
                      className="h-7 p-1 text-xs"
                    />
                  ) : (
                    <span className="truncate text-sm font-semibold">
                      {data.experiencePoints || '-'}
                    </span>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  <Label className="text-muted-foreground text-10px font-bold uppercase">
                    {t('dnd.expToCount')}
                  </Label>
                  <div className="flex gap-2">
                    {editMode && (
                      <Input
                        type="number"
                        aria-label={t('dnd.expToCount')}
                        value={expToCount}
                        onChange={(e) =>
                          setExpToCount(parseInt(e.target.value) || 0)
                        }
                        className="h-8 text-xs"
                      />
                    )}
                    {!readOnly && (
                      <Button
                        size="sm"
                        onClick={handleAddExperience}
                        className="h-8 px-3 text-xs"
                      >
                        {t('common.add')}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </AccordionContent>
        </Card>
      </AccordionItem>
    </Accordion>
  );
}
