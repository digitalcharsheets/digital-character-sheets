'use client';

import * as React from 'react';

import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Lock,
  Minus,
  Plus,
  ScrollText,
  Trash2,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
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

import type { LocalizedText } from '../../shared/types';
import { applyAptitudeChoice, isAptitudeLocked } from '../aptitudes-sheet';
import { characteristicAptitudes, deriveAptitudes } from '../dh2e-aptitudes';
import {
  backgroundGenderLock,
  DH2E_BACKGROUNDS,
  DH2E_CHARACTERISTICS,
  DH2E_DIVINATIONS,
  DH2E_HOMEWORLDS,
  DH2E_ROLES,
} from '../dh2e-data';
import { startingChoiceLabels } from '../dh2e-grants';
import {
  aptitudeLabel,
  aptitudeLabels,
  backgroundLabel,
  divinationEffectLabel,
  divinationLabel,
  eliteAdvanceLabel,
  homeWorldLabel,
  roleLabel,
  talentLabel,
} from '../dh2e-labels';
import type { Dh2eEliteAdvance, Dh2eEliteRequirement } from '../dh2e-types';
import {
  availableEliteAdvances,
  buyEliteAdvance,
  eliteById,
  eliteCostFor,
  eliteMemoKeys,
  eliteRequirementIssues,
  removeEliteAdvance,
} from '../elite';
import { dh2ExperienceRows, removeDh2ExperienceEntry } from '../experience';
import { isCreationFieldLocked } from '../field-policy';
import { genderLabel, genderOptions, toGenderCode } from '../gender';
import { SectionTrigger } from '../kit';
import {
  buyPsyRating,
  canBuyPsyRating,
  formatPsyList,
  hasPsyData,
  isPsyker,
  parsePsyList,
  PSY_RATING_MAX,
  psyAdvanceState,
  psyRatingCost,
} from '../psy';
import { statTotal } from '../stats';
import type {
  ConditionEntry,
  DH2AptitudeProfile,
  DH2Character,
  DH2ExperienceEntry,
  DH2PsyProfile,
  GenderCode,
} from '../types';

interface SectionProps {
  character: DH2Character;
  isCompactView: boolean;
  /** Телефонная подача: только она прячет соседние секции (компакт — нет). */
  isPhoneView: boolean;
  activeCompactSection?: string;
  /** Импортированный лист проверяется: creation-замки временно открыты. */
  creationReview?: boolean;
}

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

/** Дальность строки d100 для подписи в списке: «02–05», «100». */
function rollRange(from: number, to: number): string {
  const pad = (value: number) =>
    value === 100 ? '100' : String(value).padStart(2, '0');
  return from === to ? pad(from) : `${pad(from)}–${pad(to)}`;
}

const DetailField = ({
  label,
  value,
  sample,
  editing,
  onChange,
  onBlur,
  isCompactView,
}: {
  label: string;
  value: string;
  /** Текст — образец, а не замороженная фраза игрока. */
  sample?: boolean;
  editing: boolean;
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
          value={value}
          onChange={onChange}
          onBlur={onBlur}
          className={cn('h-8', isCompactView && 'h-7 text-xs')}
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
              {t('common.sampleBadge')}
            </span>
          ) : null}
        </p>
      )}
    </div>
  );
};

const ReadOnlyField = ({
  label,
  value,
  isCompactView,
}: {
  label: string;
  value: string;
  isCompactView: boolean;
}) => (
  <div className="space-y-1">
    <Label
      className={cn(
        'text-muted-foreground text-xs',
        isCompactView && 'text-10px',
      )}
    >
      {label}
    </Label>
    <p
      className={cn(
        'text-sm font-medium break-words',
        isCompactView && 'text-xs',
      )}
    >
      {value || '-'}
    </p>
  </div>
);

/**
 * Поле создания: пока пусто и идёт редактирование — Select; заданное
 * значение read-only с замком «выбрано при создании». Производные (aptitudes,
 * starting choices) при дозаполнении не пересчитываются.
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
  const lockHint = t(lockHintKey ?? 'dh2.chosenAtCreation');
  const id = React.useId();

  return (
    <div className="space-y-1">
      <Label
        htmlFor={locked || !editing ? undefined : id}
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
              {t('common.sampleBadge')}
            </span>
          ) : null}
        </p>
      ) : (
        <Select
          value={selectedValue ?? ''}
          onValueChange={onSelect}
          disabled={disabled}
        >
          <SelectTrigger id={id} className="h-8">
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

/** Компактный блок полей листа: заголовок + сетка полей. */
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
  const content = (
    <div className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-3">
      {children}
    </div>
  );
  if (!collapsible) {
    return (
      <div className="space-y-2">
        {header}
        {content}
      </div>
    );
  }
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="space-y-2">
      {header}
      <CollapsibleContent>{content}</CollapsibleContent>
    </Collapsible>
  );
};

/** Черновик паспортных полей и состояний: всё, что правит «Информация». */
type InfoDraft = {
  name: string;
  gender: GenderCode;
  age: string;
  height: string;
  weight: string;
  skinColor: string;
  hairColor: string;
  eyeColor: string;
  homeWorld: string;
  background: string;
  role: string;
  divination: string;
  divinationText: LocalizedText;
  aptitudes: DH2AptitudeProfile;
  conditions: ConditionEntry[];
};

function sameStringList(
  left: readonly string[],
  right: readonly string[],
): boolean {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

function sameAptitudes(
  left: DH2AptitudeProfile,
  right: DH2AptitudeProfile,
): boolean {
  if (
    !sameStringList(left.profile, right.profile) ||
    !sameStringList(left.extra, right.extra)
  ) {
    return false;
  }
  const leftKeys = Object.keys(left.chosen);
  const rightKeys = Object.keys(right.chosen);
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every((key) => left.chosen[key] === right.chosen[key])
  );
}

function sameDivinationText(
  left: LocalizedText,
  right: LocalizedText,
): boolean {
  return (
    (left.en ?? '') === (right.en ?? '') && (left.ru ?? '') === (right.ru ?? '')
  );
}

function sameConditions(
  left: readonly ConditionEntry[],
  right: readonly ConditionEntry[],
): boolean {
  if (left.length !== right.length) return false;
  return left.every((item, index) => {
    const other = right[index];
    return (
      item.id === other.id &&
      item.kind === other.kind &&
      item.name === other.name &&
      (item.severity ?? '') === (other.severity ?? '') &&
      (item.effect ?? '') === (other.effect ?? '') &&
      (item.notes ?? '') === (other.notes ?? '') &&
      (item.source ?? '') === (other.source ?? '')
    );
  });
}

