'use client';

import * as React from 'react';

import { BookOpen, Lock, Minus, Plus, ScrollText } from 'lucide-react';

import { AddButton } from '@/components/ui/add-button';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChoiceDialog } from '@/components/ui/choice-dialog';
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  ConditionsList,
  ExperienceLogSheet,
  NarrativeSheet,
  useCharacterContext,
  useSectionDraft,
  useSheetCollapse,
  useTranslation,
  type ConditionsLabels,
} from '@/games/plugin-host';
import { cn } from '@/lib/utils';

import {
  CAREER_KEYS,
  DIVINATIONS,
  HOME_WORLD_KEYS,
  QUIRK_KEYS,
  VARIANT_KEYS,
  WORLD_VARIANT_LABELS,
  WORLD_VARIANTS_BY_HOMEWORLD,
} from '../dark-heresy-data';
import {
  careerRankGraph,
  rankStateForCharacter,
  requiredGenderForCareer,
  type RankFork,
  type RankNode,
} from '../dark-heresy-ranks';
import {
  divinationEffectLabel,
  divinationKey,
  divinationLabel,
} from '../divination-i18n';
import { dh1ExperienceRows, removeDh1ExperienceEntry } from '../experience';
import { isCreationFieldLocked } from '../field-policy';
import { genderLabel, genderOptions, toGenderCode } from '../gender';
import { SectionTrigger } from '../kit';
import {
  DarkHeresyCareerPaths,
  type DH1Character,
  type DH1ExperienceEntry,
} from '../types';
import styles from './info-progression-section.module.css';

// Стабильные пустые значения: `source` черновиков не должен меняться по
// ссылке на каждом рендере.
const NO_CONDITIONS: NonNullable<DH1Character['conditions']> = [];
const NO_EXPERIENCE_LOG: DH1ExperienceEntry[] = [];
const NO_RANK_CHOICES: NonNullable<DH1Character['rankChoices']> = {};
const EMPTY_IDENTITY: NonNullable<DH1Character['identity']> = {};
const EMPTY_DIVINATION_TEXT: NonNullable<DH1Character['divinationText']> = {};

/** Одинаковые ли элементы по ссылкам — признак того, что патч ничего не меняет. */
function sameRefs<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

function sameLocalizedText(
  a: NonNullable<DH1Character['divinationText']>,
  b: NonNullable<DH1Character['divinationText']>,
): boolean {
  return a === b || (a.en === b.en && a.ru === b.ru);
}

function sameIdentity(
  a: NonNullable<DH1Character['identity']>,
  b: NonNullable<DH1Character['identity']>,
): boolean {
  return (
    a.gender === b.gender &&
    a.build === b.build &&
    a.handedness === b.handedness
  );
}

function samePsy(a: DH1Character['psy'], b: DH1Character['psy']): boolean {
  if (a === b) return true;
  if (
    a?.rating !== b?.rating ||
    a?.discipline !== b?.discipline ||
    a?.testedAgainst !== b?.testedAgainst
  ) {
    return false;
  }
  const left = a?.powers ?? [];
  const right = b?.powers ?? [];
  if (left.length !== right.length) return false;
  return left.every(
    (power, index) =>
      power.id === right[index]?.id &&
      power.name === right[index]?.name &&
      power.threshold === right[index]?.threshold &&
      power.notes === right[index]?.notes,
  );
}

type InfoDraft = {
  name: string;
  quirk: string;
  height: string;
  weight: string;
  age: string;
  skinColor: string;
  hairColor: string;
  eyeColor: string;
  identity: NonNullable<DH1Character['identity']>;
  homeWorld: DH1Character['homeWorld'];
  worldVariant: string;
  careerPath: DH1Character['careerPath'];
  divination: string;
  divinationEffect: string;
  divinationText: NonNullable<DH1Character['divinationText']>;
  psy: DH1Character['psy'];
};

type ProgressionDraft = {
  experience: number;
  totalExpSpent: number;
  experienceLog: DH1ExperienceEntry[];
  rankChoices: NonNullable<DH1Character['rankChoices']>;
};

// Наборы состояний объявляет редакция: компонент в ядре принимает их
// пропсами и не знает ни одного значения.
const CONDITION_KINDS = [
  'disorder',
  'corruption',
  'mutation',
  'rudiment',
  'implant',
  'blessing',
] as const;

/**
 * Положительные эффекты: бейдж подкрашивается иначе, чтобы список
 * «Состояний» не читался как сплошной список проблем. Сами типы объявляет
 * редакция, компонент в ядре только принимает список.
 */
const POSITIVE_CONDITION_KINDS = ['implant', 'blessing'] as const;

const CONDITION_SOURCES = ['manual', 'divination', 'legacy'] as const;

const DetailField = ({
  label,
  value,
  sample,
  editing,
  type = 'text',
  onChange,
  onBlur,
  isCompactView,
}: {
  label: string;
  value: string | number;
  /** Текст — образец, а не замороженная фраза игрока. */
  sample?: boolean;
  editing: boolean;
  type?: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onBlur?: (e: React.FocusEvent<HTMLInputElement>) => void;
  isCompactView: boolean;
}) => {
  const id = React.useId();
  const { t } = useTranslation();
  return (
    <div className="space-y-1">
      <Label
        htmlFor={editing ? id : undefined}
        className={cn(
          'text-muted-foreground text-xs',
          isCompactView && 'text-10px',
        )}
      >
        {label}
      </Label>
      {editing ? (
        <Input
          id={id}
          defaultValue={value}
          type={type}
          onChange={onChange}
          onBlur={onBlur}
          className="h-8"
        />
      ) : (
        <p
          className={cn(
            'text-sm font-medium break-words',
            isCompactView && 'text-xs',
          )}
        >
          {value || '-'}
          {sample && value ? (
            <span className="text-muted-foreground text-10px ml-1 uppercase">
              {t('dh1.sampleBadge')}
            </span>
          ) : null}
        </p>
      )}
    </div>
  );
};

