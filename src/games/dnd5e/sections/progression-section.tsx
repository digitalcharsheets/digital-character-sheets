'use client';

import * as React from 'react';

import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
} from '@/components/ui/accordion';
import { AddButton } from '@/components/ui/add-button';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
import { AccordionSectionHeader, MicroTitle, SheetCheckbox } from '../kit';
import {
  activeMulticlassLevel,
  addMulticlassEntry,
  clampMulticlassLevel,
  describeMulticlassRequirement,
  isChosenMulticlass,
  meetsMulticlassRequirements,
  syncMulticlassDisabled,
  toggleMulticlass,
  type MulticlassStats,
  type ProgressionData,
} from '../progression-rules';
import type { DnDAbility } from '../types';
import sheetGrids from './sheet-grids.module.css';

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

// Названия характеристик для требований мультикласса: в списке классов
// показываем те же слова, что и в блоке характеристик, а не голое «13+».
const ABILITY_TRANSLATION_KEYS: Record<DnDAbility, string> = {
  strength: 'dnd.saveStrength',
  dexterity: 'dnd.saveDexterity',
  constitution: 'dnd.saveConstitution',
  intelligence: 'dnd.saveIntelligence',
  wisdom: 'dnd.saveWisdom',
  charisma: 'dnd.saveCharisma',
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

  // Быстрое действие доступно и в просмотре: поле суммы и кнопка «Add
  // experience» работают сразу, без перехода в общую правку.
  const handleAddExperience = () => {
    if (readOnly || !expToCount) return;
    persistExperience((data.experiencePoints || 0) + expToCount);
    setExpToCount(0);
  };

  const activeMcLevelSum = activeMulticlassLevel(data);
  const mainClassLevel = data.isMulticlass
    ? Math.max(1, data.level - activeMcLevelSum)
    : data.level;

  const describeRequirement = (className: string) =>
    describeMulticlassRequirement(className, {
      abilities: {
        strength: t(ABILITY_TRANSLATION_KEYS.strength),
        dexterity: t(ABILITY_TRANSLATION_KEYS.dexterity),
        constitution: t(ABILITY_TRANSLATION_KEYS.constitution),
        intelligence: t(ABILITY_TRANSLATION_KEYS.intelligence),
        wisdom: t(ABILITY_TRANSLATION_KEYS.wisdom),
        charisma: t(ABILITY_TRANSLATION_KEYS.charisma),
      },
      and: t('dnd.multiclassAnd'),
      or: t('dnd.multiclassOr'),
    });

  const renderClassSelectItems = (currentIndex: number = -1) => {
    const isMulticlassSelect = currentIndex >= 0;

    return DND_CLASS_NAMES.map((c) => {
      const meetsRequirements = isMulticlassSelect
        ? meetsMulticlassRequirements(c, stats)
        : true;

      const isAlreadyUsed =
        currentIndex === -1
          ? data.multiclasses.some((m) => m.class === c)
          : data.characterClass === c ||
            data.multiclasses.some(
              (m, i) => m.class === c && i !== currentIndex,
            );

      const requirement = isMulticlassSelect ? describeRequirement(c) : '';

      return (
        <SelectItem
          key={c}
          value={c}
          disabled={!meetsRequirements || isAlreadyUsed}
          className={cn(
            // На узкой строке длинное требование переносится на вторую
            // строку, а не обрезается вместе с названием класса.
            'flex-wrap',
            !meetsRequirements && 'text-muted-foreground/60 cursor-not-allowed',
          )}
          hint={
            requirement ? (
              <span
                className={cn(
                  'text-10px text-right font-semibold',
                  meetsRequirements
                    ? 'text-muted-foreground'
                    : 'text-destructive-soft-foreground',
                )}
              >
                {requirement}
              </span>
            ) : undefined
          }
        >
          {t(CLASS_TRANSLATION_KEYS[c])}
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

  // «Добавить класс» создаёт пустую ветку: класс и уровень выбирает
  // пользователь, автоподстановки нет. Характеристики и текущий уровень не
  // блокируют добавление — неподходящие классы отключены в самом списке.
  const handleAddClass = () => {
    if (readOnly) return;
    if (data.level >= 20 || data.multiclasses.length >= 12) return;
    if (!editMode) setEditMode(true);
    setProgressionData(syncMulticlassDisabled(addMulticlassEntry(data)));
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
          className={cn(
            'flex h-full shrink-0 flex-col overflow-hidden border-2',
            sheetGrids.progressionCard,
          )}
        >
          <AccordionSectionHeader title={t('common.progression')} />
          <AccordionContent>
            <CardContent className="space-y-4 p-4">
              {/*
                На телефоне класс занимает всю ширину строки, а уровни уходят
                во вторую: в трёх равных колонках «Волшебник»/«Изобретатель»
                не помещались ни значением, ни селектом.
              */}
              <div className={sheetGrids.metaGrid}>
                <div className="col-span-2 flex min-w-0 flex-col gap-1 md:col-span-1">
                  <MicroTitle className="tracking-normal">
                    {t('common.class')}
                  </MicroTitle>
                  {editMode ? (
                    <Select
                      value={data.characterClass}
                      onValueChange={handleClassChange}
                    >
                      <SelectTrigger
                        className="h-8 text-xs max-md:h-10"
                        aria-label={t('common.class')}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>{renderClassSelectItems()}</SelectContent>
                    </Select>
                  ) : (
                    <span
                      className="text-base font-bold break-words md:truncate"
                      title={t(
                        CLASS_TRANSLATION_KEYS[data.characterClass] ||
                          data.characterClass,
                      )}
                    >
                      {t(
                        CLASS_TRANSLATION_KEYS[data.characterClass] ||
                          data.characterClass,
                      )}
                    </span>
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <MicroTitle className="tracking-normal">
                    {t('dnd.classLevel')}
                  </MicroTitle>
                  <span className="truncate text-base font-bold">
                    {mainClassLevel}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <MicroTitle className="tracking-normal">
                    {t('dnd.totalLevel')}
                  </MicroTitle>
                  <span className="truncate text-base font-bold">
                    {data.level}
                  </span>
                </div>
              </div>

              <div className="space-y-4 border-t pt-2">
                <div
                  className="hover:bg-muted/50 flex cursor-pointer items-center justify-between rounded-md p-1.5 transition-colors"
                  onClick={(event) => {
                    // Клик по чекбоксу или его зоне нажатия не должен заодно
                    // сворачивать строку: у зоны нажатия свой `for`.
                    const target = event.target as HTMLElement;
                    if (target.closest('label[for], [role="checkbox"]')) {
                      return;
                    }
                    setIsMulticlassOpen(!isMulticlassOpen);
                  }}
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
                            data.multiclasses.filter(
                              (m) => !m.isDisabled && isChosenMulticlass(m),
                            ).length
                          }{' '}
                          {t('dnd.active')})
                        </span>
                      )}
                    </Label>
                  </div>

                  {/* LANDMARK: MULTICLASS_TOGGLE */}
                  {/* Тумблер виден и вне режима редактирования и не зависит
                      от уровня и характеристик: в просмотре включается сразу,
                      в правке меняет черновик. Класс выбирают в списке ниже. */}
                  <SheetCheckbox
                    aria-label={t('dnd.multiclass')}
                    checked={data.isMulticlass}
                    disabled={readOnly}
                    onCheckedChange={(v) => {
                      if (readOnly) return;
                      const isChecked = !!v;
                      persist(toggleMulticlass(data, isChecked));
                      if (isChecked) setIsMulticlassOpen(true);
                    }}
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
                                <SelectTrigger
                                  className="h-8 flex-1 text-xs max-md:h-10"
                                  aria-label={t('dnd.multiclass')}
                                >
                                  <SelectValue
                                    placeholder={t('dnd.selectClass')}
                                  />
                                </SelectTrigger>
                                <SelectContent>
                                  {renderClassSelectItems(idx)}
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
                                className="h-8 w-16 text-center max-md:h-10"
                              />
                              <Button
                                variant="ghost"
                                size="icon-md"
                                className="text-destructive-soft-foreground shrink-0 max-md:h-10 max-md:w-10"
                                aria-label={`${t('common.delete')}: ${mc.class || t('dnd.multiclass')}`}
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
                                {mc.class.trim()
                                  ? t(
                                      CLASS_TRANSLATION_KEYS[mc.class] ||
                                        mc.class,
                                    )
                                  : t('dnd.classNotSelected')}{' '}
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
                      <AddButton
                        editing={editMode}
                        size="dense"
                        className="text-10px mt-2 w-full"
                        disabled={
                          data.level >= 20 || data.multiclasses.length >= 12
                        }
                        onClick={handleAddClass}
                      >
                        <Plus className="mr-1 h-3 w-3" /> {t('dnd.addClass')}
                      </AddButton>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-4 border-t pt-2">
                <div className="flex flex-col gap-1">
                  <MicroTitle className="tracking-normal">
                    {t('dnd.experiencePoints')}
                  </MicroTitle>
                  {editMode ? (
                    <Input
                      aria-label={t('dnd.experiencePoints')}
                      value={data.experiencePoints}
                      onChange={(v) => handleExperienceChange(v.target.value)}
                      className="h-7 p-1 text-xs max-md:h-10"
                    />
                  ) : (
                    <span className="truncate text-sm font-semibold">
                      {data.experiencePoints || '-'}
                    </span>
                  )}
                </div>
                {/* В read-only (гостевая ссылка/стол) блока нет: в просмотре
                    владельца поле и «Add experience» добавляют опыт сразу. */}
                {!readOnly && (
                  <div
                    className="flex flex-col gap-2"
                    data-testid="dnd-exp-form"
                  >
                    <MicroTitle className="tracking-normal">
                      {t('dnd.expToCount')}
                    </MicroTitle>
                    <div className="flex gap-2">
                      <Input
                        type="number"
                        aria-label={t('dnd.expToCount')}
                        value={expToCount}
                        onChange={(e) =>
                          setExpToCount(parseInt(e.target.value) || 0)
                        }
                        className="h-8 text-xs max-md:h-10"
                      />
                      <AddButton
                        editing={editMode}
                        size="dense"
                        disabled={!expToCount}
                        onClick={handleAddExperience}
                      >
                        {t('dnd.addExperience')}
                      </AddButton>
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </AccordionContent>
        </Card>
      </AccordionItem>
    </Accordion>
  );
}
