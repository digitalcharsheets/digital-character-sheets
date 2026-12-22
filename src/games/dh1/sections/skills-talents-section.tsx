// src/games/dh1/sections/skills-talents-section.tsx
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
  type DH1Character,
  type Skill,
  type Talent,
} from '../types';
import styles from './skills-talents.module.css';

/** Стабильные пустые списки: без них `source` менял бы ссылку каждый рендер. */
const NO_SKILLS: Skill[] = [];
const NO_TALENTS: Talent[] = [];

/** Одинаковые ли элементы по ссылкам — признак того, что патч ничего не меняет. */
function sameRefs<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

/**
 * Перестановка внутри одной категории умений (базовые/продвинутые): таблицы
 * показывают категорию отдельно, но массив `skills` общий. Порядок остальных
 * строк не меняется — иначе drag в одной таблице перетасовал бы соседнюю.
 */
function moveSkillSubset(
  all: readonly Skill[],
  type: Skill['type'],
  from: number,
  to: number,
): Skill[] {
  const subset = all.filter((skill) => skill.type === type);
  const moved = moveItem(subset, from, to);
  let index = 0;
  return all.map((skill) => (skill.type === type ? moved[index++] : skill));
}

interface SkillTableProps {
  skills: Skill[];
  editing: boolean;
  compact: boolean;
  hideNotes: boolean;
  showPlus30: boolean;
  /** Подсказка пустого имени: новый Add из просмотра приходит без названия. */
  namePlaceholder: string;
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
 * помечается подсказкой, в данные при этом ничего не пишется.
 */
const SkillTable = ({
  skills,
  editing,
  compact,
  hideNotes,
  showPlus30,
  namePlaceholder,
  onNameChange,
  onCharacteristicChange,
  onTrainingChange,
  onNotesChange,
  onRemove,
  onReorder,
}: SkillTableProps) => {
  const { t } = useTranslation();
  const { readOnly } = useCharacterContext();
  const skillIds = skills.map((skill) => skill.id);
  const labelsById = Object.fromEntries(
    skills.map((skill) => [skill.id, resolveSkillCharacteristic(skill).name]),
  );
  // Ручка есть только в правке: в просмотре её нет, и отдельная колонка
  // оставляла бы пустую полосу слева от названия. Обёртка SortableRow при
  // этом остаётся — на data-sortable-id держатся сценарии и раскладка.
  const showHandleColumn = editing && !readOnly;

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
                label: t('dh1.skilled'),
                checked: training.skilled,
                disabled: readOnly,
              },
              {
                key: 'plus10',
                label: '+10',
                checked: training.plus10,
                disabled: readOnly || !training.skilled,
              },
              {
                key: 'plus20',
                label: '+20',
                checked: training.plus20,
                disabled: readOnly || !training.plus10,
              },
              ...(showPlus30
                ? [
                    {
                      key: 'plus30' as const,
                      label: '+30',
                      checked: !!training.plus30,
                      disabled: readOnly || !training.plus20,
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
                        placeholder={namePlaceholder}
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
                        aria-label={t('dh1.characteristic')}
                        className="border-input bg-background focus-visible:ring-ring h-10 w-20 shrink-0 rounded-md border px-2 text-sm shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none"
                      >
                        <option value="">—</option>
                        {CHARACTERISTICS.map((option) => (
                          <option
                            key={option}
                            value={option}
                            title={t(`dh1.${option}`)}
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
              {showHandleColumn && (
                <TableHead className="w-8 p-0" aria-hidden />
              )}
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
                title={t('dh1.characteristic')}
              >
                {t('dh1.characteristicShort')}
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
                aria-label={t('dh1.skilled')}
                title={t('dh1.skilled')}
              >
                {compact ? (
                  <Check aria-hidden className="mx-auto h-3.5 w-3.5" />
                ) : (
                  t('dh1.skilledShort')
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
                      {showHandleColumn && (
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
                            placeholder={namePlaceholder}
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
                            aria-label={t('dh1.characteristic')}
                            className="border-input bg-background focus-visible:ring-ring h-8 w-20 rounded-md border px-1 text-xs shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none"
                          >
                            <option value="">—</option>
                            {CHARACTERISTICS.map((option) => (
                              <option
                                key={option}
                                value={option}
                                title={t(`dh1.${option}`)}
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
                                ? t('dh1.characteristicFromName')
                                : t(`dh1.${code}`)
                            }
                          >
                            {characteristicLabel(code, t)}
                          </span>
                        ) : unknownSuffix ? (
                          <span
                            className="text-muted-foreground text-xs"
                            title={t('dh1.characteristicFromName')}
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
                          disabled={readOnly}
                          aria-label={`${displayName}: ${t('dh1.skilled')}`}
                          onCheckedChange={(c) =>
                            onTrainingChange(skill.id, 'skilled', !!c)
                          }
                        />
                      </TableCell>
                      <TableCell className={trainingCell(false)}>
                        <Checkbox
                          className="align-middle"
                          checked={training.plus10}
                          disabled={readOnly || !training.skilled}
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
                          disabled={readOnly || !training.plus10}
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
                            disabled={readOnly || !training.plus20}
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
  character: DH1Character;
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

  const [newBasicSkillName, setNewBasicSkillName] = React.useState('');
  const [newBasicSkillChar, setNewBasicSkillChar] =
    React.useState<string>('agility');
  const [newAdvancedSkillName, setNewAdvancedSkillName] = React.useState('');
  const [newAdvancedSkillChar, setNewAdvancedSkillChar] =
    React.useState<string>('intelligence');
  const [newTalentName, setNewTalentName] = React.useState('');
  const [newTalentDescription, setNewTalentDescription] = React.useState('');

  // ─── LANDMARK: CAPABILITY_PLUS30_COLUMN ───
  // Колонка +30 существует только во 2-й редакции; редакция приходит из
  // модуля (systemId), переключателя в UI больше нет.
  const showPlus30 = getDarkHeresyCapabilities().plus30;

  const skillsSource = character.skills ?? NO_SKILLS;
  const talentsSource = character.talents ?? NO_TALENTS;

  const skillsDraft = useSectionDraft<Skill[]>({
    source: skillsSource,
    syncKey: character.id,
    save: (value) => {
      // Пустое имя — нетронутый Add: не уходит в файл. Сравнение по ссылкам
      // отсекает случай, когда в черновике только пустые новые строки.
      const next = value.filter((skill) => skill.name.trim() !== '');
      if (sameRefs(next, skillsSource)) return;
      updateCharacter(character.id, { skills: next });
    },
  });

  const talentsDraft = useSectionDraft<Talent[]>({
    source: talentsSource,
    syncKey: character.id,
    save: (value) => {
      const next = value.filter((talent) => talent.name.trim() !== '');
      if (sameRefs(next, talentsSource)) return;
      updateCharacter(character.id, { talents: next });
    },
  });

  const skills = skillsDraft.draft;
  const talents = talentsDraft.draft;

  /**
   * В правке любая правка умений начинается с материализованного списка:
   * характеристика из суффикса названия переезжает в поле и уходит в файл
   * только вместе с явной правкой. В просмотре список остаётся как есть —
   * суффикс там только отображается.
   */
  const withSkills = (updater: (prev: Skill[]) => Skill[]) => {
    if (readOnly) return;
    skillsDraft.setDraft((prev) =>
      updater(editMode ? materializeSkills(prev) : prev),
    );
    if (!editMode) skillsDraft.flush();
  };

  const withTalents = (updater: (prev: Talent[]) => Talent[]) => {
    if (readOnly) return;
    talentsDraft.setDraft(updater);
    if (!editMode) talentsDraft.flush();
  };

  const setSkillName = (id: string, name: string) => {
    withSkills((prev) =>
      prev.map((skill) => (skill.id === id ? { ...skill, name } : skill)),
    );
  };

  const setSkillCharacteristic = (
    id: string,
    code: CharacteristicCode | '',
  ) => {
    withSkills((prev) =>
      prev.map((skill) =>
        skill.id === id
          ? {
              ...skill,
              characteristic: code === '' ? undefined : code,
            }
          : skill,
      ),
    );
  };

  const setSkillNotes = (id: string, notes: string) => {
    withSkills((prev) =>
      prev.map((skill) => (skill.id === id ? { ...skill, notes } : skill)),
    );
  };

  const removeSkill = (id: string) => {
    withSkills((prev) => prev.filter((skill) => skill.id !== id));
  };

  /**
   * Порядок умений и талантов меняется только в правке: он копится в
   * черновике секции и уходит автосохранением.
   */
  const reorderSkills = (type: Skill['type']) => (from: number, to: number) => {
    withSkills((prev) => moveSkillSubset(prev, type, from, to));
  };

  const reorderTalents = (from: number, to: number) => {
    withTalents((prev) => moveItem(prev, from, to));
  };

  const updateTalentNotes = (id: string, notes: string) => {
    withTalents((prev) =>
      prev.map((talent) => (talent.id === id ? { ...talent, notes } : talent)),
    );
  };

  const setTalentName = (id: string, name: string) => {
    withTalents((prev) =>
      prev.map((talent) => (talent.id === id ? { ...talent, name } : talent)),
    );
  };

  const setTalentDescription = (id: string, description: string) => {
    withTalents((prev) =>
      prev.map((talent) =>
        talent.id === id ? { ...talent, description } : talent,
      ),
    );
  };

  const removeTalent = (id: string) => {
    withTalents((prev) => prev.filter((talent) => talent.id !== id));
  };

  const currentTalents = talents;
  const talentIds = currentTalents.map((talent) => talent.id);
  const talentLabels = Object.fromEntries(
    currentTalents.map((talent) => [talent.id, talent.name]),
  );

  const handleSkillTrainingUpdate = (
    skillId: string,
    trainingKey: keyof Skill['training'],
    isChecked: boolean,
  ) => {
    withSkills((prev) =>
      prev.map((s) => {
        if (s.id !== skillId) return s;
        // Кумулятивность уровней — правило системы, а не UI: та же функция
        // зовётся из `derive` при записи листа.
        return {
          ...s,
          training: toggleTraining(s.training, trainingKey, isChecked),
        };
      }),
    );
  };

  const addBasicSkill = () => {
    if (newBasicSkillName.trim() !== '') {
      withSkills((prev) => [
        ...prev,
        {
          id: `new-skill-${Date.now()}`,
          name: newBasicSkillName.trim(),
          characteristic: newBasicSkillChar as CharacteristicCode,
          notes: '',
          type: 'basic',
          training: {
            skilled: false,
            plus10: false,
            plus20: false,
            plus30: false,
          },
        },
      ]);
      setNewBasicSkillName('');
      setNewBasicSkillChar('agility');
    }
  };

  const addAdvancedSkill = () => {
    if (newAdvancedSkillName.trim() !== '') {
      withSkills((prev) => [
        ...prev,
        {
          id: `new-skill-${Date.now()}`,
          name: newAdvancedSkillName.trim(),
          characteristic: newAdvancedSkillChar as CharacteristicCode,
          notes: '',
          type: 'advanced',
          training: {
            skilled: false,
            plus10: false,
            plus20: false,
            plus30: false,
          },
        },
      ]);
      setNewAdvancedSkillName('');
      setNewAdvancedSkillChar('intelligence');
    }
  };

  /**
   * Add в просмотре: кнопка включает общую правку и кладёт в черновик
   * пустую строку нужной категории; имя заполняется уже в таблице.
   */
  const addEmptySkill = (type: Skill['type']) => {
    if (readOnly) return;
    if (!editMode) {
      setEditMode(true);
      setIsSkillsOpen(true);
    }
    skillsDraft.setDraft((prev) => [
      ...prev,
      {
        id: `new-skill-${Date.now()}`,
        name: '',
        characteristic: type === 'basic' ? 'agility' : 'intelligence',
        notes: '',
        type,
        training: {
          skilled: false,
          plus10: false,
          plus20: false,
          plus30: false,
        },
      },
    ]);
    // Пустая строка не должна копить dirty: save её отфильтрует, а выход из
    // правки заберёт reset. Иначе быстрый «Готово» поднял бы диалог.
    skillsDraft.flush();
  };

  const addTalent = () => {
    if (newTalentName.trim() !== '') {
      withTalents((prev) => [
        ...prev,
        {
          id: `new-talent-${Date.now()}`,
          name: newTalentName,
          notes: '',
          description: newTalentDescription.trim() || undefined,
        },
      ]);
      setNewTalentName('');
      setNewTalentDescription('');
    }
  };

  /** Add таланта в просмотре: включает правку и создаёт пустую строку. */
  const addEmptyTalent = () => {
    if (readOnly) return;
    if (!editMode) {
      setEditMode(true);
      setIsTalentsOpen(true);
    }
    talentsDraft.setDraft((prev) => [
      ...prev,
      {
        id: `new-talent-${Date.now()}`,
        name: '',
        notes: '',
        description: undefined,
      },
    ]);
    // Пустая строка не копит dirty: save её отфильтрует, reset уберёт.
    talentsDraft.flush();
  };

  const currentSkills = editMode ? materializeSkills(skills) : skills;
  const basicSkills = currentSkills.filter((s) => s.type === 'basic');
  const advancedSkills = currentSkills.filter((s) => s.type === 'advanced');
  // Пустая категория не должна оставлять пустую колонку: одна таблица
  // занимает всю ширину, две — только когда обе непустые. Владельцу
  // категории видны всегда: в просмотре в пустой категории живёт Add, в
  // правке — форма добавления.
  const showBasic =
    basicSkills.length > 0 ||
    advancedSkills.length === 0 ||
    editMode ||
    !readOnly;
  const showAdvanced = advancedSkills.length > 0 || editMode || !readOnly;
  const singleSkillColumn =
    basicSkills.length === 0 || advancedSkills.length === 0;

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
                  {t('common.skills')}
                </h3>
              </SectionTrigger>
            </div>

            <CollapsibleContent className="w-full">
              <div
                className={cn(
                  styles.skills,
                  singleSkillColumn && styles.skillsSingle,
                )}
              >
                {/* BASIC SKILLS */}
                {showBasic && (
                  <div>
                    <h4 className="text-muted-foreground mb-2 font-semibold">
                      {t('dh1.basic')} ({basicSkills.length})
                    </h4>
                    <SkillTable
                      skills={basicSkills}
                      editing={editMode}
                      compact={isCompactView}
                      hideNotes={hideNotes}
                      showPlus30={showPlus30}
                      namePlaceholder={t('dh1.basic')}
                      onNameChange={setSkillName}
                      onCharacteristicChange={setSkillCharacteristic}
                      onTrainingChange={handleSkillTrainingUpdate}
                      onNotesChange={setSkillNotes}
                      onRemove={removeSkill}
                      onReorder={reorderSkills('basic')}
                    />
                    {!readOnly && !editMode && (
                      <div className="mt-4">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => addEmptySkill('basic')}
                        >
                          <Plus className="mr-2 h-4 w-4" /> {t('common.add')}{' '}
                          {t('dh1.basic')}
                        </Button>
                      </div>
                    )}
                    {!readOnly && editMode && (
                      <div className="bg-background mt-4 flex flex-col gap-2 rounded-md border p-3">
                        <div className="flex gap-2">
                          <Input
                            placeholder={t('dh1.basic')}
                            value={newBasicSkillName}
                            onChange={(e) =>
                              setNewBasicSkillName(e.target.value)
                            }
                            className="flex-grow"
                          />
                          <select
                            value={newBasicSkillChar}
                            onChange={(e) =>
                              setNewBasicSkillChar(e.target.value)
                            }
                            aria-label={t('dh1.characteristic')}
                            className="border-input bg-background focus-visible:ring-ring flex h-9 w-20 shrink-0 rounded-md border px-2 py-1 text-sm shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none"
                          >
                            {CHARACTERISTICS.map((code) => (
                              <option
                                key={code}
                                value={code}
                                title={t(`dh1.${code}`)}
                              >
                                {characteristicLabel(code, t)}
                              </option>
                            ))}
                          </select>
                          <Button onClick={addBasicSkill} size="sm">
                            <Plus className="mr-2 h-4 w-4" /> {t('common.add')}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* ADVANCED SKILLS */}
                {showAdvanced && (
                  <div>
                    <h4 className="text-muted-foreground mb-2 font-semibold">
                      {t('dh1.advanced')} ({advancedSkills.length})
                    </h4>
                    <SkillTable
                      skills={advancedSkills}
                      editing={editMode}
                      compact={isCompactView}
                      hideNotes={hideNotes}
                      showPlus30={showPlus30}
                      namePlaceholder={t('dh1.advanced')}
                      onNameChange={setSkillName}
                      onCharacteristicChange={setSkillCharacteristic}
                      onTrainingChange={handleSkillTrainingUpdate}
                      onNotesChange={setSkillNotes}
                      onRemove={removeSkill}
                      onReorder={reorderSkills('advanced')}
                    />
                    {!readOnly && !editMode && (
                      <div className="mt-4">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => addEmptySkill('advanced')}
                        >
                          <Plus className="mr-2 h-4 w-4" /> {t('common.add')}{' '}
                          {t('dh1.advanced')}
                        </Button>
                      </div>
                    )}
                    {!readOnly && editMode && (
                      <div className="bg-background mt-4 flex flex-col gap-2 rounded-md border p-3">
                        <div className="flex gap-2">
                          <Input
                            placeholder={t('dh1.advanced')}
                            value={newAdvancedSkillName}
                            onChange={(e) =>
                              setNewAdvancedSkillName(e.target.value)
                            }
                            className="flex-grow"
                          />
                          <select
                            value={newAdvancedSkillChar}
                            onChange={(e) =>
                              setNewAdvancedSkillChar(e.target.value)
                            }
                            aria-label={t('dh1.characteristic')}
                            className="border-input bg-background focus-visible:ring-ring flex h-9 w-20 shrink-0 rounded-md border px-2 py-1 text-sm shadow-sm transition-colors focus-visible:ring-1 focus-visible:outline-none"
                          >
                            {CHARACTERISTICS.map((code) => (
                              <option
                                key={code}
                                value={code}
                                title={t(`dh1.${code}`)}
                              >
                                {characteristicLabel(code, t)}
                              </option>
                            ))}
                          </select>
                          <Button onClick={addAdvancedSkill} size="sm">
                            <Plus className="mr-2 h-4 w-4" /> {t('common.add')}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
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
                  {t('dh1.talentsAndTraits')}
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
                                          updateTalentNotes(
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
                                  placeholder={t('dh1.newTalentPlaceholder')}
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
                                value={talent.description || ''}
                                onChange={(e) =>
                                  setTalentDescription(
                                    talent.id,
                                    e.target.value,
                                  )
                                }
                                placeholder={`${t('common.description')}...`}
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
                      placeholder={t('dh1.newTalentPlaceholder')}
                      value={newTalentName}
                      onChange={(e) => setNewTalentName(e.target.value)}
                    />
                    <Textarea
                      placeholder={t('dh1.descriptionOptional')}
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
                                          updateTalentNotes(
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
                                          isCompactView ? 'text-xs' : 'text-sm',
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
                      {t('dh1.noTalentsOrTraits')}
                    </p>
                  )}
                  {!readOnly && (
                    <div className="mt-4">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={addEmptyTalent}
                      >
                        <Plus className="mr-2 h-4 w-4" /> {t('common.add')}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </CollapsibleContent>
          </Collapsible>
        )}
      </div>
    </div>
  );
}