/**
 * Поле создания: пока пусто и идёт редактирование — Select; как только
 * значение задано — read-only с замком «выбрано при создании». Заполнение
 * только записывает поле, производные не пересчитываются.
 */
const CreationField = ({
  label,
  value,
  sample,
  selectedValue,
  placeholder,
  editing,
  locked,
  disabled,
  isCompactView,
  options,
  onSelect,
  lockHintKey,
  warning,
}: {
  label: string;
  value: string;
  /** Текст — образец, а не замороженная фраза игрока. */
  sample?: boolean;
  /** Сырое значение для предвыбора в Select (не локализованная подпись). */
  selectedValue?: string;
  placeholder: string;
  editing: boolean;
  locked: boolean;
  disabled?: boolean;
  isCompactView: boolean;
  options: readonly { value: string; label: string }[];
  onSelect: (next: string) => void;
  /** Подсказка к замку; по умолчанию «выбрано при создании». */
  lockHintKey?: string;
  /** Предупреждение под полем (конфликт книжного ограничения). */
  warning?: string;
}) => {
  const { t } = useTranslation();
  const lockHint = t(lockHintKey ?? 'dh1.chosenAtCreation');

  return (
    <div className="space-y-1">
      <Label
        className={cn(
          'text-muted-foreground text-xs',
          isCompactView && 'text-10px',
        )}
      >
        <span className="inline-flex items-center gap-1">
          {label}
          {locked && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  role="img"
                  tabIndex={0}
                  aria-label={lockHint}
                  data-testid="creation-lock"
                >
                  <Lock className="h-3 w-3" />
                </span>
              </TooltipTrigger>
              <TooltipContent side="top">{lockHint}</TooltipContent>
            </Tooltip>
          )}
        </span>
      </Label>
      {locked || !editing ? (
        <p
          className={cn(
            'text-sm font-medium break-words',
            !locked && !value && 'text-muted-foreground',
            isCompactView && 'text-xs',
          )}
        >
          {value || '-'}
          {sample && value ? (
            <span className="text-muted-foreground text-10px ml-1 uppercase">
              {t('dh1.sampleBadge')}
            </span>
          ) : null}
        </p>
      ) : (
        <Select
          value={selectedValue ?? ''}
          onValueChange={onSelect}
          disabled={disabled}
        >
          <SelectTrigger className="h-8" aria-label={label}>
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {warning && (
        <p className="text-destructive-soft-foreground text-xs">{warning}</p>
      )}
    </div>
  );
};

/** Список свободных строк (черты, мутации, силы) ↔ строка через запятую. */
function formatNames(entries?: { name: string }[]): string {
  return (entries ?? []).map((entry) => entry.name).join(', ');
}

function parseNames(value: string) {
  return value
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name, index) => ({ id: `entry-${index + 1}`, name }));
}

/** Компактный блок полей листа: заголовок + сетка DetailField. */
const MetaBlock = ({
  title,
  collapsible = false,
  storageId,
  children,
}: {
  title: string;
  /** Заголовок можно свернуть: блок остаётся в дереве, контент прячется. */
  collapsible?: boolean;
  /**
   * Стабильный id для запоминания свёрнутости между перезагрузками. Нужен
   * каждому `collapsible`-блоку; у нескладываемого ключ не читается.
   */
  storageId?: string;
  children: React.ReactNode;
}) => {
  const [open, setOpen] = useSheetCollapse(storageId ?? 'info-static');
  const header = (
    <div className="flex items-center justify-between gap-2">
      {collapsible ? (
        <SectionTrigger open={open} variant="label">
          <h4 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
            {title}
          </h4>
        </SectionTrigger>
      ) : (
        <h4 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
          {title}
        </h4>
      )}
    </div>
  );
  const content = <div className={styles.metaGrid}>{children}</div>;
  if (!collapsible) {
    return (
      <div className={cn(styles.metaBlock, 'space-y-2')}>
        {header}
        {content}
      </div>
    );
  }
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn(styles.metaBlock, 'space-y-2')}
    >
      {header}
      <CollapsibleContent>{content}</CollapsibleContent>
    </Collapsible>
  );
};

interface SectionProps {
  character: DH1Character;
  isCompactView: boolean;
  /** Телефонная подача: только она прячет соседние секции (компакт — нет). */
  isPhoneView: boolean;
  activeCompactSection?: string;
  /** Импортированный лист проверяется: creation-замки временно открыты. */
  creationReview?: boolean;
}

