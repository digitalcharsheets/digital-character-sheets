'use client';

import React from 'react';

import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type FieldErrors, type Resolver } from 'react-hook-form';
import { z } from 'zod';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  useCharacterContext,
  useToast,
  useTranslation,
} from '@/games/plugin-host';
import { FIELD_LIMITS } from '@/games/shared/limits';
import type { CreateFormCompletion, CreateFormProps } from '@/games/types';
import {
  buildInvalidFormAlert,
  focusFirstInvalidField,
} from '@/lib/form-validation';

import { dh1CreationHintsMarkdown } from './creation-hints';
import {
  ALL_QUIRKS,
  CAREER_KEYS,
  DIVINATIONS,
  fateRangeFromText,
  getQuirksForHomeWorld,
  HOME_WORLD_KEYS,
  QUIRK_KEYS,
  SANCTIONING_SIDE_EFFECTS,
  STARTING_EXPERIENCE,
  STARTING_WEALTH,
  VARIANT_KEYS,
  WORLD_FEATURES,
  WORLD_STARTING_PROFILE,
  WORLD_VARIANT_LABELS,
  WORLD_VARIANTS_BY_HOMEWORLD,
  woundsRangeFromFormula,
} from './dark-heresy-data';
import { CAREER_RESTRICTIONS, careerRankGraph } from './dark-heresy-ranks';
import { createDh1Defaults } from './defaults';
import {
  divinationEffectKey,
  divinationKey,
  effectIdForDivination,
} from './divination-i18n';
import { genderOptions } from './gender';
import { STARTING_PACKAGES } from './starting-packages';
import {
  DarkHeresyCareerPaths,
  DarkHeresyHomeWorlds,
  GENDER_CODES,
  type DarkHeresyCareerPath,
  type DarkHeresyHomeWorld,
} from './types';

/** Порядок характеристик в подсказке стартового профиля (Таблица 1-3). */
const STARTING_STAT_KEYS = [
  ['weaponSkill', 'weaponSkillAbbr'],
  ['ballisticSkill', 'ballisticSkillAbbr'],
  ['strength', 'strengthAbbr'],
  ['toughness', 'toughnessAbbr'],
  ['agility', 'agilityAbbr'],
  ['intelligence', 'intelligenceAbbr'],
  ['perception', 'perceptionAbbr'],
  ['willpower', 'willpowerAbbr'],
  ['fellowship', 'fellowshipAbbr'],
] as const;

export type DarkHeresyFormVariant = 'dh1';

/**
 * ─── LANDMARK: DARK HERESY CREATE FORM ─────────────────────────────────────
 * Форма создания Dark Heresy 1-й редакции. Модуль самодостаточен:
 * поля, фабрика персонажа и переводы принадлежат только этой редакции.
 */