/** Пробелы по краям пророчества не значимы: пустой текст не должен их копить. */
function normalizeDivinationText(text: LocalizedText): LocalizedText {
  const result: LocalizedText = {};
  if (text.en !== undefined) result.en = text.en.trim();
  if (text.ru !== undefined) result.ru = text.ru.trim();
  return result;
}

export const InfoSection = ({
  character,
  isCompactView,
  isPhoneView,
  activeCompactSection,
  creationReview,
}: SectionProps) => {
  const { updateCharacter, editMode, shareAccess, readOnly } =
    useCharacterContext();
  const { t, language } = useTranslation();
  const [isBackstoryOpen, setIsBackstoryOpen] = React.useState(false);
  const [isAptitudesOpen, setIsAptitudesOpen] =
    useSheetCollapse('dh2-aptitudes');
  const source = React.useMemo<InfoDraft>(
    () => ({
      name: character.name,
      gender: character.gender,
      age: character.age,
      height: character.height,
      weight: character.weight,
      skinColor: character.skinColor,
      hairColor: character.hairColor,
      eyeColor: character.eyeColor,
      homeWorld: character.homeWorld,
      background: character.background,
      role: character.role,
      divination: character.divination,
      divinationText: { ...(character.divinationText ?? {}) },
      aptitudes: character.aptitudes,
      conditions: character.conditions ?? [],
    }),
    [
      character.name,
      character.gender,
      character.age,
      character.height,
      character.weight,
      character.skinColor,
      character.hairColor,
      character.eyeColor,
      character.homeWorld,
      character.background,
      character.role,
      character.divination,
      character.divinationText,
      character.aptitudes,
      character.conditions,
    ],
  );

  const { draft, setDraft, setPatch, flush } = useSectionDraft({
    source,
    syncKey: character.id,
    save: (value) => {
      const patch: Partial<DH2Character> = {};
      if (value.name !== source.name) patch.name = value.name;
      if (value.gender !== source.gender) patch.gender = value.gender;
      if (value.age !== source.age) patch.age = value.age;
      if (value.height !== source.height) patch.height = value.height;
      if (value.weight !== source.weight) patch.weight = value.weight;
      if (value.skinColor !== source.skinColor)
        patch.skinColor = value.skinColor;
      if (value.hairColor !== source.hairColor)
        patch.hairColor = value.hairColor;
      if (value.eyeColor !== source.eyeColor) patch.eyeColor = value.eyeColor;
      if (value.homeWorld !== source.homeWorld)
        patch.homeWorld = value.homeWorld;
      if (value.background !== source.background)
        patch.background = value.background;
      if (value.role !== source.role) patch.role = value.role;
      if (value.divination !== source.divination)
        patch.divination = value.divination;
      const divinationText = normalizeDivinationText(value.divinationText);
      if (
        !sameDivinationText(
          divinationText,
          normalizeDivinationText(source.divinationText),
        )
      ) {
        patch.divinationText = divinationText;
      }
      if (!sameAptitudes(value.aptitudes, source.aptitudes)) {
        patch.aptitudes = value.aptitudes;
      }
      const conditions = value.conditions.filter(
        (condition) => condition.name.trim() !== '',
      );
      if (!sameConditions(conditions, source.conditions)) {
        patch.conditions = conditions;
      }
      if (Object.keys(patch).length === 0) return;
      updateCharacter(character.id, patch);
    },
  });
  const backgroundLock = backgroundGenderLock(draft.background);
  const genderConflict =
    Boolean(backgroundLock) &&
    Boolean(draft.gender) &&
    draft.gender !== backgroundLock;

  const conditionLabels: ConditionsLabels = React.useMemo(
    () => ({
      title: '',
      add: t('dh2.conditions.add'),
      empty: t('dh2.conditions.empty'),
      name: t('dh2.conditions.name'),
      kind: t('dh2.conditions.kind'),
      severity: t('dh2.conditions.severity'),
      effect: t('dh2.conditions.effect'),
      notes: t('dh2.conditions.notes'),
      source: t('dh2.conditions.source'),
      remove: t('dh2.conditions.remove'),
      kindLabels: {
        disorder: t('dh2.conditions.kind.disorder'),
        corruption: t('dh2.conditions.kind.corruption'),
        mutation: t('dh2.conditions.kind.mutation'),
        rudiment: t('dh2.conditions.kind.rudiment'),
        implant: t('dh2.conditions.kind.implant'),
        blessing: t('dh2.conditions.kind.blessing'),
      },
      sourceLabels: {
        manual: t('dh2.conditions.source.manual'),
        divination: t('dh2.conditions.source.divination'),
        legacy: t('dh2.conditions.source.legacy'),
      },
    }),
    [t],
  );

  const showInfo = !isPhoneView || activeCompactSection === 'info-section';
  if (!showInfo) return null;

  const backgroundEntry = DH2E_BACKGROUNDS.find(
    (item) => item.id === draft.background,
  );
  const roleTalent = character.startingChoices?.roleTalent
    ? talentLabel(character.startingChoices.roleTalent, t)
    : '';
  const chosenSkills = startingChoiceLabels(
    backgroundEntry,
    'skill',
    character.startingChoices?.skills,
    t,
  );
  const chosenTalents = startingChoiceLabels(
    backgroundEntry,
    'talent',
    character.startingChoices?.talents,
    t,
  );

  const worldEntry = DH2E_HOMEWORLDS.find(
    (item) => item.id === draft.homeWorld,
  );
  const roleEntry = DH2E_ROLES.find((item) => item.id === draft.role);
  const chosenMap = draft.aptitudes.chosen ?? {};
  const derivedAptitudes = deriveAptitudes(
    {
      homeWorld: draft.homeWorld,
      background: draft.background,
      role: draft.role,
    },
    chosenMap,
    { fallbackToFirst: true },
  );
  const backgroundValue =
    backgroundEntry && backgroundEntry.aptitudeChoice.length > 0
      ? backgroundEntry.aptitudeChoice.includes(chosenMap.background)
        ? chosenMap.background
        : backgroundEntry.aptitudeChoice[0]
      : undefined;
  const roleSlots = (roleEntry?.aptitudes ?? []).map((slot, index) => {
    if (typeof slot === 'string') {
      return {
        index,
        key: '',
        value: slot,
        options: [] as readonly string[],
        choice: false,
      };
    }
    const key = `role.${index}`;
    const value =
      chosenMap[key] && slot.of.includes(chosenMap[key])
        ? chosenMap[key]
        : slot.of[0];
    return { index, key, value, options: slot.of, choice: slot.of.length > 1 };
  });
  const duplicateAptitudes = [...new Set(derivedAptitudes.duplicates)];

  const applyAptitude = (key: string, value: string) => {
    if (readOnly) return;
    setDraft((prev) => ({
      ...prev,
      aptitudes: applyAptitudeChoice(
        {
          homeWorld: prev.homeWorld,
          background: prev.background,
          role: prev.role,
          aptitudes: prev.aptitudes,
        },
        key,
        value,
      ).aptitudes,
    }));
  };

  /**
   * Состояния: поля и порядок в правке идут в черновик; в просмотре
   * перестановка уходит сразу. Add в просмотре сначала включает правку и
   * добавляет пустую строку, поэтому её не отправляем до заполнения.
   */
  const handleConditionsChange = (next: ConditionEntry[]) => {
    if (readOnly) return;
    setDraft((prev) => ({ ...prev, conditions: next }));
    if (!editMode && next.length === draft.conditions.length) flush();
  };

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
              title={t('dh2.personalSection')}
              collapsible
              storageId="info-personal"
            >
              <DetailField
                label={t('common.characterName')}
                value={draft.name}
                editing={editMode}
                onChange={(e) => setPatch({ name: e.target.value })}
                isCompactView={isCompactView}
              />
              <CreationField
                label={t('dh2.gender')}
                value={genderLabel(draft.gender, t)}
                selectedValue={draft.gender}
                placeholder={t('dh2.selectGender')}
                editing={editMode}
                locked={
                  !creationReview &&
                  isCreationFieldLocked(draft.gender) &&
                  !genderConflict
                }
                warning={genderConflict ? t('dh2.genderConflict') : undefined}
                isCompactView={isCompactView}
                options={genderOptions(t)}
                onSelect={(next) => setPatch({ gender: toGenderCode(next) })}
              />
              <DetailField
                label={t('common.age')}
                value={draft.age}
                editing={editMode}
                onChange={(e) => setPatch({ age: e.target.value })}
                isCompactView={isCompactView}
              />
              <DetailField
                label={t('common.height')}
                value={draft.height}
                editing={editMode}
                onChange={(e) => setPatch({ height: e.target.value })}
                isCompactView={isCompactView}
              />
              <DetailField
                label={t('common.weight')}
                value={draft.weight}
                editing={editMode}
                onChange={(e) => setPatch({ weight: e.target.value })}
                isCompactView={isCompactView}
              />
              <DetailField
                label={t('dh2.skinColor')}
                value={draft.skinColor}
                editing={editMode}
                onChange={(e) => setPatch({ skinColor: e.target.value })}
                isCompactView={isCompactView}
              />
              <DetailField
                label={t('dh2.hairColor')}
                value={draft.hairColor}
                editing={editMode}
                onChange={(e) => setPatch({ hairColor: e.target.value })}
                isCompactView={isCompactView}
              />
              <DetailField
                label={t('dh2.eyeColor')}
                value={draft.eyeColor}
                editing={editMode}
                onChange={(e) => setPatch({ eyeColor: e.target.value })}
                isCompactView={isCompactView}
              />
            </MetaBlock>

            <MetaBlock
              title={t('dh2.creationSection')}
              collapsible
              storageId="info-creation"
            >
              <CreationField
                label={t('dh2.homeWorld')}
                value={
                  draft.homeWorld ? homeWorldLabel(draft.homeWorld, t) : ''
                }
                selectedValue={draft.homeWorld}
                placeholder={t('dh2.waitingHomeWorld')}
                editing={editMode}
                locked={
                  !creationReview && isCreationFieldLocked(draft.homeWorld)
                }
                isCompactView={isCompactView}
                options={DH2E_HOMEWORLDS.map((world) => ({
                  value: world.id,
                  label: homeWorldLabel(world.id, t),
                }))}
                onSelect={(next) => setPatch({ homeWorld: next })}
              />
              <CreationField
                label={t('dh2.background')}
                value={
                  draft.background ? backgroundLabel(draft.background, t) : ''
                }
                selectedValue={draft.background}
                placeholder={t('dh2.background')}
                editing={editMode}
                locked={
                  !creationReview && isCreationFieldLocked(draft.background)
                }
                isCompactView={isCompactView}
                options={DH2E_BACKGROUNDS.map((background) => ({
                  value: background.id,
                  label: backgroundLabel(background.id, t),
                }))}
                onSelect={(next) => {
                  const lock = backgroundGenderLock(next);
                  setDraft((prev) => ({
                    ...prev,
                    background: next,
                    ...(lock ? { gender: lock } : {}),
                  }));
                }}
              />
              <CreationField
                label={t('dh2.role')}
                value={draft.role ? roleLabel(draft.role, t) : ''}
                selectedValue={draft.role}
                placeholder={t('dh2.role')}
                editing={editMode}
                locked={!creationReview && isCreationFieldLocked(draft.role)}
                isCompactView={isCompactView}
                options={DH2E_ROLES.map((role) => ({
                  value: role.id,
                  label: roleLabel(role.id, t),
                }))}
                onSelect={(next) => setPatch({ role: next })}
              />
              <ReadOnlyField
                label={t('dh2.aptitudes')}
                value={aptitudeLabels(draft.aptitudes.profile, t)}
                isCompactView={isCompactView}
              />
              {roleTalent && (
                <ReadOnlyField
                  label={t('dh2.roleTalent')}
                  value={roleTalent}
                  isCompactView={isCompactView}
                />
              )}
              {chosenSkills.length > 0 && (
                <ReadOnlyField
                  label={t('dh2.startingSkillsChosen')}
                  value={chosenSkills.join(', ')}
                  isCompactView={isCompactView}
                />
              )}
              {chosenTalents.length > 0 && (
                <ReadOnlyField
                  label={t('dh2.startingTalentsChosen')}
                  value={chosenTalents.join(', ')}
                  isCompactView={isCompactView}
                />
              )}
              <ReadOnlyField
                label={t('dh2.eliteAdvances')}
                value={character.eliteAdvances
                  .map((id) => eliteAdvanceLabel(id, t))
                  .join(', ')}
                isCompactView={isCompactView}
              />
              {creationReview || !draft.divination ? (
                <CreationField
                  label={t('dh2.divination')}
                  value={divinationLabel(draft.divination, t)}
                  selectedValue={draft.divination}
                  placeholder={t('dh2.selectDivination')}
                  editing={editMode}
                  locked={
                    !creationReview && isCreationFieldLocked(draft.divination)
                  }
                  isCompactView={isCompactView}
                  options={DH2E_DIVINATIONS.map((divination) => ({
                    value: divination.id,
                    label: `${rollRange(divination.from, divination.to)} · ${divinationLabel(divination.id, t)}`,
                  }))}
                  onSelect={(next) =>
                    setDraft((prev) => ({
                      ...prev,
                      divination: next,
                      divinationText: {},
                    }))
                  }
                />
              ) : (
                <DetailField
                  label={t('dh2.divination')}
                  value={
                    draft.divinationText[language] ??
                    divinationLabel(draft.divination, t)
                  }
                  sample={!draft.divinationText[language]}
                  editing={editMode}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      divinationText: {
                        ...prev.divinationText,
                        [language]: e.target.value,
                      },
                    }))
                  }
                  isCompactView={isCompactView}
                />
              )}
              <ReadOnlyField
                label={t('dh2.divinationEffect')}
                value={
                  character.divinationEffectText?.[language] ??
                  divinationEffectLabel(draft.divination, t)
                }
                isCompactView={isCompactView}
              />
              <div className="col-span-2 space-y-2 md:col-span-3">
                <Collapsible
                  open={isAptitudesOpen}
                  onOpenChange={setIsAptitudesOpen}
                  className="mt-4 rounded-md border"
                >
                  <CollapsibleTrigger className="hover:bg-accent/40 flex w-full items-center justify-between gap-2 rounded-md p-3 text-left transition-colors">
                    <div className="min-w-0 flex-1">
                      <h4 className="text-sm font-semibold">
                        {t('dh2.aptitudes')}
                      </h4>
                      {!isAptitudesOpen && (
                        <p className="text-muted-foreground text-xs break-words">
                          {aptitudeLabels(draft.aptitudes.profile, t) || '—'}
                        </p>
                      )}
                    </div>
                    {isAptitudesOpen ? (
                      <ChevronDown className="h-4 w-4 shrink-0" />
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0" />
                    )}
                  </CollapsibleTrigger>
                  <CollapsibleContent className="space-y-2 border-t p-3 text-sm">
                    <div className="flex flex-wrap gap-1.5">
                      {draft.aptitudes.profile.map((id) => (
                        <Badge key={id} variant="secondary" className="text-xs">
                          {aptitudeLabel(id, t)}
                        </Badge>
                      ))}
                    </div>
                    <ul className="space-y-1 text-xs">
                      {worldEntry && (
                        <li>
                          <span className="text-muted-foreground">
                            {t('dh2.homeWorld')}:{' '}
                          </span>
                          {homeWorldLabel(worldEntry.id, t)} —{' '}
                          {aptitudeLabel(worldEntry.aptitudeId, t)}
                        </li>
                      )}
                      {backgroundEntry && (
                        <li>
                          <span className="text-muted-foreground">
                            {t('dh2.background')}:{' '}
                          </span>
                          {backgroundLabel(backgroundEntry.id, t)} —{' '}
                          {backgroundValue
                            ? aptitudeLabel(backgroundValue, t)
                            : '-'}
                        </li>
                      )}
                      {roleEntry && (
                        <li>
                          <span className="text-muted-foreground">
                            {t('dh2.role')}:{' '}
                          </span>
                          {roleLabel(roleEntry.id, t)}
                        </li>
                      )}
                    </ul>

                    {backgroundEntry &&
                      backgroundEntry.aptitudeChoice.length > 1 && (
                        <CreationField
                          label={t('dh2.backgroundAptitude')}
                          value={
                            backgroundValue
                              ? aptitudeLabel(backgroundValue, t)
                              : ''
                          }
                          selectedValue={backgroundValue}
                          placeholder={t('dh2.choosePrompt')}
                          editing={editMode}
                          locked={
                            !creationReview &&
                            isAptitudeLocked(draft, 'background')
                          }
                          lockHintKey="dh2.chosenAptitudeLocked"
                          isCompactView={isCompactView}
                          options={backgroundEntry.aptitudeChoice.map((id) => ({
                            value: id,
                            label: aptitudeLabel(id, t),
                          }))}
                          onSelect={(value) =>
                            applyAptitude('background', value)
                          }
                        />
                      )}

                    {roleSlots.some((slot) => slot.choice) && (
                      <div className="space-y-2">
                        <p className="text-muted-foreground text-xs">
                          {t('dh2.roleAptitudes')}
                        </p>
                        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                          {roleSlots
                            .filter((slot) => slot.choice)
                            .map((slot) => (
                              <CreationField
                                key={slot.key}
                                label={`${t('dh2.roleAptitude')} ${slot.index + 1}`}
                                value={aptitudeLabel(slot.value, t)}
                                selectedValue={slot.value}
                                placeholder={t('dh2.choosePrompt')}
                                editing={editMode}
                                locked={
                                  !creationReview &&
                                  isAptitudeLocked(draft, slot.key)
                                }
                                lockHintKey="dh2.chosenAptitudeLocked"
                                isCompactView={isCompactView}
                                options={slot.options.map((id) => ({
                                  value: id,
                                  label: aptitudeLabel(id, t),
                                }))}
                                onSelect={(value) =>
                                  applyAptitude(slot.key, value)
                                }
                              />
                            ))}
                        </div>
                      </div>
                    )}

                    {duplicateAptitudes.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-destructive-soft-foreground text-xs">
                          {t('dh2.duplicates')}:{' '}
                          {duplicateAptitudes
                            .map((id) => aptitudeLabel(id, t))
                            .join(', ')}
                        </p>
                        <p className="text-muted-foreground text-xs">
                          {t('dh2.duplicatesHint')}
                        </p>
                        {duplicateAptitudes.map((duplicate) => {
                          const key = `duplicate.${duplicate}`;
                          const current = chosenMap[key];
                          const locked =
                            !creationReview && isAptitudeLocked(draft, key);
                          // Выбранную замену видно и в режиме чтения (с замком),
                          // пустую предлагаем только при редактировании.
                          if (!editMode && !locked) return null;
                          const options = characteristicAptitudes().filter(
                            (id) =>
                              !derivedAptitudes.profile.includes(id) ||
                              id === current,
                          );
                          return options.length > 0 ? (
                            <CreationField
                              key={key}
                              label={`${t('dh2.duplicateAptitude')}: ${aptitudeLabel(duplicate, t)}`}
                              value={current ? aptitudeLabel(current, t) : ''}
                              selectedValue={current}
                              placeholder={t('dh2.chooseReplacement')}
                              editing={editMode}
                              locked={locked}
                              lockHintKey="dh2.chosenAptitudeLocked"
                              isCompactView={isCompactView}
                              options={options.map((id) => ({
                                value: id,
                                label: aptitudeLabel(id, t),
                              }))}
                              onSelect={(value) => applyAptitude(key, value)}
                            />
                          ) : (
                            <p
                              key={key}
                              className="text-destructive-soft-foreground text-xs"
                            >
                              {t('dh2.noFreeAptitudes')}
                            </p>
                          );
                        })}
                      </div>
                    )}
                  </CollapsibleContent>
                </Collapsible>
              </div>
            </MetaBlock>

            <MetaBlock
              title={t('dh2.condition')}
              collapsible
              storageId="info-conditions"
            >
              <div className="col-span-2 md:col-span-3">
                <div className="mt-4">
                  <ConditionsList
                    conditions={draft.conditions}
                    kinds={CONDITION_KINDS}
                    positiveKinds={POSITIVE_CONDITION_KINDS}
                    sources={CONDITION_SOURCES}
                    labels={conditionLabels}
                    editing={editMode}
                    isCompactView={isCompactView}
                    onChange={handleConditionsChange}
                  />
                </div>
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
              >
                <BookOpen className="h-4 w-4" />
                {t('common.backstory')}
              </Button>
            </div>
          </>
        )}
      </CardContent>

      {shareAccess?.backstory !== false && (
        <NarrativeSheet
          open={isBackstoryOpen}
          onOpenChange={setIsBackstoryOpen}
          title={t('common.backstory')}
          description={t('common.backstory')}
          value={character.backstory ?? ''}
          onSave={(next) => updateCharacter(character.id, { backstory: next })}
        />
      )}
    </Card>
  );
};