export const InfoSection = ({
  character,
  isCompactView,
  isPhoneView,
  activeCompactSection,
  creationReview,
}: SectionProps) => {
  const { updateCharacter, editMode, readOnly, shareAccess } =
    useCharacterContext();
  const { t, language } = useTranslation();
  const [isBackstoryOpen, setIsBackstoryOpen] = React.useState(false);

  // ─── LANDMARK: INFO DRAFT ───
  // Паспортные поля и условия правятся в одном черновике секции: в правке
  // копятся до автосохранения, в просмотре условия ещё и переставляются
  // сразу. Чужие поля (заметки, предыстория) сюда не входят.
  const infoSource = React.useMemo<InfoDraft>(
    () => ({
      name: character.name,
      quirk: character.quirk ?? '',
      height: character.height ?? '',
      weight: character.weight ?? '',
      age: character.age ?? '',
      skinColor: character.skinColor ?? '',
      hairColor: character.hairColor ?? '',
      eyeColor: character.eyeColor ?? '',
      identity: character.identity ?? EMPTY_IDENTITY,
      homeWorld: character.homeWorld ?? '',
      worldVariant: character.worldVariant ?? '',
      careerPath: character.careerPath ?? '',
      divination: character.divination ?? '',
      divinationEffect: character.divinationEffect ?? '',
      divinationText: character.divinationText ?? EMPTY_DIVINATION_TEXT,
      psy: character.psy,
    }),
    [
      character.name,
      character.quirk,
      character.height,
      character.weight,
      character.age,
      character.skinColor,
      character.hairColor,
      character.eyeColor,
      character.identity,
      character.homeWorld,
      character.worldVariant,
      character.careerPath,
      character.divination,
      character.divinationEffect,
      character.divinationText,
      character.psy,
    ],
  );

  const infoDraft = useSectionDraft<InfoDraft>({
    source: infoSource,
    syncKey: character.id,
    save: (value) => {
      // Пишем только изменённые поля: чужие правки листа (заметки,
      // предыстория, опыт) не должны перетираться устаревшим снимком.
      const patch: Partial<DH1Character> = {};
      if (value.name !== infoSource.name) patch.name = value.name;
      if (value.quirk !== infoSource.quirk) patch.quirk = value.quirk;
      if (value.height !== infoSource.height) patch.height = value.height;
      if (value.weight !== infoSource.weight) patch.weight = value.weight;
      if (value.age !== infoSource.age) patch.age = value.age;
      if (value.skinColor !== infoSource.skinColor)
        patch.skinColor = value.skinColor;
      if (value.hairColor !== infoSource.hairColor)
        patch.hairColor = value.hairColor;
      if (value.eyeColor !== infoSource.eyeColor)
        patch.eyeColor = value.eyeColor;
      if (!sameIdentity(value.identity, infoSource.identity))
        patch.identity = value.identity;
      if (value.homeWorld !== infoSource.homeWorld)
        patch.homeWorld = value.homeWorld;
      if (value.worldVariant !== infoSource.worldVariant)
        patch.worldVariant = value.worldVariant;
      if (value.careerPath !== infoSource.careerPath)
        patch.careerPath = value.careerPath;
      if (value.divination !== infoSource.divination)
        patch.divination = value.divination;
      if (value.divinationEffect !== infoSource.divinationEffect)
        patch.divinationEffect = value.divinationEffect;
      if (!sameLocalizedText(value.divinationText, infoSource.divinationText))
        patch.divinationText = value.divinationText;
      if (!samePsy(value.psy, infoSource.psy)) patch.psy = value.psy;
      if (Object.keys(patch).length === 0) return;
      updateCharacter(character.id, patch);
    },
  });
  const info = infoDraft.draft;

  const conditionsSource = character.conditions ?? NO_CONDITIONS;
  const conditionsDraft = useSectionDraft<
    NonNullable<DH1Character['conditions']>
  >({
    source: conditionsSource,
    syncKey: character.id,
    save: (value) => {
      // Пустое имя — нетронутый Add: в файл не уходит.
      const next = value.filter((condition) => condition.name.trim() !== '');
      if (sameRefs(next, conditionsSource)) return;
      updateCharacter(character.id, { conditions: next });
    },
  });

  const commitConditions = (next: NonNullable<DH1Character['conditions']>) => {
    if (readOnly) return;
    conditionsDraft.setDraft(next);
    // Add из просмотра включает правку, но черновик этого рендера ещё видит
    // просмотр: flush сразу отбрасывает пустую строку (save её отфильтрует).
    // Остальные правки и перестановка идут только в editMode и копятся.
    if (!editMode) conditionsDraft.flush();
  };

  const updateInfo = (updater: (prev: InfoDraft) => InfoDraft) => {
    if (readOnly) return;
    infoDraft.setDraft(updater);
  };

  const careerGenderLock = requiredGenderForCareer(info.careerPath);
  const genderConflict =
    Boolean(careerGenderLock) &&
    Boolean(info.identity.gender) &&
    info.identity.gender !== careerGenderLock;

  const conditionLabels: ConditionsLabels = React.useMemo(
    () => ({
      title: '',
      add: t('dh1.conditions.add'),
      empty: t('dh1.conditions.empty'),
      name: t('dh1.conditions.name'),
      kind: t('dh1.conditions.kind'),
      severity: t('dh1.conditions.severity'),
      effect: t('dh1.conditions.effect'),
      notes: t('dh1.conditions.notes'),
      source: t('dh1.conditions.source'),
      remove: t('dh1.conditions.remove'),
      kindLabels: {
        disorder: t('dh1.conditions.kind.disorder'),
        corruption: t('dh1.conditions.kind.corruption'),
        mutation: t('dh1.conditions.kind.mutation'),
        rudiment: t('dh1.conditions.kind.rudiment'),
        implant: t('dh1.conditions.kind.implant'),
        blessing: t('dh1.conditions.kind.blessing'),
      },
      sourceLabels: {
        manual: t('dh1.conditions.source.manual'),
        divination: t('dh1.conditions.source.divination'),
        legacy: t('dh1.conditions.source.legacy'),
      },
    }),
    [t],
  );

  const worldVariantLabel = React.useMemo(() => {
    if (!info.homeWorld) return t('dh1.waitingHomeWorld');
    const key = WORLD_VARIANT_LABELS[info.homeWorld];
    return key ? t(key) : t('dh1.worldVariant');
  }, [info.homeWorld, t]);

  const showInfo = !isPhoneView || activeCompactSection === 'info-section';
  if (!showInfo) return null;

  return (
    <Card>
      <CardHeader
        className={cn(
          'flex flex-row items-center justify-between px-6 pt-3 pb-6',
          isCompactView && 'px-4 pt-2 pb-4',
        )}
      >
        <CardTitle
          className={cn(
            'font-headline',
            isCompactView ? 'text-lg' : 'text-2xl',
          )}
        >
          {t('common.info')}
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        <TooltipProvider delayDuration={150}>
          <div className="space-y-5">
            <MetaBlock
              title={t('dh1.personalSection')}
              collapsible
              storageId="info-personal"
            >
              <DetailField
                label={t('common.characterName')}
                value={info.name}
                editing={editMode}
                onBlur={(e) =>
                  updateInfo((prev) => ({ ...prev, name: e.target.value }))
                }
                isCompactView={isCompactView}
              />
              <DetailField
                label={t('dh1.quirk')}
                value={
                  info.quirk ? t(QUIRK_KEYS[info.quirk] || info.quirk) : ''
                }
                editing={editMode}
                onBlur={(e) =>
                  updateInfo((prev) => ({ ...prev, quirk: e.target.value }))
                }
                isCompactView={isCompactView}
              />
              <DetailField
                label={t('common.height')}
                value={info.height}
                editing={editMode}
                onBlur={(e) =>
                  updateInfo((prev) => ({ ...prev, height: e.target.value }))
                }
                isCompactView={isCompactView}
              />
              <DetailField
                label={t('common.weight')}
                value={info.weight}
                editing={editMode}
                onBlur={(e) =>
                  updateInfo((prev) => ({ ...prev, weight: e.target.value }))
                }
                isCompactView={isCompactView}
              />
              <DetailField
                label={t('common.age')}
                value={info.age}
                editing={editMode}
                onBlur={(e) =>
                  updateInfo((prev) => ({ ...prev, age: e.target.value }))
                }
                isCompactView={isCompactView}
              />
              <DetailField
                label={t('dh1.skinColor')}
                value={info.skinColor}
                editing={editMode}
                onBlur={(e) =>
                  updateInfo((prev) => ({
                    ...prev,
                    skinColor: e.target.value,
                  }))
                }
                isCompactView={isCompactView}
              />
              <DetailField
                label={t('dh1.hairColor')}
                value={info.hairColor}
                editing={editMode}
                onBlur={(e) =>
                  updateInfo((prev) => ({
                    ...prev,
                    hairColor: e.target.value,
                  }))
                }
                isCompactView={isCompactView}
              />
              <DetailField
                label={t('dh1.eyeColor')}
                value={info.eyeColor}
                editing={editMode}
                onBlur={(e) =>
                  updateInfo((prev) => ({
                    ...prev,
                    eyeColor: e.target.value,
                  }))
                }
                isCompactView={isCompactView}
              />

              <CreationField
                label={t('dh1.gender')}
                value={genderLabel(info.identity.gender ?? '', t)}
                selectedValue={info.identity.gender ?? ''}
                placeholder={t('dh1.selectGender')}
                editing={editMode}
                locked={
                  !creationReview &&
                  isCreationFieldLocked(info.identity.gender) &&
                  !genderConflict
                }
                lockHintKey="dh1.chosenGenderLocked"
                warning={
                  genderConflict ? t('dh1.sororitasFemaleOnly') : undefined
                }
                isCompactView={isCompactView}
                options={genderOptions(t)}
                onSelect={(next) =>
                  updateInfo((prev) => ({
                    ...prev,
                    identity: {
                      ...prev.identity,
                      gender: toGenderCode(next),
                    },
                  }))
                }
              />
              <DetailField
                label={t('dh1.build')}
                value={info.identity.build ?? ''}
                editing={editMode}
                onBlur={(e) =>
                  updateInfo((prev) => ({
                    ...prev,
                    identity: { ...prev.identity, build: e.target.value },
                  }))
                }
                isCompactView={isCompactView}
              />
              <DetailField
                label={t('dh1.handedness')}
                value={info.identity.handedness ?? ''}
                editing={editMode}
                onBlur={(e) =>
                  updateInfo((prev) => ({
                    ...prev,
                    identity: {
                      ...prev.identity,
                      handedness: e.target.value,
                    },
                  }))
                }
                isCompactView={isCompactView}
              />
            </MetaBlock>

            <MetaBlock
              title={t('dh1.creationSection')}
              collapsible
              storageId="info-creation"
            >
              <CreationField
                label={t('dh1.homeWorld')}
                value={
                  info.homeWorld
                    ? t(HOME_WORLD_KEYS[info.homeWorld] || 'dh1.homeWorld')
                    : ''
                }
                selectedValue={info.homeWorld}
                placeholder={t('dh1.waitingHomeWorld')}
                editing={editMode}
                locked={
                  !creationReview && isCreationFieldLocked(info.homeWorld)
                }
                isCompactView={isCompactView}
                options={Object.keys(HOME_WORLD_KEYS).map((world) => ({
                  value: world,
                  label: t(HOME_WORLD_KEYS[world]),
                }))}
                onSelect={(next) =>
                  updateInfo((prev) => ({
                    ...prev,
                    homeWorld: next as InfoDraft['homeWorld'],
                  }))
                }
              />
              {/* LANDMARK: BIRTH_WORLD_IMMUTABLE
                            Мир и его вариант — выбор создания: заполнить можно, пока пусто,
                            но заданное не меняем. Смена мира ломает лор/варианты и
                            выглядит как подмена персонажа. */}
              <CreationField
                label={worldVariantLabel}
                value={
                  info.worldVariant
                    ? t(VARIANT_KEYS[info.worldVariant] || info.worldVariant)
                    : ''
                }
                selectedValue={info.worldVariant}
                placeholder={t('dh1.waitingHomeWorld')}
                editing={editMode}
                locked={
                  !creationReview && isCreationFieldLocked(info.worldVariant)
                }
                disabled={!info.homeWorld}
                isCompactView={isCompactView}
                options={(
                  (info.homeWorld &&
                    WORLD_VARIANTS_BY_HOMEWORLD[info.homeWorld]) ||
                  []
                ).map((variant) => ({
                  value: variant,
                  label: t(VARIANT_KEYS[variant] ?? variant),
                }))}
                onSelect={(next) =>
                  updateInfo((prev) => ({ ...prev, worldVariant: next }))
                }
              />
              <CreationField
                label={t('dh1.careerPath')}
                value={
                  info.careerPath
                    ? t(CAREER_KEYS[info.careerPath] || 'dh1.careerPath')
                    : ''
                }
                selectedValue={info.careerPath}
                placeholder={t('dh1.careerPath')}
                editing={editMode}
                locked={
                  !creationReview && isCreationFieldLocked(info.careerPath)
                }
                isCompactView={isCompactView}
                options={DarkHeresyCareerPaths.map((career) => ({
                  value: career,
                  label: t(CAREER_KEYS[career] ?? career),
                }))}
                onSelect={(next) => {
                  const required = requiredGenderForCareer(next);
                  updateInfo((prev) => ({
                    ...prev,
                    careerPath: next as InfoDraft['careerPath'],
                    ...(required
                      ? {
                          identity: {
                            ...prev.identity,
                            gender: required,
                          },
                        }
                      : {}),
                  }));
                }}
              />
              {creationReview || !info.divination ? (
                <CreationField
                  label={t('dh1.divination')}
                  value={divinationLabel(info.divination, t, 'dh1')}
                  selectedValue={info.divination}
                  placeholder={t('dh1.selectDivination')}
                  editing={editMode}
                  locked={
                    !creationReview && isCreationFieldLocked(info.divination)
                  }
                  isCompactView={isCompactView}
                  options={DIVINATIONS.map(({ id, roll }) => ({
                    value: id,
                    label: `${roll} · ${t(divinationKey(id, 'dh1'))}`,
                  }))}
                  onSelect={(next) =>
                    updateInfo((prev) => ({
                      ...prev,
                      divination: next,
                      divinationEffect:
                        DIVINATIONS.find((entry) => entry.id === next)
                          ?.effectId ?? '',
                      divinationText: {},
                    }))
                  }
                />
              ) : (
                <DetailField
                  label={t('dh1.divination')}
                  value={
                    info.divinationText?.[language] ??
                    divinationLabel(info.divination, t, 'dh1')
                  }
                  sample={!info.divinationText?.[language]}
                  editing={editMode}
                  onBlur={(e) =>
                    updateInfo((prev) => ({
                      ...prev,
                      divinationText: {
                        ...prev.divinationText,
                        [language]: e.target.value.trim(),
                      },
                    }))
                  }
                  isCompactView={isCompactView}
                />
              )}
              <DetailField
                label={t('dh1.divinationEffect')}
                value={
                  character.divinationEffectText?.[language] ??
                  divinationEffectLabel(info.divinationEffect, t, 'dh1')
                }
                editing={false}
                isCompactView={isCompactView}
              />
            </MetaBlock>

            {(info.psy || info.careerPath === 'Imperial Psyker') && (
              <MetaBlock title={t('dh1.psySection')}>
                <DetailField
                  label={t('dh1.psyRating')}
                  value={info.psy?.rating ?? ''}
                  editing={editMode}
                  type="number"
                  onBlur={(e) => {
                    const parsed = Number.parseInt(e.target.value, 10);
                    updateInfo((prev) => ({
                      ...prev,
                      psy: {
                        ...prev.psy,
                        rating: Number.isFinite(parsed) ? parsed : undefined,
                      },
                    }));
                  }}
                  isCompactView={isCompactView}
                />
                <DetailField
                  label={t('dh1.discipline')}
                  value={info.psy?.discipline ?? ''}
                  editing={editMode}
                  onBlur={(e) =>
                    updateInfo((prev) => ({
                      ...prev,
                      psy: { ...prev.psy, discipline: e.target.value },
                    }))
                  }
                  isCompactView={isCompactView}
                />
                <DetailField
                  label={t('dh1.psychicPowers')}
                  value={formatNames(info.psy?.powers)}
                  editing={editMode}
                  onBlur={(e) =>
                    updateInfo((prev) => ({
                      ...prev,
                      psy: { ...prev.psy, powers: parseNames(e.target.value) },
                    }))
                  }
                  isCompactView={isCompactView}
                />
                <div className="space-y-1">
                  <DetailField
                    label={t('dh1.testedAgainst')}
                    value={info.psy?.testedAgainst ?? ''}
                    editing={editMode}
                    onBlur={(e) =>
                      updateInfo((prev) => ({
                        ...prev,
                        psy: { ...prev.psy, testedAgainst: e.target.value },
                      }))
                    }
                    isCompactView={isCompactView}
                  />
                  {editMode && (
                    <p className="text-muted-foreground text-xs">
                      {t('dh1.testedAgainstHint')}
                    </p>
                  )}
                </div>
              </MetaBlock>
            )}

            {/* Legacy-поля 1e («черты», элитные наборы, степень/модификатор
                Безумия, степень/тест Порчи) сюда не выводятся: миграция v6
                переносит значения во вкладку заметок «Наследие». */}
            <MetaBlock
              title={t('dh1.condition')}
              collapsible
              storageId="info-conditions"
            >
              <div className={cn(styles.metaSpanAll, 'space-y-2')}>
                <ConditionsList
                  conditions={conditionsDraft.draft}
                  kinds={CONDITION_KINDS}
                  positiveKinds={POSITIVE_CONDITION_KINDS}
                  sources={CONDITION_SOURCES}
                  labels={conditionLabels}
                  editing={editMode}
                  isCompactView={isCompactView}
                  onChange={commitConditions}
                />
              </div>
            </MetaBlock>
          </div>
        </TooltipProvider>

        {shareAccess?.backstory !== false && (
          <>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => setIsBackstoryOpen(true)}
                data-readonly-allow=""
              >
                <BookOpen className="h-4 w-4" />
                {t('common.backstory')}
              </Button>
            </div>

            <NarrativeSheet
              open={isBackstoryOpen}
              onOpenChange={setIsBackstoryOpen}
              title={t('common.backstory')}
              description={t('common.backstory')}
              value={character.backstory ?? ''}
              onSave={(next) =>
                updateCharacter(character.id, { backstory: next })
              }
            />
          </>
        )}
      </CardContent>
    </Card>
  );
};

