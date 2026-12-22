// src/games/dh2/sections/skills-talents-section.tsx
'use client';

import * as React from 'react';

import {
  Check,
  ChevronDown,
  Info as InfoIcon,
  Plus,
  Trash2,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import {
  SortableItem,
  SortableRow,
  SortableRows,
  useCharacterContext,
  useSectionDraft,
  useSheetCollapse,
  useTranslation,
} from '@/games/plugin-host';
import { moveItem } from '@/games/shared/collection';
import { cn } from '@/lib/utils';

import { getDarkHeresyCapabilities } from '../capabilities';
import { RowTrigger, SectionTrigger } from '../kit';
import {
  characteristicLabel,
  CHARACTERISTICS,
  materializeSkills,
  resolveSkillCharacteristic,
} from '../skill-characteristic';
import { toggleTraining } from '../skill-training';
import {
  type CharacteristicCode,
  type DH2Character,
  type Skill,
  type Talent,
} from '../types';
import styles from './skills-talents.module.css';

/** Черновик умений и талантов: оба списка правятся одной секцией. */
type SkillsTalentsDraft = {
  skills: Skill[];
  talents: Talent[];
};

function sameSkill(left: Skill, right: Skill): boolean {
  return (
    left.id === right.id &&
    left.name === right.name &&
    (left.notes ?? '') === (right.notes ?? '') &&
    (left.characteristic ?? '') === (right.characteristic ?? '') &&
    left.training.skilled === right.training.skilled &&
    left.training.plus10 === right.training.plus10 &&
    left.training.plus20 === right.training.plus20 &&
    Boolean(left.training.plus30) === Boolean(right.training.plus30)
  );
}

function sameSkills(left: readonly Skill[], right: readonly Skill[]): boolean {
  return (
    left.length === right.length &&
    left.every((skill, index) => sameSkill(skill, right[index]))
  );
}

function sameTalent(left: Talent, right: Talent): boolean {
  return (
    left.id === right.id &&
    left.name === right.name &&
    (left.notes ?? '') === (right.notes ?? '') &&
    (left.description ?? '') === (right.description ?? '')
  );
}

function sameTalents(
  left: readonly Talent[],
  right: readonly Talent[],
): boolean {
  return (
    left.length === right.length &&
    left.every((talent, index) => sameTalent(talent, right[index]))
  );
}

interface SkillTableProps {
  skills: Skill[];
  editing: boolean;
  compact: boolean;
  hideNotes: boolean;
  showPlus30: boolean;
  onNameChange: (id: string, name: string) => void;
  onCharacteristicChange: (id: string, code: CharacteristicCode | '') => void;
  onTrainingChange: (
    id: string,
    key: keyof Skill['training'],
    checked: boolean,
  ) => void;
  onNotesChange: (id: string, notes: string) => void;
  onRemove: (id: string) => void;
  onReorder: (from: number, to: number) => void;
}

/**
 * Чекбокс тренировки для телефонной карточки: без шапки таблицы подпись под
 * галочкой объясняет, что именно отмечает игрок, а клик по подписи
 * переключает сам чекбокс.
 */
const TrainingCheckbox = ({
  label,
  ariaLabel,
  checked,
  disabled,
  onCheckedChange,
}: {
  label: string;
  ariaLabel: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) => {
  const id = React.useId();
  return (
    <Label
      htmlFor={id}
      className="text-10px flex min-h-10 min-w-10 cursor-pointer flex-col items-center justify-center gap-0.5 px-0.5 leading-none font-normal"
    >
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onCheckedChange={(value) => onCheckedChange(!!value)}
      />
      <span>{label}</span>
    </Label>
  );
};

/**
 * Таблица умений одной категории (базовые/продвинутые). Обе категории
 * показывают одни и те же колонки, поэтому разметка живёт здесь: иначе
 * правка одной таблицы уезжала от другой.
 *
 * Заметки умения — иконка у названия, а не отдельная колонка: при шести-семи
 * колонках она отнимала ширину у названия на телефоне. Характеристика —
 * своя колонка; у старых листов она читается из суффикса названия `(Инт)` и
 * помечается подсказкой, в данные при этом ничего не пишется. Колонка ручки
 * есть только в правке: в просмотре `SortableRow` не отдаёт ручку, и пустая
 * ячейка осталась бы лишней полосой слева.
 */
const SkillTable = ({
  skills,
  editing,
  compact,
  hideNotes,
  showPlus30,
  onNameChange,
  onCharacteristicChange,
  onTrainingChange,
  onNotesChange,
  onRemove,
  onReorder,
}: SkillTableProps) => {
  const { t } = useTranslation();
  const { readOnly } = useCharacterContext();
  const showHandle = !readOnly && editing;
  const skillIds = skills.map((skill) => skill.id);
  const labelsById = Object.fromEntries(
    skills.map((skill) => [skill.id, resolveSkillCharacteristic(skill).name]),
  );

  /**
   * TableCell гасит правый отступ у любой ячейки с чекбоксом (шаблон ведущей
   * колонки выбора), из-за чего галочка упирается в рамку таблицы. Возвращаем
   * симметричный отступ: галочки встают под заголовки, а крайняя получает
   * воздух до рамки. В правке за крайней идёт колонка удаления, и её
   * собственного отступа хватает.
   */
  const trainingCell = (edge: boolean) =>
    cn(
      'text-center [&:has([role=checkbox])]:pr-2',
      compact
        ? edge
          ? 'px-2 py-1'
          : 'p-1 [&:has([role=checkbox])]:pr-1'
        : 'px-2',
    );

  /**
   * На телефоне фиксированные колонки таблицы не помещаются в 412 px: имя
   * сжималось до «Awar», селект — до одного символа, а галочка наезжала на
   * его стрелку. В правке на `<sm` строка становится карточкой: имя занимает
   * всю строку, характеристика и тренировки переходят на вторую.
   */
  if (compact && editing) {
    return (
      <SortableRows ids={skillIds} labelById={labelsById} onReorder={onReorder}>
        <ul className="divide-y overflow-hidden rounded-lg border">
          {skills.map((skill) => {
            const { name: displayName } = resolveSkillCharacteristic(skill);
            const stored = skill.characteristic as string | undefined;
            const training = skill.training;
            const trainingOptions: Array<{
              key: keyof Skill['training'];
              label: string;
              checked: boolean;
              disabled: boolean;
            }> = [
              {
                key: 'skilled',
                label: t('dh2.skilled'),
                checked: training.skilled,
                disabled: false,
              },
              {
                key: 'plus10',
                label: '+10',
                checked: training.plus10,
                disabled: !training.skilled,
              },
              {
                key: 'plus20',
                label: '+20',
                checked: training.plus20,
                disabled: !training.plus10,
              },
              ...(showPlus30
                ? [
                    {
                      key: 'plus30' as const,
                      label: '+30',
                      checked: !!training.plus30,
                      disabled: !training.plus20,
                    },
                  ]
                : []),
            ];

            return (
              <SortableItem
                key={skill.id}
                as="li"
                id={skill.id}
                label={displayName}
                className="space-y-2 p-2"
              >
                {(handle) => (
                  <>
                    <div className="flex items-center gap-0.5">
                      {handle}
                      {!hideNotes && (
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon-sm-touch"
                              className={cn(
                                'shrink-0',
                                skill.notes && 'text-primary',
                              )}
                              aria-label={`${t('common.notesFor')} ${displayName}`}
                            >
                              <InfoIcon className="h-4 w-4" />
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-64">
                            <Label className="mb-2 block text-xs">
                              {t('common.notesFor')} {displayName}
                            </Label>
                            <Textarea
                              defaultValue={skill.notes || ''}
                              onBlur={(e) =>
                                onNotesChange(skill.id, e.target.value)
                              }
                              placeholder={`${t('common.addNotes')}...`}
                              className="mt-2 min-h-[100px] text-sm"
                            />
                          </PopoverContent>
                        </Popover>
                      )}
                      <Input
                        value={skill.name}
                        placeholder={t('dh2.newSkillPlaceholder')}
                        onChange={(e) => onNameChange(skill.id, e.target.value)}
                        aria-label={t('common.name')}
                        className="min-w-0 flex-1 px-2"
                      />
                      <Button
                        variant="ghost"
                        size="icon-sm-touch"
                        aria-label={t('common.delete')}
                        onClick={() => onRemove(skill.id)}
                      >
                        <Trash2 className="text-destructive-soft-foreground h-4 w-4" />
                      </Button>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <select
                        value={stored ?? ''}
                        onChange={(e) =>
                          onCharacteristicChange(
                            skill.id,
                            e.target.value as CharacteristicCode | '',
                          )
                        }
                        aria-label={t('dh2.characteristic')}
                        className="border-input bg-background focus-visible:ring-ring h-10 w-20 shrink-0 rounded-md border px-2 text-sm shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none"
                      >
                        <option value="">—</option>
                        {CHARACTERISTICS.map((option) => (
                          <option
                            key={option}
                            value={option}
                            title={t(`dh2.${option}`)}
                          >
                            {characteristicLabel(option, t)}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-1">
                        {trainingOptions.map((option) => (
                          <TrainingCheckbox
                            key={option.key}
                            label={option.label}
                            ariaLabel={`${displayName}: ${option.label}`}
                            checked={option.checked}
                            disabled={option.disabled}
                            onCheckedChange={(checked) =>
                              onTrainingChange(skill.id, option.key, checked)
                            }
                          />
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </SortableItem>
            );
          })}
        </ul>
      </SortableRows>
    );
  }

  return (
    <SortableRows ids={skillIds} labelById={labelsById} onReorder={onReorder}>
      <div className="overflow-hidden rounded-lg border">
        <Table className="table-fixed">
          <TableHeader>
            <TableRow>
              {showHandle && <TableHead className="w-8 p-0" aria-hidden />}
              <TableHead className="w-8 p-0" aria-hidden />
              <TableHead
                className={cn('px-2 text-xs', compact && 'w-[35%] p-1')}
              >
                {t('common.name')}
              </TableHead>
              <TableHead
                className={cn(
                  'w-11 px-1 text-center',
                  editing && 'w-20',
                  compact && 'text-10px w-6 p-0',
                )}
                title={t('dh2.characteristic')}
              >
                {t('dh2.characteristicShort')}
              </TableHead>
              <TableHead
                className={cn(
                  'w-11 px-1 text-center',
                  compact && 'text-10px w-6 p-0',
                )}
                // На телефоне слово «Умелый» шире самой галочки и съедает
                // колонку названия: подпись остаётся для скринридера. На
                // десктопе «Умелый» не влезает в колонку и сталкивается с
                // «+10», поэтому видна короткая форма, а полная — в подсказке.
                aria-label={t('dh2.skilled')}
                title={t('dh2.skilled')}
              >
                {compact ? (
                  <Check aria-hidden className="mx-auto h-3.5 w-3.5" />
                ) : (
                  t('dh2.skilledShort')
                )}
              </TableHead>
              <TableHead
                className={cn(
                  'w-11 px-1 text-center',
                  compact && 'text-10px w-6 p-0',
                )}
              >
                +10
              </TableHead>
              <TableHead
                className={cn(
                  'w-11 px-1 text-center',
                  compact && 'text-10px w-6 p-0',
                )}
              >
                +20
              </TableHead>
              {showPlus30 && (
                <TableHead
                  className={cn(
                    'w-11 px-1 text-center',
                    compact && 'text-10px w-6 p-0',
                  )}
                >
                  +30
                </TableHead>
              )}
              {editing && (
                <TableHead
                  className={cn('w-10 p-0', compact && 'p-1')}
                ></TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {skills.map((skill) => {
              const {
                name: resolvedName,
                code,
                suffix,
                fromName,
              } = resolveSkillCharacteristic(skill);
              const stored = skill.characteristic as string | undefined;
              const unknownSuffix = !code && suffix ? suffix : null;
              const displayName = resolvedName;
              const training = skill.training;

              return (
                <SortableRow key={skill.id} id={skill.id} label={displayName}>
                  {(handle) => (
                    <>
                      {showHandle && (
                        <TableCell className={cn('w-8 p-0 text-center')}>
                          {handle}
                        </TableCell>
                      )}
                      <TableCell className={cn('w-8 p-0 text-center')}>
                        {!hideNotes && (
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                variant="ghost"
                                // На телефоне колонка заметок 32 px: кнопка
                                // 28 px была ниже плотного минимума, 32 px
                                // встаёт в неё без перестройки таблицы.
                                size={compact ? 'icon-md' : 'icon-sm'}
                                className={cn(
                                  'shrink-0',
                                  skill.notes && 'text-primary',
                                )}
                                aria-label={`${t('common.notesFor')} ${displayName}`}
                              >
                                <InfoIcon className="h-4 w-4" />
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-64">
                              <Label className="mb-2 block text-xs">
                                {t('common.notesFor')} {displayName}
                              </Label>
                              <Textarea
                                defaultValue={skill.notes || ''}
                                onBlur={(e) =>
                                  onNotesChange(skill.id, e.target.value)
                                }
                                placeholder={`${t('common.addNotes')}...`}
                                className="mt-2 min-h-[100px] text-sm"
                              />
                            </PopoverContent>
                          </Popover>
                        )}
                      </TableCell>
                      <TableCell
                        className={cn('w-full px-2', compact && 'p-1')}
                      >
                        {editing ? (
                          <Input
                            value={skill.name}
                            placeholder={t('dh2.newSkillPlaceholder')}
                            onChange={(e) =>
                              onNameChange(skill.id, e.target.value)
                            }
                            aria-label={t('common.name')}
                            className="h-8 min-w-0 text-xs"
                          />
                        ) : (
                          <p
                            className={cn(
                              'font-medium break-words whitespace-normal',
                              compact && 'text-xs',
                            )}
                          >
                            {displayName}
                          </p>
                        )}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'px-1 text-center',
                          editing && 'px-0',
                          compact && 'p-1',
                        )}
                      >
                        {editing ? (
                          <select
                            value={stored ?? ''}
                            onChange={(e) =>
                              onCharacteristicChange(
                                skill.id,
                                e.target.value as CharacteristicCode | '',
                              )
                            }
                            aria-label={t('dh2.characteristic')}
                            className="border-input bg-background focus-visible:ring-ring h-8 w-20 rounded-md border px-1 text-xs shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none"
                          >
                            <option value="">—</option>
                            {CHARACTERISTICS.map((option) => (
                              <option
                                key={option}
                                value={option}
                                title={t(`dh2.${option}`)}
                              >
                                {characteristicLabel(option, t)}
                              </option>
                            ))}
                          </select>
                        ) : code ? (
                          <span
                            className="text-xs font-medium"
                            title={
                              fromName
                                ? t('dh2.characteristicFromName')
                                : t(`dh2.${code}`)
                            }
                          >
                            {characteristicLabel(code, t)}
                          </span>
                        ) : unknownSuffix ? (
                          <span
                            className="text-muted-foreground text-xs"
                            title={t('dh2.characteristicFromName')}
                          >
                            {unknownSuffix}
                          </span>
                        ) : (
                          <span className="text-muted-foreground text-xs">
                            —
                          </span>
                        )}
                      </TableCell>
                      <TableCell className={trainingCell(false)}>
                        <Checkbox
                          className="align-middle"
                          checked={training.skilled}
                          aria-label={`${displayName}: ${t('dh2.skilled')}`}
                          onCheckedChange={(c) =>
                            onTrainingChange(skill.id, 'skilled', !!c)
                          }
                        />
                      </TableCell>
                      <TableCell className={trainingCell(false)}>
                        <Checkbox
                          className="align-middle"
                          checked={training.plus10}
                          disabled={!training.skilled}
                          aria-label={`${displayName}: +10`}
                          onCheckedChange={(c) =>
                            onTrainingChange(skill.id, 'plus10', !!c)
                          }
                        />
                      </TableCell>
                      <TableCell
                        className={trainingCell(!editing && !showPlus30)}
                      >
                        <Checkbox
                          className="align-middle"
                          checked={training.plus20}
                          disabled={!training.plus10}
                          aria-label={`${displayName}: +20`}
                          onCheckedChange={(c) =>
                            onTrainingChange(skill.id, 'plus20', !!c)
                          }
                        />
                      </TableCell>
                      {showPlus30 && (
                        <TableCell className={trainingCell(!editing)}>
                          <Checkbox
                            className="align-middle"
                            checked={!!training.plus30}
                            disabled={!training.plus20}
                            aria-label={`${displayName}: +30`}
                            onCheckedChange={(c) =>
                              onTrainingChange(skill.id, 'plus30', !!c)
                            }
                          />
                        </TableCell>
                      )}
                      {editing && (
                        <TableCell
                          className={cn(
                            'w-10 p-0 text-center',
                            compact && 'p-1',
                          )}
                        >
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t('common.delete')}
                            onClick={() => onRemove(skill.id)}
                          >
                            <Trash2 className="text-destructive-soft-foreground h-4 w-4" />
                          </Button>
                        </TableCell>
                      )}
                    </>
                  )}
                </SortableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </SortableRows>
  );
};

interface SkillsTalentsSectionProps {
  character: DH2Character;
  isCompactView: boolean;
  /** Телефонная подача: только она прячет соседние секции (компакт — нет). */
  isPhoneView: boolean;
  activeCompactSection: string;
}

export function SkillsTalentsSection({
  character,
  isCompactView,
  isPhoneView,
  activeCompactSection,
}: SkillsTalentsSectionProps) {
  const { updateCharacter, editMode, setEditMode, hideNotes, readOnly } =
    useCharacterContext();
  const { t } = useTranslation();

  const [isSkillsOpen, setIsSkillsOpen] = useSheetCollapse('skills-section');
  const [isTalentsOpen, setIsTalentsOpen] = useSheetCollapse('talents-section');

  const [newSkillName, setNewSkillName] = React.useState('');
  const [newSkillChar, setNewSkillChar] =
    React.useState<string>('intelligence');
  const [newTalentName, setNewTalentName] = React.useState('');
  const [newTalentDescription, setNewTalentDescription] = React.useState('');

  // ─── LANDMARK: CAPABILITY_PLUS30_COLUMN ───
  // Колонка +30 существует только во 2-й редакции; редакция приходит из
  // модуля (systemId), переключателя в UI больше нет.
  const showPlus30 = getDarkHeresyCapabilities(character).plus30;

  const source = React.useMemo<SkillsTalentsDraft>(
    () => ({
      skills: character.skills ?? [],
      talents: character.talents ?? [],
    }),
    [character.skills, character.talents],
  );

  const { draft, setDraft, flush } = useSectionDraft({
    source,
    syncKey: character.id,
    save: (value) => {
      // Пустая строка — нетронутый Add: не сохраняем и не считаем изменением.
      const skills = value.skills.filter((skill) => skill.name.trim() !== '');
      const talents = value.talents.filter(
        (talent) => talent.name.trim() !== '',
      );
      const patch: Partial<DH2Character> = {};
      if (!sameSkills(skills, source.skills)) patch.skills = skills;
      if (!sameTalents(talents, source.talents)) patch.talents = talents;
      if (Object.keys(patch).length === 0) return;
      updateCharacter(character.id, patch);
    },
  });

  /**
   * Правка умений: у старой строки без поля характеристика из суффикса
   * названия переезжает в поле, как только строку трогают. Строки с
   * заполненным полем не меняются: скобки вроде «(Тзынч)» — часть названия.
   */
  const updateSkills = React.useCallback(
    (updater: (skills: Skill[]) => Skill[]) => {
      setDraft((prev) => ({
        ...prev,
        skills: updater(materializeSkills(prev.skills)),
      }));
    },
    [setDraft],
  );

  const updateTalents = React.useCallback(
    (updater: (talents: Talent[]) => Talent[]) => {
      setDraft((prev) => ({ ...prev, talents: updater(prev.talents) }));
    },
    [setDraft],
  );

  const setSkillName = React.useCallback(
    (id: string, name: string) => {
      if (editMode) {
        updateSkills((prev) =>
          prev.map((skill) => (skill.id === id ? { ...skill, name } : skill)),
        );
        return;
      }
      updateCharacter(character.id, {
        skills: draft.skills.map((skill) =>
          skill.id === id ? { ...skill, name } : skill,
        ),
      });
    },
    [character.id, draft.skills, editMode, updateCharacter, updateSkills],
  );

  const setSkillCharacteristic = React.useCallback(
    (id: string, code: CharacteristicCode | '') => {
      if (editMode) {
        updateSkills((prev) =>
          prev.map((skill) =>
            skill.id === id
              ? {
                  ...skill,
                  characteristic: code === '' ? undefined : code,
                }
              : skill,
          ),
        );
        return;
      }
      updateCharacter(character.id, {
        skills: draft.skills.map((skill) =>
          skill.id === id
            ? { ...skill, characteristic: code === '' ? undefined : code }
            : skill,
        ),
      });
    },
    [character.id, draft.skills, editMode, updateCharacter, updateSkills],
  );

  const setSkillNotes = React.useCallback(
    (id: string, notes: string) => {
      if (editMode) {
        updateSkills((prev) =>
          prev.map((skill) => (skill.id === id ? { ...skill, notes } : skill)),
        );
        return;
      }
      updateCharacter(character.id, {
        skills: draft.skills.map((skill) =>
          skill.id === id ? { ...skill, notes } : skill,
        ),
      });
    },
    [character.id, draft.skills, editMode, updateCharacter, updateSkills],
  );

  const removeSkill = React.useCallback(
    (id: string) => {
      updateSkills((prev) => prev.filter((skill) => skill.id !== id));
    },
    [updateSkills],
  );

  /**
   * Порядок — часть листа, но ручка перетаскивания есть только в правке:
   * в просмотре строки статичны, поэтому перестановка копится в черновике.
   */
  const reorderSkills = (from: number, to: number) => {
    updateSkills((prev) => moveItem(prev, from, to));
  };

  const reorderTalents = (from: number, to: number) => {
    updateTalents((prev) => moveItem(prev, from, to));
  };

  const handleSkillTrainingUpdate = (
    skillId: string,
    trainingKey: keyof Skill['training'],
    isChecked: boolean,
  ) => {
    const nextSkills = (skills: Skill[]) =>
      skills.map((skill) =>
        skill.id === skillId
          ? {
              ...skill,
              // Кумулятивность уровней — правило системы, а не UI: та же
              // функция зовётся из `derive` при записи листа.
              training: toggleTraining(skill.training, trainingKey, isChecked),
            }
          : skill,
      );
    if (editMode) {
      updateSkills(nextSkills);
      return;
    }
    updateCharacter(character.id, { skills: nextSkills(draft.skills) });
  };

  const setTalentNotes = (id: string, notes: string) => {
    if (editMode) {
      updateTalents((prev) =>
        prev.map((talent) =>
          talent.id === id ? { ...talent, notes } : talent,
        ),
      );
      return;
    }
    updateCharacter(character.id, {
      talents: draft.talents.map((talent) =>
        talent.id === id ? { ...talent, notes } : talent,
      ),
    });
  };

  const setTalentName = (id: string, name: string) => {
    updateTalents((prev) =>
      prev.map((talent) => (talent.id === id ? { ...talent, name } : talent)),
    );
  };

  const setTalentDescription = (id: string, description: string) => {
    updateTalents((prev) =>
      prev.map((talent) =>
        talent.id === id ? { ...talent, description } : talent,
      ),
    );
  };

  const removeTalent = (id: string) => {
    updateTalents((prev) => prev.filter((talent) => talent.id !== id));
  };

  /**
   * Add из просмотра: включает правку и добавляет пустую строку в черновик.
   * Строку добавляем без материализации старых умений: пустой Add не должен
   * переписывать лист, пока игрок не тронул сами умения.
   */
  const addEmptySkill = () => {
    if (readOnly) return;
    if (!editMode) setEditMode(true);
    setDraft((prev) => ({
      ...prev,
      skills: [
        ...prev.skills,
        {
          id: `new-skill-${Date.now()}`,
          name: '',
          characteristic: 'intelligence',
          notes: '',
          training: {
            skilled: false,
            plus10: false,
            plus20: false,
            plus30: false,
          },
        },
      ],
    }));
    // Пустая строка не ждёт паузы: save отфильтрует её и снимет dirty.
    flush();
  };

  const addEmptyTalent = () => {
    if (readOnly) return;
    if (!editMode) setEditMode(true);
    updateTalents((prev) => [
      ...prev,
      {
        id: `new-talent-${Date.now()}`,
        name: '',
        notes: '',
        description: undefined,
      },
    ]);
    flush();
  };

  const addSkill = () => {
    if (newSkillName.trim() === '') return;
    updateSkills((prev) => [
      ...prev,
      {
        id: `new-skill-${Date.now()}`,
        name: newSkillName.trim(),
        characteristic: newSkillChar as CharacteristicCode,
        notes: '',
        training: {
          skilled: false,
          plus10: false,
          plus20: false,
          plus30: false,
        },
      },
    ]);
    setNewSkillName('');
    setNewSkillChar('intelligence');
  };

  const addTalent = () => {
    if (newTalentName.trim() === '') return;
    updateTalents((prev) => [
      ...prev,
      {
        id: `new-talent-${Date.now()}`,
        name: newTalentName.trim(),
        notes: '',
        description: newTalentDescription.trim() || undefined,
      },
    ]);
    setNewTalentName('');
    setNewTalentDescription('');
  };

  // В правке старые умения показываются материализованными (характеристика из
  // суффикса названия — в поле), но в черновик попадают только при правке
  // самой строки.
  const currentSkills = React.useMemo(
    () => (editMode ? materializeSkills(draft.skills) : draft.skills),
    [editMode, draft.skills],
  );
  const currentTalents = draft.talents;
  const talentIds = currentTalents.map((talent) => talent.id);
  const talentLabels = Object.fromEntries(
    currentTalents.map((talent) => [talent.id, talent.name]),
  );

  const showSkills = !isPhoneView || activeCompactSection === 'skills-section';
  const showTalents =
    !isPhoneView || activeCompactSection === 'talents-section';

  return (
    <div
      id="skills-talents-content"
      className={cn('w-full space-y-6', styles.section)}
    >
      <div
        className={cn(
          'bg-card space-y-6 rounded-lg border',
          isCompactView ? 'p-3' : 'p-4 md:p-6',
        )}
      >
        {/* ==================== SKILLS SECTION ==================== */}
        {showSkills && (
          <Collapsible
            id="skills-section"
            open={isSkillsOpen}
            onOpenChange={setIsSkillsOpen}
            className="w-full"
          >
            <div className="mb-2 flex flex-row items-center justify-between">
              <SectionTrigger open={isSkillsOpen}>
                <h3 className="font-headline text-lg font-semibold">
                  {t('dh2.skills')}
                </h3>
              </SectionTrigger>
            </div>

            <CollapsibleContent className="w-full">
              <div className={cn(styles.skills, styles.skillsSingle)}>
                <SkillTable
                  skills={currentSkills}
                  editing={editMode}
                  compact={isCompactView}
                  hideNotes={hideNotes}
                  showPlus30={showPlus30}
                  onNameChange={setSkillName}
                  onCharacteristicChange={setSkillCharacteristic}
                  onTrainingChange={handleSkillTrainingUpdate}
                  onNotesChange={setSkillNotes}
                  onRemove={removeSkill}
                  onReorder={reorderSkills}
                />
              </div>
              {editMode ? (
                <div className="bg-background mt-4 flex flex-col gap-2 rounded-md border p-3">
                  <div className="flex gap-2">
                    <Input
                      placeholder={t('dh2.newSkillPlaceholder')}
                      value={newSkillName}
                      onChange={(e) => setNewSkillName(e.target.value)}
                      className="flex-grow"
                    />
                    <select
                      value={newSkillChar}
                      onChange={(e) => setNewSkillChar(e.target.value)}
                      aria-label={t('dh2.characteristic')}
                      className="border-input bg-background focus-visible:ring-ring flex h-9 w-20 shrink-0 rounded-md border px-2 py-1 text-sm shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none"
                    >
                      {CHARACTERISTICS.map((code) => (
                        <option
                          key={code}
                          value={code}
                          title={t(`dh2.${code}`)}
                        >
                          {characteristicLabel(code, t)}
                        </option>
                      ))}
                    </select>
                    <Button onClick={addSkill} size="sm">
                      <Plus className="mr-2 h-4 w-4" /> {t('common.add')}
                    </Button>
                  </div>
                </div>
              ) : (
                !readOnly && (
                  <div className="mt-4">
                    <Button
                      variant="outline"
                      onClick={addEmptySkill}
                      size="sm"
                      className="w-full"
                    >
                      <Plus className="mr-2 h-4 w-4" /> {t('common.add')}
                    </Button>
                  </div>
                )
              )}
            </CollapsibleContent>
          </Collapsible>
        )}

        {showSkills && showTalents && (
          <Separator className={cn(isPhoneView && 'hidden')} />
        )}

        {/* ==================== TALENTS & TRAITS SECTION ==================== */}
        {showTalents && (
          <Collapsible
            id="talents-section"
            open={isTalentsOpen}
            onOpenChange={setIsTalentsOpen}
            className="w-full"
          >
            <div className="mb-2 flex flex-row items-center justify-between">
              <SectionTrigger open={isTalentsOpen}>
                <h3 className="font-headline text-lg font-semibold">
                  {t('dh2.talentsAndTraits')}
                </h3>
              </SectionTrigger>
            </div>

            <CollapsibleContent className="w-full">
              {editMode ? (
                <div className="space-y-4">
                  <SortableRows
                    ids={talentIds}
                    labelById={talentLabels}
                    onReorder={reorderTalents}
                  >
                    <ul className="space-y-3">
                      {currentTalents.map((talent) => (
                        <SortableItem
                          as="li"
                          key={talent.id}
                          id={talent.id}
                          label={talent.name}
                          className="space-y-2 rounded-md border bg-transparent p-2"
                        >
                          {(handle) => (
                            <>
                              <div className="flex items-center gap-1">
                                {handle}
                                {!hideNotes && (
                                  <Popover>
                                    <PopoverTrigger asChild>
                                      <Button
                                        variant="ghost"
                                        size="icon-md"
                                        aria-label={`${t('common.notesFor')} ${talent.name}`}
                                        className={cn(
                                          'shrink-0',
                                          talent.notes && 'text-primary',
                                        )}
                                      >
                                        <InfoIcon className="h-4 w-4" />
                                      </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-64">
                                      <Label className="mb-2 block text-xs">
                                        {t('common.notesFor')} {talent.name}
                                      </Label>
                                      <Textarea
                                        defaultValue={talent.notes || ''}
                                        onBlur={(e) =>
                                          setTalentNotes(
                                            talent.id,
                                            e.target.value,
                                          )
                                        }
                                        placeholder={`${t('common.addNotes')}...`}
                                        className="mt-2 min-h-[100px] text-sm"
                                      />
                                    </PopoverContent>
                                  </Popover>
                                )}
                                <Input
                                  value={talent.name}
                                  placeholder={t('dh2.newTalentPlaceholder')}
                                  onChange={(e) =>
                                    setTalentName(talent.id, e.target.value)
                                  }
                                  className="h-9 flex-grow"
                                />
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  className="shrink-0"
                                  aria-label={
                                    talent.name
                                      ? `${t('common.delete')}: ${talent.name}`
                                      : t('common.delete')
                                  }
                                  onClick={() => removeTalent(talent.id)}
                                >
                                  <Trash2 className="text-destructive-soft-foreground h-4 w-4" />
                                </Button>
                              </div>
                              <Textarea
                                value={talent.description ?? ''}
                                onChange={(e) =>
                                  setTalentDescription(
                                    talent.id,
                                    e.target.value,
                                  )
                                }
                                placeholder={`${t('dh2.descriptionOptional')}`}
                                className="min-h-[60px] text-sm"
                              />
                            </>
                          )}
                        </SortableItem>
                      ))}
                    </ul>
                  </SortableRows>
                  <div className="space-y-2 rounded-md border bg-transparent p-2">
                    <Input
                      placeholder={t('dh2.newTalentPlaceholder')}
                      value={newTalentName}
                      onChange={(e) => setNewTalentName(e.target.value)}
                    />
                    <Textarea
                      placeholder={t('dh2.descriptionOptional')}
                      value={newTalentDescription}
                      onChange={(e) => setNewTalentDescription(e.target.value)}
                      className="min-h-[60px] text-sm"
                    />
                    <Button onClick={addTalent} className="w-full">
                      <Plus className="mr-2 h-4 w-4" /> {t('common.add')}
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className={styles.talents}>
                    {currentTalents.length > 0 ? (
                      <SortableRows
                        ids={talentIds}
                        labelById={talentLabels}
                        onReorder={reorderTalents}
                        layout="grid"
                      >
                        {/* В просмотре ручка приходит null: обёртки остаются
                            ради data-sortable-id и раскладки, а `{handle}`
                            ничего не добавляет и не сдвигает строку. */}
                        {currentTalents.map((talent) => (
                          <SortableItem
                            key={talent.id}
                            id={talent.id}
                            label={talent.name}
                            className="overflow-hidden rounded-md border bg-transparent"
                          >
                            {(handle) => (
                              <Collapsible>
                                <div
                                  className={cn(
                                    'flex items-start gap-1 p-2',
                                    isCompactView ? 'text-xs' : 'text-sm',
                                  )}
                                >
                                  {handle}
                                  {!hideNotes && (
                                    <Popover>
                                      <PopoverTrigger asChild>
                                        <Button
                                          variant="ghost"
                                          size="icon-xs"
                                          aria-label={`${t('common.notesFor')} ${talent.name}`}
                                          className={cn(
                                            'mt-0.5 shrink-0',
                                            talent.notes && 'text-primary',
                                          )}
                                        >
                                          <InfoIcon className="h-4 w-4" />
                                        </Button>
                                      </PopoverTrigger>
                                      <PopoverContent className="w-64">
                                        <Label className="mb-2 block text-xs">
                                          {t('common.notesFor')} {talent.name}
                                        </Label>
                                        <Textarea
                                          defaultValue={talent.notes || ''}
                                          onBlur={(e) =>
                                            setTalentNotes(
                                              talent.id,
                                              e.target.value,
                                            )
                                          }
                                          placeholder={`${t('common.addNotes')}...`}
                                          className="mt-2 min-h-[100px] text-sm"
                                        />
                                      </PopoverContent>
                                    </Popover>
                                  )}
                                  <div className="flex-grow">
                                    <RowTrigger>
                                      <p className="text-foreground flex-grow font-medium break-words">
                                        {talent.name}
                                      </p>
                                      {talent.description && (
                                        <ChevronDown className="ml-2 h-4 w-4 shrink-0 transition-transform duration-200" />
                                      )}
                                    </RowTrigger>
                                    {talent.description && (
                                      <CollapsibleContent className="pt-2">
                                        <p
                                          className={cn(
                                            'text-muted-foreground whitespace-pre-wrap',
                                            isCompactView
                                              ? 'text-xs'
                                              : 'text-sm',
                                          )}
                                        >
                                          {talent.description}
                                        </p>
                                      </CollapsibleContent>
                                    )}
                                  </div>
                                </div>
                              </Collapsible>
                            )}
                          </SortableItem>
                        ))}
                      </SortableRows>
                    ) : (
                      <p
                        className={cn(
                          'text-muted-foreground',
                          isCompactView ? 'text-xs' : 'text-sm',
                        )}
                      >
                        {t('dh2.noTalentsOrTraits')}
                      </p>
                    )}
                  </div>
                  {!readOnly && (
                    <div className="mt-4">
                      <Button
                        variant="outline"
                        onClick={addEmptyTalent}
                        size="sm"
                        className="w-full"
                      >
                        <Plus className="mr-2 h-4 w-4" /> {t('common.add')}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </CollapsibleContent>
          </Collapsible>
        )}
      </div>
    </div>
  );
}