/** Текст одной причины: подпись требования из каталога, не сырой код. */
function eliteIssueText(
  requirement: Dh2eEliteRequirement,
  t: (key: string) => string,
): string {
  switch (requirement.kind) {
    case 'background':
      return `${t('dh2.eliteIssueBackground')}: ${backgroundLabel(
        requirement.backgroundId,
        t,
      )}`;
    case 'gender':
      return `${t('dh2.eliteIssueGender')}: ${genderLabel(requirement.gender, t)}`;
    case 'characteristic': {
      const characteristic = DH2E_CHARACTERISTICS.find(
        (item) => item.id === requirement.characteristic,
      );
      const label = characteristic
        ? t(characteristic.labelKey)
        : requirement.characteristic;
      return `${t('dh2.eliteIssueCharacteristic')}: ${label} ${requirement.min}`;
    }
    case 'elite':
      return `${t('dh2.eliteIssueElite')}: ${eliteAdvanceLabel(
        requirement.eliteId,
        t,
      )}`;
    case 'notElite':
      return `${t('dh2.eliteIssueConflict')}: ${eliteAdvanceLabel(
        requirement.eliteId,
        t,
      )}`;
    case 'trait':
      return `${t('dh2.eliteIssueTrait')}: ${requirement.traitId}`;
  }
}