export const ProgressionSection = ({
  character,
  isCompactView,
  isPhoneView,
  activeCompactSection,
  creationReview,
}: SectionProps) => {
  const { updateCharacter, editMode, readOnly } = useCharacterContext();
  const { t, language } = useTranslation();

  // Выборы развилок живут в rankChoices; диалог открывается сам, когда опыт
  // открыл развилку, но выбора ещё нет.
  const [openForkId, setOpenForkId] = React.useState<string | null>(null);
  const [dismissedForkId, setDismissedForkId] = React.useState<string | null>(
    null,
  );
  const [isSpendOpen, setIsSpendOpen] = React.useState(false);
  const [isJournalOpen, setIsJournalOpen] = React.useState(false);
  const [spendAmount, setSpendAmount] = React.useState(0);
  const [spendWhat, setSpendWhat] = React.useState('');
  const [isAwardOpen, setIsAwardOpen] = React.useState(false);
  // Строкой, а не числом: иначе нельзя ввести минус или промежуточное «-».
  const [awardAmount, setAwardAmount] = React.useState('100');
  const [awardWhat, setAwardWhat] = React.useState('');

  // ─── LANDMARK: PROGRESSION DRAFT ───
  // Опыт, журнал и выборы развилок — один черновик секции. Ранг и доступный
  // опыт считаются от черновика, чтобы правка в режиме правки сразу меняла
  // картину, а не ждала сохранения.
  const progressionSource = React.useMemo<ProgressionDraft>(
    () => ({
      experience: character.experience ?? 0,
      totalExpSpent: character.totalExpSpent ?? 0,
      experienceLog: character.experienceLog ?? NO_EXPERIENCE_LOG,
      rankChoices: character.rankChoices ?? NO_RANK_CHOICES,
    }),
    [
      character.experience,
      character.totalExpSpent,
      character.experienceLog,
      character.rankChoices,
    ],
  );

  const progressionDraft = useSectionDraft<ProgressionDraft>({
    source: progressionSource,
    syncKey: character.id,
    save: (value) => {
      const patch: Partial<DH1Character> = {};
      if (value.experience !== progressionSource.experience)
        patch.experience = value.experience;
      if (value.totalExpSpent !== progressionSource.totalExpSpent)
        patch.totalExpSpent = value.totalExpSpent;
      if (value.experienceLog !== progressionSource.experienceLog)
        patch.experienceLog = value.experienceLog;
      if (value.rankChoices !== progressionSource.rankChoices)
        patch.rankChoices = value.rankChoices;
      if (Object.keys(patch).length === 0) return;
      updateCharacter(character.id, patch);
    },
  });
  const progression = progressionDraft.draft;
  const rankChoices = progression.rankChoices;

  /**
   * Быстрые действия (награда/трата/журнал/выбор развилки): в просмотре
   * уходят сразу, в правке — в черновик.
   */
  const commitProgression = (
    updater: (prev: ProgressionDraft) => ProgressionDraft,
  ) => {
    if (readOnly) return;
    progressionDraft.setDraft(updater);
    if (!editMode) progressionDraft.flush();
  };

  const graph = careerRankGraph(character.careerPath);
  // Ранг считается по графу: он знает сходимости и карьерно-зависимые
  // подписи, а выборы игрока приходят из rankChoices.
  const rankState = rankStateForCharacter({
    ...character,
    totalExpSpent: progression.totalExpSpent,
    rankChoices,
  });
  const currentRankNode = rankState.node;
  const pendingFork: RankFork | null = rankState.fork;

  // Обязательная развилка открывается сама: ранг без неё дальше не идёт.
  // Альтернативную (стандарт действует по умолчанию) показываем кнопкой —
  // модальное окно поверх листа на каждом открытии было бы навязчивым.
  const forkId = pendingFork?.nodeId ?? null;
  const forkRequired = pendingFork?.required ?? false;
  React.useEffect(() => {
    if (readOnly) return;
    if (!forkId || !forkRequired || dismissedForkId === forkId) return;
    setOpenForkId(forkId);
  }, [forkId, forkRequired, dismissedForkId, readOnly]);

  const activeFork = openForkId && graph ? graph.nodes[openForkId] : null;
  const activeForkOptions = activeFork
    ? activeFork.next
        .map((id) => graph?.nodes[id])
        .filter((node): node is RankNode => Boolean(node))
        .sort((a, b) => a.expFrom - b.expFrom)
    : [];

  // Выбранные ветки: свои подписи у узлов, поэтому карьерно-зависимые ранги
  // (Novice) не путаются между карьерами.
  const chosenPaths = graph
    ? Object.entries(rankChoices)
        .map(([chosenForkId, nodeId]) => ({
          forkId: chosenForkId,
          node: graph.nodes[nodeId] ?? null,
        }))
        .filter(
          (entry): entry is { forkId: string; node: RankNode } =>
            entry.node !== null,
        )
    : [];
  const inactivePaths = chosenPaths.filter(
    ({ node }) => node.expFrom > progression.totalExpSpent,
  );

  const handleTotalExpChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = parseInt(e.target.value, 10) || 0;
    progressionDraft.setDraft((prev) => ({ ...prev, totalExpSpent: next }));
  };

  const handleSpendExp = () => {
    if (spendAmount <= 0) return;
    const label = spendWhat.trim() || t('dh1.manualPurchase');
    const entry: DH1ExperienceEntry = {
      id: `xp:${Date.now()}`,
      label,
      cost: spendAmount,
      createdAt: new Date().toISOString(),
    };
    commitProgression((prev) => ({
      ...prev,
      totalExpSpent: prev.totalExpSpent + spendAmount,
      experienceLog: [...prev.experienceLog, entry],
    }));
    setSpendAmount(0);
    setSpendWhat('');
    setIsSpendOpen(false);
  };

  const handleAwardExp = () => {
    const amount = Number.parseInt(awardAmount, 10) || 0;
    if (amount === 0) return;
    const label = awardWhat.trim() || t('dh1.experienceAward');
    const entry: DH1ExperienceEntry = {
      id: `xp-award:${Date.now()}`,
      label,
      cost: amount,
      createdAt: new Date().toISOString(),
      kind: 'award',
    };
    commitProgression((prev) => ({
      ...prev,
      experience: prev.experience + amount,
      experienceLog: [...prev.experienceLog, entry],
    }));
    setIsAwardOpen(false);
    setAwardAmount('100');
    setAwardWhat('');
  };

  const handleUpdateExperience = (entryId: string, label: string) => {
    commitProgression((prev) => ({
      ...prev,
      experienceLog: prev.experienceLog.map((entry) =>
        entry.id === entryId ? { ...entry, label } : entry,
      ),
    }));
  };

  const handleDeleteExperience = (entryId: string) => {
    const removal = removeDh1ExperienceEntry(
      {
        ...character,
        experience: progression.experience,
        totalExpSpent: progression.totalExpSpent,
        experienceLog: progression.experienceLog,
      },
      entryId,
    );
    if (!removal) return;
    commitProgression((prev) => ({
      ...prev,
      ...(removal.experience !== undefined
        ? { experience: removal.experience }
        : {}),
      ...(removal.totalExpSpent !== undefined
        ? { totalExpSpent: removal.totalExpSpent }
        : {}),
      experienceLog: removal.experienceLog,
    }));
  };

  // ─── LANDMARK: CURRENT_EXP_AUTOSAVE ───
  // «Текущий опыт» в правке копится в черновике и уходит по паузе/blur;
  // очередь CharacterProvider склеивает «печатание» в один PUT, а
  // `__page`/`__seq` не дают запоздавшему запросу перетереть свежий.
  const handleCurrentExpChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = Math.max(0, parseInt(e.target.value, 10) || 0);
    progressionDraft.setDraft((prev) => ({ ...prev, experience: next }));
  };

  const availableExp = progression.experience - progression.totalExpSpent;

  const handleChooseRank = (nodeId: string) => {
    if (!openForkId) return;
    const forkId = openForkId;
    commitProgression((prev) => ({
      ...prev,
      rankChoices: { ...prev.rankChoices, [forkId]: nodeId },
    }));
    // Выбор запирается сразу: тот же диалог откроется только в импортном
    // review (кнопка «Изменить») или на следующей развилке.
    setDismissedForkId(forkId);
    setOpenForkId(null);
  };

  const showProgression =
    !isPhoneView || activeCompactSection === 'progression-section';
  if (!showProgression) return null;

  return (
    <>
      <Card id="progression-section">
        <CardHeader
          className={cn(
            'flex flex-row items-center justify-between px-6 pt-3 pb-6',
            isCompactView && 'px-4 pt-2 pb-4',
          )}
        >
          <CardTitle
            className={cn(
              'font-headline',
              isCompactView ? 'text-lg' : 'text-2xl',
            )}
          >
            {t('dh1.experience')}
          </CardTitle>
          <TooltipProvider delayDuration={0}>
            <div className="flex items-center justify-end gap-1.5">
              {!readOnly && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <AddButton
                      editing={editMode}
                      type="button"
                      size="icon-md"
                      className="shrink-0"
                      aria-label={t('dh1.addExperience')}
                      onClick={() => {
                        setAwardAmount('100');
                        setAwardWhat('');
                        setIsAwardOpen(true);
                      }}
                    >
                      <Plus className="h-4 w-4" />
                    </AddButton>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {t('dh1.addExperience')}
                  </TooltipContent>
                </Tooltip>
              )}
              {!readOnly && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-md"
                      className="shrink-0"
                      aria-label={t('dh1.spendExp')}
                      onClick={() => setIsSpendOpen(true)}
                    >
                      <Minus className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {t('dh1.spendExp')}
                  </TooltipContent>
                </Tooltip>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-md"
                    className="shrink-0"
                    aria-label={t('dh1.experienceLog')}
                    onClick={() => setIsJournalOpen(true)}
                    data-readonly-allow=""
                  >
                    <ScrollText className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {t('dh1.experienceLog')}
                </TooltipContent>
              </Tooltip>
            </div>
          </TooltipProvider>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="flex flex-col space-y-4">
            <div className="space-y-1">
              <Label
                htmlFor={editMode ? 'current-exp-edit' : undefined}
                className="text-muted-foreground text-xs"
              >
                {t('dh1.currentExp')}
              </Label>
              {editMode ? (
                <Input
                  id="current-exp-edit"
                  type="number"
                  min={0}
                  value={
                    progression.experience === 0 ? '' : progression.experience
                  }
                  onChange={handleCurrentExpChange}
                  className="h-9"
                />
              ) : (
                <p
                  data-testid="current-exp-value"
                  className="text-sm font-medium"
                >
                  {progression.experience}
                </p>
              )}
            </div>
            <div className="space-y-1">
              <Label
                htmlFor={editMode ? 'total-exp-edit' : undefined}
                className="text-muted-foreground text-xs"
              >
                {t('dh1.totalExpSpent')}
              </Label>
              {editMode ? (
                <Input
                  id="total-exp-edit"
                  type="number"
                  value={
                    progression.totalExpSpent === 0
                      ? ''
                      : progression.totalExpSpent
                  }
                  onChange={handleTotalExpChange}
                  className="h-9"
                />
              ) : (
                <p
                  data-testid="total-exp-spent-value"
                  className="text-sm font-medium"
                >
                  {progression.totalExpSpent}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <Label className="text-muted-foreground text-xs">
                {t('dh1.availableExp')}
              </Label>
              <p
                data-testid="available-exp"
                className={cn(
                  'text-sm font-semibold',
                  availableExp < 0
                    ? 'text-destructive-soft-foreground'
                    : 'text-primary',
                )}
              >
                {availableExp}
              </p>
            </div>

            {/* ========== RANK DISPLAY SECTION START ========== */}
            <div className="space-y-1 border-t pt-2">
              <Label className="text-muted-foreground text-xs">
                {t('dh1.rank')}
              </Label>
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium break-words">
                    {currentRankNode
                      ? t(currentRankNode.labelKey)
                      : t('dh1.unknownRank')}
                  </p>

                  {chosenPaths.map(({ forkId: chosenForkId, node }) => (
                    <span
                      key={chosenForkId}
                      data-testid={`rank-choice-${chosenForkId}`}
                      className="text-muted-foreground inline-flex items-center gap-1 text-sm"
                    >
                      {!creationReview && (
                        <Lock
                          className="h-3 w-3 shrink-0"
                          aria-hidden
                          data-testid="rank-choice-lock"
                        />
                      )}
                      <span>{t(node.labelKey)}</span>
                      {node.gmApproval && (
                        <span className="text-10px font-semibold uppercase">
                          {t('dh1.gmApprovalShort')}
                        </span>
                      )}
                      {creationReview && !readOnly && (
                        /* h-6: кнопка «Сменить путь» в плотной строке развилки;
                           ядровый размер 36/28 px её раздувает и ломает строку. */
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 px-1 text-xs"
                          onClick={() => setOpenForkId(chosenForkId)}
                        >
                          {t('dh1.changePath')}
                        </Button>
                      )}
                    </span>
                  ))}
                </div>

                {!readOnly &&
                  pendingFork &&
                  openForkId !== pendingFork.nodeId && (
                    <div className="mt-1">
                      {/* h-7: компактная кнопка выбора развилки; `xs` меняет
                          отступы, а `sm` 36 px ломает плотный блок. */}
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => setOpenForkId(pendingFork.nodeId)}
                      >
                        {t('dh1.choosePath')}
                      </Button>
                    </div>
                  )}

                {inactivePaths.map(({ forkId: inactiveForkId, node }) => (
                  <p
                    key={inactiveForkId}
                    className="text-muted-foreground text-xs"
                  >
                    {t('dh1.rankChoiceInactive')} {node.expFrom}{' '}
                    {t('dh1.expUnit')}
                  </p>
                ))}
              </div>
            </div>
            {/* ========== RANK DISPLAY SECTION END ========== */}

            <ChoiceDialog
              open={!readOnly && openForkId !== null}
              onOpenChange={(open) => {
                if (open) return;
                if (openForkId) setDismissedForkId(openForkId);
                setOpenForkId(null);
              }}
              title={t('dh1.choosePathTitle')}
              description={t('dh1.choosePathDesc')}
              cancelLabel={t('common.cancel')}
              testId="rank-path-dialog"
              options={activeForkOptions.map((node) => ({
                value: node.id,
                label: t(node.labelKey),
                ...(node.gmApproval
                  ? { description: t('dh1.gmApprovalRequired') }
                  : {}),
              }))}
              onSelect={handleChooseRank}
            />
          </div>
        </CardContent>
      </Card>

      <Dialog open={isSpendOpen} onOpenChange={setIsSpendOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('dh1.spendExp')}</DialogTitle>
            <DialogDescription>{t('dh1.spendHint')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="spend-amount">{t('dh1.spendAmount')}</Label>
              <Input
                id="spend-amount"
                type="number"
                min={0}
                defaultValue={0}
                onChange={(e) =>
                  setSpendAmount(parseInt(e.target.value, 10) || 0)
                }
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="spend-what">{t('dh1.spendWhat')}</Label>
              <Input
                id="spend-what"
                defaultValue=""
                onChange={(e) => setSpendWhat(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" onClick={handleSpendExp}>
              {t('dh1.spendConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isAwardOpen} onOpenChange={setIsAwardOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('dh1.addExperience')}</DialogTitle>
            <DialogDescription>{t('dh1.addExperienceHint')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="award-amount">{t('dh1.spendAmount')}</Label>
              <Input
                id="award-amount"
                type="number"
                step={1}
                value={awardAmount}
                onChange={(e) => setAwardAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="award-what">{t('dh1.addExperienceWhat')}</Label>
              <Input
                id="award-what"
                value={awardWhat}
                onChange={(e) => setAwardWhat(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <AddButton editing type="button" onClick={handleAwardExp}>
              {t('dh1.addExperienceConfirm')}
            </AddButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ExperienceLogSheet
        open={isJournalOpen}
        onOpenChange={setIsJournalOpen}
        title={t('dh1.experienceLog')}
        description={t('dh1.experienceLogHint')}
        empty={t('dh1.experienceLogEmpty')}
        deleteLabel={t('dh1.deleteExperienceEntry')}
        editLabel={t('common.edit')}
        saveLabel={t('common.save')}
        cancelLabel={t('common.cancel')}
        sortNewestLabel={t('common.sortNewestFirst')}
        sortOldestLabel={t('common.sortOldestFirst')}
        language={language}
        rows={dh1ExperienceRows(progression.experienceLog)}
        onDelete={handleDeleteExperience}
        onUpdate={handleUpdateExperience}
      />
    </>
  );
};