export function DarkHeresyCreateForm({
  variant,
  onCreated,
  onCancel,
}: {
  variant: DarkHeresyFormVariant;
  onCreated?: (characterId: string, completion?: CreateFormCompletion) => void;
  onCancel?: () => void;
}) {
  const { toast } = useToast();
  const { addCharacter } = useCharacterContext();
  const { t } = useTranslation();
  const [showAllQuirks, setShowAllQuirks] = React.useState(false);
  const [availableQuirks, setAvailableQuirks] = React.useState<string[]>([]);

  // Схема зависит от языка: тексты ошибок берутся из словаря, поэтому она
  // собирается внутри компонента, а не один раз на уровне модуля.
  const formSchema = z
    .object({
      name: z
        .string()
        .min(2, t('common.nameMinLength'))
        .max(FIELD_LIMITS.name, t('common.fieldTooLong')),
      // Как и в dh2, обязательно только имя: мир, карьеру и пророчество можно
      // выбрать позже на листе (пустые creation-поля остаются редактируемыми).
      homeWorld: z.string().max(FIELD_LIMITS.short).optional(),
      worldVariant: z.string().max(FIELD_LIMITS.short).optional(),
      careerPath: z.string().max(FIELD_LIMITS.short).optional(),
      backstory: z.string().max(FIELD_LIMITS.long).optional(),
      divination: z.string().max(FIELD_LIMITS.short).optional(),
      quirk: z.string().max(FIELD_LIMITS.short).optional(),
      height: z.string().max(FIELD_LIMITS.short).optional(),
      weight: z.string().max(FIELD_LIMITS.short).optional(),
      age: z.string().max(FIELD_LIMITS.short).optional(),
      skinColor: z.string().max(FIELD_LIMITS.short).optional(),
      hairColor: z.string().max(FIELD_LIMITS.short).optional(),
      eyeColor: z.string().max(FIELD_LIMITS.short).optional(),
      experience: z.coerce
        .number()
        .int()
        .min(0)
        .max(FIELD_LIMITS.experience)
        .optional(),
      weaponSkill: z.coerce.number().int().min(0).max(FIELD_LIMITS.stat),
      ballisticSkill: z.coerce.number().int().min(0).max(FIELD_LIMITS.stat),
      strength: z.coerce.number().int().min(0).max(FIELD_LIMITS.stat),
      toughness: z.coerce.number().int().min(0).max(FIELD_LIMITS.stat),
      agility: z.coerce.number().int().min(0).max(FIELD_LIMITS.stat),
      intelligence: z.coerce.number().int().min(0).max(FIELD_LIMITS.stat),
      perception: z.coerce.number().int().min(0).max(FIELD_LIMITS.stat),
      willpower: z.coerce.number().int().min(0).max(FIELD_LIMITS.stat),
      fellowship: z.coerce.number().int().min(0).max(FIELD_LIMITS.stat),
      wounds: z.coerce.number().int().min(0).max(FIELD_LIMITS.pool),
      fatePoints: z.coerce.number().int().min(0).max(FIELD_LIMITS.pool),
      insanity: z.coerce
        .number()
        .int()
        .min(0)
        .max(FIELD_LIMITS.pool)
        .optional(),
      corruption: z.coerce
        .number()
        .int()
        .min(0)
        .max(FIELD_LIMITS.pool)
        .optional(),
      gender: z.enum(GENDER_CODES).optional(),
      throneGelt: z.coerce
        .number()
        .int()
        .min(0)
        .max(FIELD_LIMITS.money)
        .optional(),
    })
    .superRefine((values, ctx) => {
      // Жёстко проверяем только книжные ограничения, которые нельзя обойти
      // вводом: пол и разрешённые родные миры. Порча и разрешение ГМ остаются
      // подсказками — Мастер может отступить от книги, а приложение не решает
      // за стол.
      const rules = CAREER_RESTRICTIONS[values.careerPath ?? ''];
      if (!rules) return;
      if (rules.gender && values.gender !== rules.gender) {
        ctx.addIssue({
          code: 'custom',
          path: ['gender'],
          message: t('dh1.sororitasFemaleOnly'),
        });
      }
      if (!rules.homeWorlds.includes(values.homeWorld ?? '')) {
        ctx.addIssue({
          code: 'custom',
          path: ['homeWorld'],
          message: t('dh1.sororitasWorldsHint'),
        });
      }
    });

  // zod 4 разделяет типы входа и выхода (z.input/z.output, например из-за
  // z.coerce.number()). zodResolver возвращает разобранные данные, поэтому
  // форма типизируется выходным типом схемы; приведение сужает TFieldValues.
  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema) as unknown as Resolver<
      z.infer<typeof formSchema>
    >,
    // Фокус/скролл на первом невалидном поле делает handleInvalid: RHF умеет
    // фокусировать только зарегистрированные refs, а кастомные Select на
    // мобильном остаются вне экрана.
    shouldFocusError: false,
    defaultValues: {
      name: '',
      worldVariant: '',
      weaponSkill: 30,
      ballisticSkill: 30,
      strength: 30,
      toughness: 30,
      agility: 30,
      intelligence: 30,
      perception: 30,
      willpower: 30,
      fellowship: 30,
      wounds: 10,
      fatePoints: 1,
      insanity: 0,
      corruption: 0,
      gender: '',
      throneGelt: 0,
      divination: '',
      quirk: '',
      height: '',
      weight: '',
      age: '',
      skinColor: '',
      hairColor: '',
      eyeColor: '',
      experience: STARTING_EXPERIENCE,
    },
  });

  const watchedDivination = form.watch('divination');
  const watchedHomeWorld = form.watch('homeWorld') as
    DarkHeresyHomeWorld | undefined;
  const watchedCareerRaw = form.watch('careerPath');
  const careerRules = CAREER_RESTRICTIONS[watchedCareerRaw ?? ''] ?? null;
  const isSororitas = careerRules !== null;
  const watchedCareer = form.watch('careerPath') as
    DarkHeresyCareerPath | undefined;
  const watchedProfile = React.useMemo(
    () => (watchedHomeWorld ? WORLD_STARTING_PROFILE[watchedHomeWorld] : null),
    [watchedHomeWorld],
  );
  const watchedWoundsRange = React.useMemo(
    () =>
      watchedProfile ? woundsRangeFromFormula(watchedProfile.wounds) : null,
    [watchedProfile],
  );
  const watchedFateRange = React.useMemo(
    () => (watchedProfile ? fateRangeFromText(watchedProfile.fate) : null),
    [watchedProfile],
  );
  // Стартовый ранг — первый узел графа карьеры; подпись карьерно-зависима.
  const startingRank = React.useMemo(() => {
    if (!watchedCareer) return null;
    const graph = careerRankGraph(watchedCareer);
    const start = graph ? graph.nodes[graph.start] : null;
    return start ? start.labelKey : null;
  }, [watchedCareer]);

  // Пол фиксируется книгой; Порчу и разрешение ГМ показываем подсказками и
  // не трогаем ввод — Мастер может отступить от книги.
  React.useEffect(() => {
    if (!careerRules) return;
    if (careerRules.gender) form.setValue('gender', careerRules.gender);
  }, [careerRules, form]);

  React.useEffect(() => {
    if (!careerRules || !watchedHomeWorld) return;
    if (!careerRules.homeWorlds.includes(watchedHomeWorld)) {
      form.setValue('homeWorld', '');
      form.setValue('worldVariant', '');
    }
  }, [careerRules, watchedHomeWorld, form]);

  const divinationEffect = React.useMemo(() => {
    return effectIdForDivination(watchedDivination ?? '');
  }, [watchedDivination]);

  React.useEffect(() => {
    if (showAllQuirks) {
      setAvailableQuirks(ALL_QUIRKS);
    } else if (watchedHomeWorld) {
      // У Мира-кузницы своей таблицы примет нет — хелпер отдаёт общий список.
      setAvailableQuirks(getQuirksForHomeWorld(watchedHomeWorld));
    } else {
      setAvailableQuirks([]);
    }
    form.setValue('quirk', '');
  }, [watchedHomeWorld, showAllQuirks, form]);

  React.useEffect(() => {
    form.setValue('worldVariant', '');
  }, [watchedHomeWorld, form]);

  // Раны и Судьба: по умолчанию минимум диапазона мира, бросок вводит
  // игрок. Значения не «из воздуха» и не средние.
  React.useEffect(() => {
    if (!watchedProfile) return;
    const wounds = woundsRangeFromFormula(watchedProfile.wounds);
    const fate = fateRangeFromText(watchedProfile.fate);
    if (wounds) form.setValue('wounds', wounds.min);
    if (fate) form.setValue('fatePoints', fate.min);
  }, [watchedProfile, form]);

  const handleInvalid = (errors: FieldErrors) => {
    // RHF фокусирует только «нативные» поля; Select на мобильном может
    // оказаться вне экрана — поэтому явно скроллим/фокусируем и показываем
    // тост с первой ошибкой, чтобы нажатие «Создать» не выглядело немым.
    // onInvalid вызывается до перерисовки ошибок: `aria-invalid` появится
    // только в следующем кадре, поэтому фокус ставим после коммита React.
    window.setTimeout(focusFirstInvalidField, 0);
    const alert = buildInvalidFormAlert(errors, {
      title: t('common.fillRequiredFields'),
      fallback: t('common.checkFields'),
    });
    toast({
      variant: 'destructive',
      title: alert.title,
      description: alert.description,
    });
  };

  async function onSubmit(values: z.infer<typeof formSchema>) {
    const notes = dh1CreationHintsMarkdown(
      {
        homeWorld: values.homeWorld ?? '',
        worldVariant: values.worldVariant,
        careerPath: values.careerPath ?? '',
        divination: values.divination,
        quirk: values.quirk,
        wounds: values.wounds,
        fatePoints: values.fatePoints,
      },
      t,
    );
    const newCharacter = createDh1Defaults({ ...values, notes });

    const docRef = await addCharacter(newCharacter);

    if (docRef) {
      toast({
        title: t('common.characterCreatedTitle'),
        description: t('dh1.characterCreatedDescDH'),
      });
      onCreated?.(docRef.id, { openNotes: true });
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('dh1.characterDetails')}</CardTitle>
      </CardHeader>
      <Form {...form}>
        {/* noValidate: иначе браузер блокирует submit своим min/max и не даёт
            RHF показать локализованное сообщение и тост с фокусом. */}
        <form noValidate onSubmit={form.handleSubmit(onSubmit, handleInvalid)}>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <h3 className="text-base font-medium">
                {t('common.basicInformation')}
              </h3>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('common.characterName')}</FormLabel>
                      <FormControl>
                        <Input
                          placeholder={t('dh1.placeholderJax')}
                          maxLength={FIELD_LIMITS.name}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="homeWorld"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.homeWorld')}</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        defaultValue={field.value}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue
                              placeholder={t('dh1.selectHomeWorld')}
                            />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {DarkHeresyHomeWorlds.filter(
                            (world) =>
                              !careerRules ||
                              careerRules.homeWorlds.includes(world),
                          ).map((world) => (
                            <SelectItem key={world} value={world}>
                              {t(HOME_WORLD_KEYS[world] || world)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {isSororitas && (
                        <p className="text-muted-foreground text-xs">
                          {t('dh1.sororitasWorldsHint')}
                        </p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="worldVariant"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        {t(
                          (watchedHomeWorld &&
                            WORLD_VARIANT_LABELS[watchedHomeWorld]) ||
                            'dh1.worldVariant',
                        )}
                      </FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value}
                        disabled={!watchedHomeWorld}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t('dh1.selectVariant')} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {(watchedHomeWorld
                            ? WORLD_VARIANTS_BY_HOMEWORLD[watchedHomeWorld] ||
                              []
                            : []
                          ).map((v) => (
                            <SelectItem key={v} value={v}>
                              {t(VARIANT_KEYS[v] || v)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="careerPath"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.careerPath')}</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        defaultValue={field.value}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue
                              placeholder={t('dh1.selectCareerPath')}
                            />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {DarkHeresyCareerPaths.map((path) => (
                            <SelectItem key={path} value={path}>
                              {t(CAREER_KEYS[path] || path)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {careerRules?.gmApproval && (
                        <p className="text-muted-foreground text-xs">
                          {t('dh1.sororitasGmRequired')}
                        </p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            {watchedHomeWorld && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2 rounded-md border p-3">
                  <h4 className="text-sm font-medium">
                    {t('dh1.worldFeatures')}
                  </h4>
                  <ul className="text-muted-foreground space-y-1 text-sm">
                    {WORLD_FEATURES[watchedHomeWorld].map((feature) => (
                      <li key={feature.name}>
                        <span className="text-foreground font-medium">
                          {t(feature.labelKey)}
                        </span>
                        {' — '}
                        {t(feature.effectKey)}
                      </li>
                    ))}
                  </ul>
                </div>
                {watchedProfile && (
                  <div className="space-y-2 rounded-md border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-medium">
                        {t('dh1.startingProfile')}
                      </h4>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          for (const [statKey] of STARTING_STAT_KEYS) {
                            form.setValue(
                              statKey,
                              watchedProfile.characteristics[statKey],
                            );
                          }
                        }}
                      >
                        {t('dh1.applyBaseStats')}
                      </Button>
                    </div>
                    <p className="text-muted-foreground text-sm">
                      {t('dh1.startingWounds')}: {watchedProfile.wounds}
                      {watchedWoundsRange
                        ? ` → ${watchedWoundsRange.min}–${watchedWoundsRange.max}`
                        : ''}
                    </p>
                    <p className="text-muted-foreground text-sm">
                      {t('dh1.startingFate')}: {watchedProfile.fate}
                      {watchedFateRange
                        ? ` → ${watchedFateRange.min}–${watchedFateRange.max}`
                        : ''}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {t('dh1.rollHint')}
                    </p>
                    <div className="grid grid-cols-3 gap-1 text-xs">
                      {STARTING_STAT_KEYS.map(([statKey, abbrKey]) => (
                        <div
                          key={statKey}
                          className="flex justify-between gap-2"
                        >
                          <span className="text-muted-foreground">
                            {t(`dh1.${abbrKey}`)}
                          </span>
                          <span className="font-medium">
                            {watchedProfile.characteristics[statKey]}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {watchedCareer && (
              <div className="space-y-1 rounded-md border p-3 text-sm">
                <p>
                  <span className="text-muted-foreground">
                    {t('dh1.startingRank')}:{' '}
                  </span>
                  {startingRank ? t(startingRank) : '-'}
                </p>
                <p>
                  <span className="text-muted-foreground">
                    {t('dh1.startingWealth')}:{' '}
                  </span>
                  {STARTING_WEALTH[watchedCareer] ?? '-'}
                </p>
                <p>
                  <span className="text-muted-foreground">
                    {t('dh1.startingExperience')}:{' '}
                  </span>
                  {STARTING_EXPERIENCE}
                </p>
                {watchedCareer === 'Imperial Psyker' && (
                  <>
                    <p className="text-muted-foreground pt-1">
                      {t('dh1.psykerStartHint')}
                    </p>
                    <div className="pt-2">
                      <p className="text-muted-foreground">
                        {t('dh1.sanctioningHint')}
                      </p>
                      <ul className="text-muted-foreground mt-1 space-y-0.5 text-xs">
                        {SANCTIONING_SIDE_EFFECTS.map((effect) => (
                          <li key={effect.id}>
                            <span className="text-foreground">
                              {effect.roll}
                            </span>
                            {' — '}
                            {t(effect.labelKey)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </>
                )}
              </div>
            )}

            {watchedCareer && STARTING_PACKAGES[watchedCareer] && (
              <div className="space-y-2 rounded-md border p-3 text-sm">
                <h4 className="text-sm font-medium">
                  {t('dh1.startingPackage')}
                </h4>
                {(
                  [
                    ['skills', 'dh1.startingSkills'],
                    ['talents', 'dh1.startingTalents'],
                    ['gear', 'dh1.startingGear'],
                    ['traits', 'dh1.startingTraits'],
                  ] as const
                ).map(([field, labelKey]) => {
                  const groups = STARTING_PACKAGES[watchedCareer][field];
                  if (!groups || groups.length === 0) return null;
                  return (
                    <div key={field} className="space-y-1">
                      <span className="text-muted-foreground text-xs">
                        {t(labelKey)}
                      </span>
                      <ul className="list-disc pl-4 text-sm">
                        {groups.map((group, index) => (
                          <li key={`${field}-${index}`}>
                            {group.map((key) => t(key)).join(' / ')}
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-base font-medium">
                {t('common.description')}
              </h3>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormField
                  control={form.control}
                  name="divination"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.divination')}</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        defaultValue={field.value}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue
                              placeholder={t('dh1.selectDivination')}
                            />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {DIVINATIONS.map(({ id, roll }) => (
                            <SelectItem key={id} value={id}>
                              {roll} · {t(divinationKey(id, 'dh1'))}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="quirk"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.quirk')}</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value}
                        disabled={!watchedHomeWorld && !showAllQuirks}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t('dh1.selectQuirk')} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {availableQuirks.map((quirk) => (
                            <SelectItem key={quirk} value={quirk}>
                              {t(QUIRK_KEYS[quirk] || quirk)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="flex items-center space-x-2 self-end pb-2">
                  <Checkbox
                    id="all-quirks"
                    checked={showAllQuirks}
                    onCheckedChange={(checked) => setShowAllQuirks(!!checked)}
                  />
                  <label
                    htmlFor="all-quirks"
                    className="text-sm leading-none font-medium peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                  >
                    {t('dh1.showAllQuirks')}
                  </label>
                </div>
              </div>
              <p className="text-muted-foreground text-xs">
                {divinationEffect
                  ? t(divinationEffectKey(divinationEffect, 'dh1'))
                  : t('dh1.effectAppearsHere')}
              </p>
              <div className="grid grid-cols-2 gap-4 pt-2 md:grid-cols-3">
                <FormField
                  control={form.control}
                  name="gender"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.gender')}</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value ?? ''}
                        disabled={isSororitas}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t('dh1.selectGender')} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {genderOptions(t).map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {isSororitas && (
                        <p className="text-muted-foreground text-xs">
                          {t('dh1.sororitasFemaleOnly')}
                        </p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="height"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('common.height')}</FormLabel>
                      <FormControl>
                        <Input
                          placeholder={t('dh1.placeholderHeight')}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="weight"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('common.weight')}</FormLabel>
                      <FormControl>
                        <Input
                          placeholder={t('dh1.placeholderWeight')}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="age"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('common.age')}</FormLabel>
                      <FormControl>
                        <Input
                          placeholder={t('dh1.placeholderAge')}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="skinColor"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.skinColor')}</FormLabel>
                      <FormControl>
                        <Input
                          placeholder={t('dh1.placeholderSkinColor')}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="hairColor"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.hairColor')}</FormLabel>
                      <FormControl>
                        <Input
                          placeholder={t('dh1.placeholderHairColor')}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="eyeColor"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.eyeColor')}</FormLabel>
                      <FormControl>
                        <Input
                          placeholder={t('dh1.placeholderEyeColor')}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            <FormField
              control={form.control}
              name="backstory"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('common.backstory')}</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder={t('dh1.placeholderUnderhive')}
                      maxLength={FIELD_LIMITS.long}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="space-y-2">
              <h3 className="text-base font-medium">{t('dh1.experience')}</h3>
              <FormField
                control={form.control}
                name="experience"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('dh1.experience')}</FormLabel>
                    <FormControl>
                      <Input type="number" min={0} step={1} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-medium">
                {t('common.characteristics')}
              </h3>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
                <FormField
                  control={form.control}
                  name="weaponSkill"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.weaponSkill')}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="ballisticSkill"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.ballisticSkill')}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="strength"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.strength')}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="toughness"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.toughness')}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="agility"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.agility')}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="intelligence"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.intelligence')}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="perception"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.perception')}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="willpower"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.willpower')}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="fellowship"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.fellowship')}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-medium">{t('dh1.otherStats')}</h3>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormField
                  control={form.control}
                  name="wounds"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.wounds')}</FormLabel>
                      <FormControl>
                        <Input type="number" min={0} step={1} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="fatePoints"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.fatePoints')}</FormLabel>
                      <FormControl>
                        <Input type="number" min={0} step={1} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="insanity"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.insanity')}</FormLabel>
                      <FormControl>
                        <Input type="number" min={0} step={1} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="corruption"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.corruption')}</FormLabel>
                      <FormControl>
                        <Input type="number" min={0} step={1} {...field} />
                      </FormControl>
                      {isSororitas && (
                        <p className="text-muted-foreground text-xs">
                          {t('dh1.sororitasZeroCorruption')}
                        </p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="throneGelt"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('dh1.startingWealthThrones')}</FormLabel>
                      <FormControl>
                        <Input type="number" min={0} step={1} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>
          </CardContent>
          <CardFooter className="flex flex-wrap justify-end gap-2">
            {onCancel && (
              <Button type="button" variant="outline" onClick={onCancel}>
                {t('common.cancel')}
              </Button>
            )}
            <Button type="submit">{t('common.createCharacter')}</Button>
          </CardFooter>
        </form>
      </Form>
    </Card>
  );
}

export function Dh1CharacterForm({
  onCreated,
  onCancel,
}: Pick<CreateFormProps, 'onCreated' | 'onCancel'> = {}) {
  return (
    <DarkHeresyCreateForm
      variant="dh1"
      onCreated={onCreated}
      onCancel={onCancel}
    />
  );
}

export default Dh1CharacterForm;