/**
 * Красные причины конфликта с бэкграундом/полом/характеристиками/другим
 * элитным. Покупку не блокируют: ГМ мог разрешить исключение.
 */
const EliteRequirementWarnings = ({
  character,
  elite,
}: {
  character: DH2Character;
  elite: Dh2eEliteAdvance;
}) => {
  const { t } = useTranslation();
  const issues = eliteRequirementIssues(character, elite);
  if (issues.length === 0) return null;

  return (
    <div
      className="text-destructive-soft-foreground space-y-1 text-xs"
      data-testid="elite-warning"
    >
      <p className="font-medium">{t('dh2.eliteWarningTitle')}</p>
      <ul className="space-y-0.5">
        {issues.map((issue, index) => (
          <li key={`${issue.code}-${index}`}>
            • {eliteIssueText(issue.requirement, t)}
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground">{t('dh2.eliteWarningBuyAnyway')}</p>
    </div>
  );
};

/** Черновик прогрессии: опыт, журнал, элитные продвижения и психика. */
type ProgressionDraft = {
  experience: number;
  totalExpSpent: number;
  experienceLog: DH2ExperienceEntry[];
  eliteAdvances: string[];
  psy: DH2PsyProfile;
};

type ProgressionPatch = Pick<
  Partial<DH2Character>,
  'experience' | 'totalExpSpent' | 'experienceLog' | 'eliteAdvances' | 'psy'
>;

function sameExperienceLog(
  left: readonly DH2ExperienceEntry[],
  right: readonly DH2ExperienceEntry[],
): boolean {
  return (
    left.length === right.length &&
    left.every((entry, index) => {
      const other = right[index];
      return (
        entry.id === other.id &&
        entry.kind === other.kind &&
        entry.ref === other.ref &&
        entry.cost === other.cost &&
        entry.createdAt === other.createdAt
      );
    })
  );
}

function samePsyProfile(left: DH2PsyProfile, right: DH2PsyProfile): boolean {
  return (
    left.rating === right.rating &&
    sameStringList(left.disciplines, right.disciplines) &&
    sameStringList(left.powers, right.powers)
  );
}

export const ProgressionSection = ({
  character,
  isCompactView,
  isPhoneView,
  activeCompactSection,
}: SectionProps) => {
  const { updateCharacter, editMode, readOnly } = useCharacterContext();
  const { t, language } = useTranslation();
  const psyFieldId = React.useId();
  const [isSpendOpen, setIsSpendOpen] = React.useState(false);
  const [isJournalOpen, setIsJournalOpen] = React.useState(false);
  const [spendAmount, setSpendAmount] = React.useState(0);
  const [spendWhat, setSpendWhat] = React.useState('');
  const [isAwardOpen, setIsAwardOpen] = React.useState(false);
  // Строкой, а не числом: иначе нельзя ввести минус или промежуточное «-».
  const [awardAmount, setAwardAmount] = React.useState('100');
  const [awardWhat, setAwardWhat] = React.useState('');
  const [eliteToAdd, setEliteToAdd] = React.useState('');

  const source = React.useMemo<ProgressionDraft>(
    () => ({
      experience: character.experience ?? 0,
      totalExpSpent: character.totalExpSpent ?? 0,
      experienceLog: character.experienceLog ?? [],
      eliteAdvances: character.eliteAdvances ?? [],
      psy: character.psy ?? { rating: 0, disciplines: [], powers: [] },
    }),
    [
      character.experience,
      character.totalExpSpent,
      character.experienceLog,
      character.eliteAdvances,
      character.psy,
    ],
  );

  const { draft, setDraft } = useSectionDraft({
    source,
    syncKey: character.id,
    save: (value) => {
      const patch: ProgressionPatch = {};
      if (value.experience !== source.experience) {
        patch.experience = value.experience;
      }
      if (value.totalExpSpent !== source.totalExpSpent) {
        patch.totalExpSpent = value.totalExpSpent;
      }
      if (!sameExperienceLog(value.experienceLog, source.experienceLog)) {
        patch.experienceLog = value.experienceLog;
      }
      if (!sameStringList(value.eliteAdvances, source.eliteAdvances)) {
        patch.eliteAdvances = value.eliteAdvances;
      }
      if (!samePsyProfile(value.psy, source.psy)) {
        patch.psy = value.psy;
      }
      if (Object.keys(patch).length === 0) return;
      updateCharacter(character.id, patch);
    },
  });

  // Помощники покупок и удалений считают патч от целого листа: в правке
  // подставляем черновик, чтобы изменения не терялись до автосохранения.
  const draftCharacter = React.useMemo<DH2Character>(
    () => ({
      ...character,
      experience: draft.experience,
      totalExpSpent: draft.totalExpSpent,
      experienceLog: draft.experienceLog,
      eliteAdvances: draft.eliteAdvances,
      psy: draft.psy,
    }),
    [character, draft],
  );

  /** В просмотре быстрые действия пишут сразу, в правке — в черновик. */
  const applyPatch = (patch: ProgressionPatch) => {
    if (!editMode) {
      updateCharacter(character.id, patch);
      return;
    }
    setDraft((prev) => ({
      ...prev,
      ...(patch.experience !== undefined
        ? { experience: patch.experience }
        : {}),
      ...(patch.totalExpSpent !== undefined
        ? { totalExpSpent: patch.totalExpSpent }
        : {}),
      ...(patch.experienceLog !== undefined
        ? { experienceLog: patch.experienceLog }
        : {}),
      ...(patch.eliteAdvances !== undefined
        ? { eliteAdvances: patch.eliteAdvances }
        : {}),
      ...(patch.psy !== undefined ? { psy: patch.psy } : {}),
    }));
  };

  const available = draft.experience - draft.totalExpSpent;

  const handleAwardExp = () => {
    const amount = Number.parseInt(awardAmount, 10) || 0;
    if (amount === 0) return;
    const note = awardWhat.trim() || t('dh2.experienceKind.award');
    const entry: DH2ExperienceEntry = {
      id: `award:${Date.now()}`,
      kind: 'award',
      ref: note,
      cost: amount,
      createdAt: new Date().toISOString(),
    };
    if (editMode) {
      setDraft((prev) => ({
        ...prev,
        experience: prev.experience + amount,
        experienceLog: [...prev.experienceLog, entry],
      }));
    } else {
      updateCharacter(character.id, {
        experience: (character.experience ?? 0) + amount,
        experienceLog: [...(character.experienceLog ?? []), entry],
      });
    }
    setIsAwardOpen(false);
    setAwardAmount('100');
    setAwardWhat('');
  };

  const handleUpdateExperience = (entryId: string, label: string) => {
    applyPatch({
      experienceLog: draft.experienceLog.map((entry) =>
        entry.id === entryId ? { ...entry, ref: label } : entry,
      ),
    });
  };

  const handleDeleteExperience = (entryId: string) => {
    const removal = removeDh2ExperienceEntry(draftCharacter, entryId);
    if (removal) applyPatch(removal);
  };

  const handleSpend = () => {
    if (spendAmount <= 0) return;
    const note = spendWhat.trim();
    const entry: DH2ExperienceEntry = {
      id: `manual:${Date.now()}`,
      kind: 'other',
      ref: note || t('dh2.experienceKind.other'),
      cost: spendAmount,
      createdAt: new Date().toISOString(),
    };
    if (editMode) {
      setDraft((prev) => ({
        ...prev,
        totalExpSpent: prev.totalExpSpent + spendAmount,
        experienceLog: [...prev.experienceLog, entry],
      }));
    } else {
      updateCharacter(character.id, {
        totalExpSpent: (character.totalExpSpent ?? 0) + spendAmount,
        experienceLog: [...(character.experienceLog ?? []), entry],
      });
    }
    setSpendAmount(0);
    setSpendWhat('');
    setIsSpendOpen(false);
  };

  // Следующая ступень пси-рейтинга: цена — подсказка, списание — в журнал.
  // Доступный опыт не блокирует покупку: это решает стол.
  const psyState = psyAdvanceState(draftCharacter);
  const psyker = isPsyker(draftCharacter);
  const showPsyBlock = psyker || hasPsyData(draftCharacter);
  const nextPsyRating = Math.floor(draft.psy.rating ?? 0) + 1;
  const nextPsyCost = psyRatingCost(nextPsyRating);
  const psyStateHint =
    psyState === 'max'
      ? t('dh2.psyMaxHint')
      : psyState === 'no-rating'
        ? t('dh2.psyNoRatingHint')
        : character.role === 'mystic'
          ? t('dh2.psyMysticHint')
          : t('dh2.psyNoPsykerHint');
  const willpowerTotal = statTotal(draftCharacter, 'willpower');

  const handleRaisePsyRating = () => {
    const purchase = buyPsyRating(draftCharacter, t('dh2.psyRating'));
    if (!purchase) return;
    applyPatch(purchase.patch);
  };

  const savePsyList = (field: 'disciplines' | 'powers', raw: string): void => {
    const nextPsy = { ...draft.psy, [field]: parsePsyList(raw) };
    if (editMode) {
      setDraft((prev) => ({ ...prev, psy: nextPsy }));
      return;
    }
    updateCharacter(character.id, { psy: nextPsy });
  };

  const availableElites = availableEliteAdvances(draft.eliteAdvances);
  const selectedElite = eliteToAdd ? eliteById(eliteToAdd) : undefined;
  // Бесплатное элитное роль/фон выдаёт без требований и разрешения МИ (с. 88
  // англ.), поэтому предупреждения для него не показываем.
  const selectedEliteFree = selectedElite
    ? eliteCostFor(draftCharacter, selectedElite) === 0
    : false;

  const handleAddElite = () => {
    if (!selectedElite) return;
    const purchase = buyEliteAdvance(
      draftCharacter,
      selectedElite.id,
      t(selectedElite.labelKey),
    );
    if (!purchase) return;
    applyPatch(purchase.patch);
    setEliteToAdd('');
  };

  const handleRemoveElite = (eliteId: string) => {
    applyPatch(removeEliteAdvance(draftCharacter, eliteId));
  };

  const showProgression =
    !isPhoneView || activeCompactSection === 'progression-section';
  if (!showProgression) return null;

  return (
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
          {t('dh2.experience')}
        </CardTitle>
        <TooltipProvider delayDuration={0}>
          <div className="flex items-center justify-end gap-1.5">
            {!readOnly && (
              <>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-md"
                      className="shrink-0"
                      aria-label={t('dh2.addExperience')}
                      onClick={() => {
                        setAwardAmount('100');
                        setAwardWhat('');
                        setIsAwardOpen(true);
                      }}
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {t('dh2.addExperience')}
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-md"
                      className="shrink-0"
                      aria-label={t('dh2.spendExp')}
                      onClick={() => setIsSpendOpen(true)}
                    >
                      <Minus className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {t('dh2.spendExp')}
                  </TooltipContent>
                </Tooltip>
              </>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-md"
                  className="shrink-0"
                  aria-label={t('dh2.experienceLog')}
                  onClick={() => setIsJournalOpen(true)}
                >
                  <ScrollText className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {t('dh2.experienceLog')}
              </TooltipContent>
            </Tooltip>
          </div>
        </TooltipProvider>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1">
            <Label className="text-muted-foreground text-xs">
              {t('dh2.currentExp')}
            </Label>
            {editMode ? (
              <Input
                type="number"
                value={draft.experience === 0 ? '' : draft.experience}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    experience: parseInt(e.target.value, 10) || 0,
                  }))
                }
                className="h-8"
              />
            ) : (
              <p
                data-testid="current-exp-value"
                className="text-sm font-medium"
              >
                {draft.experience}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label className="text-muted-foreground text-xs">
              {t('dh2.totalExpSpent')}
            </Label>
            {editMode ? (
              <Input
                type="number"
                value={draft.totalExpSpent === 0 ? '' : draft.totalExpSpent}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    totalExpSpent: parseInt(e.target.value, 10) || 0,
                  }))
                }
                className="h-8"
              />
            ) : (
              <p
                data-testid="total-exp-spent-value"
                className="text-sm font-medium"
              >
                {draft.totalExpSpent}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label className="text-muted-foreground text-xs">
              {t('dh2.availableExp')}
            </Label>
            <p
              data-testid="available-exp"
              className={cn(
                'text-sm font-semibold',
                available < 0
                  ? 'text-destructive-soft-foreground'
                  : 'text-primary',
              )}
            >
              {available}
            </p>
          </div>
        </div>

        <div className="space-y-3 border-t pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-medium">{t('dh2.psySection')}</h4>
            {psyker && !readOnly && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleRaisePsyRating}
                disabled={!canBuyPsyRating(draftCharacter)}
              >
                {t('dh2.raisePsyRating')}
              </Button>
            )}
          </div>
          {showPsyBlock ? (
            <>
              <p className="text-muted-foreground text-xs">
                {psyState === 'available'
                  ? `${t('dh2.nextPsyRating')}: ${nextPsyRating} · ${nextPsyCost} ${t('dh2.xpAbbr')}. ${t('dh2.psyPurchaseHint')}`
                  : psyStateHint}
              </p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-1">
                  <Label
                    htmlFor={`${psyFieldId}-rating`}
                    className="text-muted-foreground text-xs"
                  >
                    {t('dh2.psyRating')}
                  </Label>
                  {editMode ? (
                    <Input
                      id={`${psyFieldId}-rating`}
                      type="number"
                      min={0}
                      max={PSY_RATING_MAX}
                      value={draft.psy.rating}
                      onChange={(e) => {
                        const rating = Math.min(
                          PSY_RATING_MAX,
                          Math.max(0, parseInt(e.target.value, 10) || 0),
                        );
                        setDraft((prev) => ({
                          ...prev,
                          psy: { ...prev.psy, rating },
                        }));
                      }}
                      className="h-8"
                    />
                  ) : (
                    <p className="text-sm font-medium">
                      {draft.psy.rating || '-'}
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label className="text-muted-foreground text-xs">
                    {t('dh2.focusPowerTest')}
                  </Label>
                  <p className="text-sm font-medium">
                    {t('dh2.willpower')} {willpowerTotal}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {t('dh2.focusPowerHint')}
                  </p>
                </div>
                <div className="space-y-1">
                  <Label
                    htmlFor={`${psyFieldId}-disciplines`}
                    className="text-muted-foreground text-xs"
                  >
                    {t('dh2.psyDisciplines')}
                  </Label>
                  {editMode ? (
                    <Input
                      id={`${psyFieldId}-disciplines`}
                      key={`disciplines:${formatPsyList(draft.psy.disciplines)}`}
                      defaultValue={formatPsyList(draft.psy.disciplines)}
                      onBlur={(e) => savePsyList('disciplines', e.target.value)}
                      className="h-8"
                    />
                  ) : (
                    <p className="text-sm font-medium break-words">
                      {formatPsyList(draft.psy.disciplines) || '-'}
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label
                    htmlFor={`${psyFieldId}-powers`}
                    className="text-muted-foreground text-xs"
                  >
                    {t('dh2.psyPowers')}
                  </Label>
                  {editMode ? (
                    <Input
                      id={`${psyFieldId}-powers`}
                      key={`powers:${formatPsyList(draft.psy.powers)}`}
                      defaultValue={formatPsyList(draft.psy.powers)}
                      onBlur={(e) => savePsyList('powers', e.target.value)}
                      className="h-8"
                    />
                  ) : (
                    <p className="text-sm font-medium break-words">
                      {formatPsyList(draft.psy.powers) || '-'}
                    </p>
                  )}
                </div>
              </div>
              {editMode && (
                <p className="text-muted-foreground text-xs">
                  {t('dh2.psyFreeTextHint')}
                </p>
              )}
            </>
          ) : (
            <p className="text-muted-foreground text-xs">
              {character.role === 'mystic'
                ? t('dh2.psyMysticHint')
                : t('dh2.psyNoPsykerHint')}
            </p>
          )}
        </div>

        <div className="space-y-3 border-t pt-3">
          <h4 className="text-sm font-medium">{t('dh2.eliteAdvances')}</h4>
          {draft.eliteAdvances.length === 0 ? (
            <p className="text-muted-foreground text-xs">
              {t('dh2.noEliteAdvances')}
            </p>
          ) : (
            <ul className="space-y-2">
              {draft.eliteAdvances.map((eliteId) => {
                const elite = eliteById(eliteId);
                const free = elite
                  ? eliteCostFor(draftCharacter, elite) === 0
                  : false;
                return (
                  <li key={eliteId} className="rounded-md border p-2 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium">
                        {elite ? t(elite.labelKey) : eliteId}
                        {elite
                          ? ` · ${eliteCostFor(draftCharacter, elite)} ${t('dh2.xpAbbr')}`
                          : ''}
                      </p>
                      {!readOnly && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t('dh2.removeEliteAdvance')}
                          onClick={() => handleRemoveElite(eliteId)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                    {elite && (
                      <>
                        {free ? (
                          <p className="text-muted-foreground text-xs">
                            {t('dh2.eliteFreeByRole')}
                          </p>
                        ) : (
                          <>
                            <p className="text-muted-foreground text-xs">
                              {t(`dh2.elitePrereq.${elite.id}`)}
                            </p>
                            <EliteRequirementWarnings
                              character={draftCharacter}
                              elite={elite}
                            />
                          </>
                        )}
                        <p className="text-muted-foreground text-xs">
                          {t(
                            elite.id === 'psyker'
                              ? 'dh2.instantChangesHintPsyker'
                              : 'dh2.instantChangesHint',
                          )}
                        </p>
                        <ul className="mt-1 space-y-0.5 text-xs">
                          {eliteMemoKeys(elite).map((key) => (
                            <li key={key}>• {t(key)}</li>
                          ))}
                        </ul>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {!readOnly && draft.eliteAdvances.length > 0 && (
            <p className="text-muted-foreground text-xs">
              {t('dh2.eliteRemoveHint')}
            </p>
          )}
          {!readOnly && availableElites.length > 0 && (
            <div className="space-y-2">
              <Select value={eliteToAdd} onValueChange={setEliteToAdd}>
                <SelectTrigger aria-label={t('dh2.selectEliteAdvance')}>
                  <SelectValue placeholder={t('dh2.selectEliteAdvance')} />
                </SelectTrigger>
                <SelectContent>
                  {availableElites.map((elite) => (
                    <SelectItem key={elite.id} value={elite.id}>
                      {t(elite.labelKey)} ·{' '}
                      {eliteCostFor(draftCharacter, elite)} {t('dh2.xpAbbr')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedElite && (
                <div className="space-y-1 text-xs">
                  {selectedEliteFree ? (
                    <p className="text-muted-foreground">
                      {t('dh2.eliteFreeByRole')}
                    </p>
                  ) : (
                    <>
                      <p className="font-medium">
                        {t('dh2.gmApprovalRequired')}
                      </p>
                      <p className="text-muted-foreground">
                        {t(`dh2.elitePrereq.${selectedElite.id}`)}
                      </p>
                      <EliteRequirementWarnings
                        character={draftCharacter}
                        elite={selectedElite}
                      />
                    </>
                  )}
                  <p className="text-muted-foreground">
                    {t(
                      selectedElite.id === 'psyker'
                        ? 'dh2.instantChangesHintPsyker'
                        : 'dh2.instantChangesHint',
                    )}
                  </p>
                  <ul className="space-y-0.5">
                    {eliteMemoKeys(selectedElite).map((key) => (
                      <li key={key}>• {t(key)}</li>
                    ))}
                  </ul>
                </div>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleAddElite}
                disabled={!selectedElite}
              >
                {t('dh2.addEliteAdvance')}
              </Button>
            </div>
          )}
        </div>
      </CardContent>
      <Dialog open={isSpendOpen} onOpenChange={setIsSpendOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('dh2.spendExp')}</DialogTitle>
            <DialogDescription>{t('dh2.spendHint')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="spend-amount">{t('dh2.spendAmount')}</Label>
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
              <Label htmlFor="spend-what">{t('dh2.spendWhat')}</Label>
              <Input
                id="spend-what"
                defaultValue=""
                onChange={(e) => setSpendWhat(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" onClick={handleSpend}>
              {t('dh2.spendConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isAwardOpen} onOpenChange={setIsAwardOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('dh2.addExperience')}</DialogTitle>
            <DialogDescription>{t('dh2.addExperienceHint')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="award-amount">{t('dh2.spendAmount')}</Label>
              <Input
                id="award-amount"
                type="number"
                step={1}
                value={awardAmount}
                onChange={(e) => setAwardAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="award-what">{t('dh2.addExperienceWhat')}</Label>
              <Input
                id="award-what"
                value={awardWhat}
                onChange={(e) => setAwardWhat(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" onClick={handleAwardExp}>
              {t('dh2.addExperienceConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ExperienceLogSheet
        open={isJournalOpen}
        onOpenChange={setIsJournalOpen}
        title={t('dh2.experienceLog')}
        description={t('dh2.experienceLogHint')}
        empty={t('dh2.experienceLogEmpty')}
        deleteLabel={t('dh2.deleteExperienceEntry')}
        editLabel={t('common.edit')}
        saveLabel={t('common.save')}
        cancelLabel={t('common.cancel')}
        sortNewestLabel={t('common.sortNewestFirst')}
        sortOldestLabel={t('common.sortOldestFirst')}
        language={language}
        rows={dh2ExperienceRows(draft.experienceLog, t)}
        onDelete={handleDeleteExperience}
        onUpdate={handleUpdateExperience}
      />
    </Card>
  );
};
