'use client';

import * as React from 'react';

import { Plus, Trash2 } from 'lucide-react';

import { AddButton } from '@/components/ui/add-button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  useCharacterContext,
  useSectionDraft,
  useSectionSave,
  useSheetSaveRegistry,
  useTranslation,
} from '@/games/plugin-host';
import type { SheetHandle } from '@/games/types';
import { cn } from '@/lib/utils';

import { abilityNameLabel, abilityStatAbbrLabel } from './ability-labels';
import { abilityModifier, deriveDnd5e } from './derive';
import { MicroButton, MicroTitle } from './kit';
import { type ProgressionData } from './progression-rules';
import { longRestPatch } from './rest';
import { DndAttunementSection } from './sections/attunement-section';
import {
  DndCharacterInfoSection,
  type HeaderData,
} from './sections/character-info-section';
import { DndCombatSection, type CombatStats } from './sections/combat-section';
import { DndCompanionsSection } from './sections/companions-section';
import { DndDivineBoonsSection } from './sections/divine-boons-section';
import { DndInventorySection } from './sections/inventory-section';
import {
  DndNarrativeSection,
  type NarrativeData,
} from './sections/narrative-section';
import { DndProgressionSection } from './sections/progression-section';
import { DndSavesSkillsSection } from './sections/saves-skills-section';
import { DndSpellsSection } from './sections/spells-section';
import { DndStatsSection } from './sections/stats-section';
import { progressionPatch } from './sheet-patches';
import styles from './sheet.module.css';
import { DnD5eCharacter, type DnDSavingThrow, type DnDSkill } from './types';

type DndSheetProps = {
  character: DnD5eCharacter;
  isCompactView: boolean;
  isPhoneView: boolean;
  activeCompactSection: string;
};

const DEFAULT_SKILLS: DnDSkill[] = [
  {
    name: 'acrobatics',
    label: 'Acrobatics (Dex)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'animalHandling',
    label: 'Animal Handling (Wis)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'arcana',
    label: 'Arcana (Int)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'athletics',
    label: 'Athletics (Str)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'deception',
    label: 'Deception (Cha)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'history',
    label: 'History (Int)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'insight',
    label: 'Insight (Wis)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'intimidation',
    label: 'Intimidation (Cha)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'investigation',
    label: 'Investigation (Int)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'medicine',
    label: 'Medicine (Wis)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'nature',
    label: 'Nature (Int)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'perception',
    label: 'Perception (Wis)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'performance',
    label: 'Performance (Cha)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'persuasion',
    label: 'Persuasion (Cha)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'religion',
    label: 'Religion (Int)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'sleightOfHand',
    label: 'Sleight of Hand (Dex)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'stealth',
    label: 'Stealth (Dex)',
    proficient: false,
    expertise: false,
    value: 0,
  },
  {
    name: 'survival',
    label: 'Survival (Wis)',
    proficient: false,
    expertise: false,
    value: 0,
  },
];

type SheetPatch = Partial<DnD5eCharacter>;
type StatNotes = NonNullable<DnD5eCharacter['statNotes']>;
type StatsDraft = { stats: DnD5eCharacter['stats']; statNotes: StatNotes };

const EMPTY_SAVING_THROWS: DnDSavingThrow[] = [];
const EMPTY_STRINGS: string[] = [];
const EMPTY_STAT_NOTES: StatNotes = {};
const SHEET_DEFAULT_CURRENCY = { cp: 0, sp: 0, ep: 0, gp: 150, pp: 5 };

function sameStringArray(
  next: readonly string[],
  current: readonly string[],
): boolean {
  return (
    next.length === current.length &&
    next.every((item, index) => item === current[index])
  );
}

/**
 * Лист D&D 5e: пять областей уровня листа (прогрессия, характеристики,
 * спасброски, навыки, прочие владения) держат собственные черновики
 * `useSectionDraft`, а агрегатный `useSectionSave` досылает их одним патчем
 * при `saveAll` (и микро-задачей — при автосохранении/blur). Секции ниже
 * читают `editMode` из контекста, поэтому своих кнопок Edit/Save у них нет.
 */
export const DndSheet = React.forwardRef<SheetHandle, DndSheetProps>(
  function DndSheet(
    { character, isCompactView, isPhoneView, activeCompactSection },
    ref,
  ) {
    const { updateCharacter, editMode, setEditMode, readOnly } =
      useCharacterContext();
    const { t } = useTranslation();
    const saveRegistry = useSheetSaveRegistry();

    const [expToCount, setExpToCount] = React.useState(0);
    const [newProfItem, setNewProfItem] = React.useState('');
    const spellSlotsResetRef = React.useRef<(() => void) | null>(null);
    const registerSpellSlotsReset = React.useCallback(
      (reset: (() => void) | null) => {
        spellSlotsResetRef.current = reset;
      },
      [],
    );

    // Агрегат: черновики пяти областей складывают свои патчи в очередь, а
    // один `updateCharacter` уходит либо по микро-задаче (пауза/blur), либо
    // синхронно из `useSectionSave` при `saveAll` — без пяти записей подряд.
    const pendingRef = React.useRef<SheetPatch>({});
    const scheduledRef = React.useRef(false);
    const commitPending = React.useCallback(() => {
      const patch = pendingRef.current;
      pendingRef.current = {};
      if (Object.keys(patch).length === 0) return;
      updateCharacter(character.id, patch);
    }, [character.id, updateCharacter]);
    const queuePatch = React.useCallback(
      (patch: SheetPatch) => {
        pendingRef.current = { ...pendingRef.current, ...patch };
        if (scheduledRef.current) return;
        scheduledRef.current = true;
        queueMicrotask(() => {
          scheduledRef.current = false;
          commitPending();
        });
      },
      [commitPending],
    );

    const progressionSource = React.useMemo<ProgressionData>(
      () => ({
        characterClass: character.characterClass,
        level: character.level,
        experiencePoints: character.experiencePoints || 0,
        isMulticlass: character.isMulticlass || false,
        multiclasses: character.multiclasses || [],
      }),
      [
        character.characterClass,
        character.level,
        character.experiencePoints,
        character.isMulticlass,
        character.multiclasses,
      ],
    );
    const statsSource = React.useMemo<StatsDraft>(
      () => ({
        stats: character.stats,
        statNotes: character.statNotes ?? EMPTY_STAT_NOTES,
      }),
      [character.stats, character.statNotes],
    );
    const savesSource = React.useMemo<DnDSavingThrow[]>(
      () =>
        character.savingThrows && character.savingThrows.length > 0
          ? character.savingThrows
          : EMPTY_SAVING_THROWS,
      [character.savingThrows],
    );
    const skillsSource = React.useMemo<DnDSkill[]>(
      () =>
        character.skills && character.skills.length > 0
          ? character.skills
          : DEFAULT_SKILLS,
      [character.skills],
    );
    const otherProfSource = React.useMemo<string[]>(
      () => character.otherProficienciesAndLanguages ?? EMPTY_STRINGS,
      [character.otherProficienciesAndLanguages],
    );

    const progressionDraft = useSectionDraft<ProgressionData>({
      source: progressionSource,
      syncKey: character.id,
      save: (value) => {
        // Только изменённые поля: правка опыта не тащит устаревшие
        // `multiclasses`, правка мультикласса — неизменённый `level`.
        const patch = progressionPatch(progressionSource, value);
        if (Object.keys(patch).length === 0) return;
        queuePatch(patch);
      },
    });
    const statsDraft = useSectionDraft<StatsDraft>({
      source: statsSource,
      syncKey: character.id,
      save: (value) => {
        const patch: SheetPatch = { stats: value.stats };
        // Заметки не переписываем, если их не трогали: чужое обновление
        // (другая вкладка) не должно затираться правкой характеристик.
        if (value.statNotes !== statsSource.statNotes) {
          patch.statNotes = value.statNotes;
        }
        queuePatch(patch);
      },
    });
    const savesDraft = useSectionDraft<DnDSavingThrow[]>({
      source: savesSource,
      syncKey: character.id,
      save: (value) => {
        const derived = deriveDnd5e({
          ...character,
          experiencePoints: progressionDraft.draft.experiencePoints,
          level: progressionDraft.draft.level,
          stats: statsDraft.draft.stats,
          savingThrows: value,
          skills: skillsDraft.draft,
        });
        queuePatch({ savingThrows: derived.savingThrows });
      },
    });
    const skillsDraft = useSectionDraft<DnDSkill[]>({
      source: skillsSource,
      syncKey: character.id,
      save: (value) => {
        const derived = deriveDnd5e({
          ...character,
          experiencePoints: progressionDraft.draft.experiencePoints,
          level: progressionDraft.draft.level,
          stats: statsDraft.draft.stats,
          savingThrows: savesDraft.draft,
          skills: value,
        });
        queuePatch({ skills: derived.skills });
      },
    });
    const otherProfDraft = useSectionDraft<string[]>({
      source: otherProfSource,
      syncKey: character.id,
      save: (value) => {
        const meaningful = value.filter((item) => item.trim() !== '');
        if (sameStringArray(meaningful, otherProfSource)) return;
        queuePatch({ otherProficienciesAndLanguages: meaningful });
      },
    });

    useSectionSave(true, commitPending);

    // ─── LANDMARK: DND_DIRTY_TRACKING ───
    // Dirty ведёт реестр: каждый черновик (включая секции и компаньона)
    // регистрируется сам, лист больше не выставляет флаг вручную.

    const baseMaxHp = 8 + abilityModifier(character.stats?.constitution ?? 10);

    // Производные значения считает та же функция, что и сервер:
    // собственных формул у листа нет, иначе клиент и файл расходятся.
    const derived = React.useMemo(
      () =>
        deriveDnd5e({
          ...character,
          experiencePoints: progressionDraft.draft.experiencePoints,
          level: progressionDraft.draft.level,
          stats: statsDraft.draft.stats,
          savingThrows: savesDraft.draft,
          skills: skillsDraft.draft,
        }),
      [
        character,
        progressionDraft.draft.experiencePoints,
        progressionDraft.draft.level,
        statsDraft.draft.stats,
        savesDraft.draft,
        skillsDraft.draft,
      ],
    );
    const proficiencyBonus = derived.proficiencyBonus;
    const calculatedSkills = derived.skills;
    const calculatedSavingThrows = derived.savingThrows;

    const passivePerception =
      10 + (calculatedSkills.find((s) => s.name === 'perception')?.value || 0);

    // Долгий отдых — по PHB: хиты, половина костей, ячейки, истощение −1,
    // временные хиты и спасброски от смерти. Патч собирает чистая функция.
    const handleLongRest = React.useCallback(() => {
      updateCharacter(character.id, longRestPatch(character));
    }, [character, updateCharacter]);

    const handleResetSpellSlots = React.useCallback(() => {
      spellSlotsResetRef.current?.();
    }, []);

    React.useImperativeHandle(ref, () => ({
      saveAll: () => {
        saveRegistry.saveAll();
      },
    }));

    const progressionData = progressionDraft.draft;
    const stats = statsDraft.draft.stats;
    const statNotes = statsDraft.draft.statNotes;
    const savingThrows = savesDraft.draft;
    const skills = skillsDraft.draft;
    const otherProficienciesAndLanguages = otherProfDraft.draft;

    const setProgressionData = (next: ProgressionData) =>
      progressionDraft.setDraft(next);
    const setStats = (next: DnD5eCharacter['stats']) =>
      statsDraft.setDraft((prev) => ({ ...prev, stats: next }));
    const setStatNotes = (next: StatNotes) =>
      statsDraft.setDraft((prev) => ({ ...prev, statNotes: next }));
    const setSavingThrows = (next: DnDSavingThrow[]) =>
      savesDraft.setDraft(next);
    const setSkills = (next: DnDSkill[]) => skillsDraft.setDraft(next);
    const setOtherProf = (next: string[]) => otherProfDraft.setDraft(next);

    const headerData = React.useMemo<HeaderData>(
      () => ({
        background: character.background,
        race: character.race,
        alignment: character.alignment || '',
        age: character.age || '',
        eyes: character.eyes || '',
        skin: character.skin || '',
        height: character.height || '',
        weight: character.weight || '',
        hair: character.hair || '',
        backstory: character.backstory || '',
        notes: character.notes || '',
      }),
      [
        character.background,
        character.race,
        character.alignment,
        character.age,
        character.eyes,
        character.skin,
        character.height,
        character.weight,
        character.hair,
        character.backstory,
        character.notes,
      ],
    );

    const narrativeData = React.useMemo<NarrativeData>(
      () => ({
        personalityTraits: character.personalityTraits || [],
        ideals: character.ideals || [],
        bonds: character.bonds || [],
        flaws: character.flaws || [],
        featuresAndTraits: character.featuresAndTraits || [],
        divineBoons: character.divineBoons || [],
        treasure: character.treasure,
        symbol: character.symbol,
        allies: character.allies,
      }),
      [
        character.personalityTraits,
        character.ideals,
        character.bonds,
        character.flaws,
        character.featuresAndTraits,
        character.divineBoons,
        character.treasure,
        character.symbol,
        character.allies,
      ],
    );

    const currencySource = React.useMemo(
      () => character.currency ?? SHEET_DEFAULT_CURRENCY,
      [character.currency],
    );

    const combatStats = React.useMemo<CombatStats>(
      () => ({
        armorClass: character.armorClass,
        speed: character.speed,
        initiative: character.initiative ?? 0,
        hitPoints: character.hitPoints || {
          current: baseMaxHp,
          max: baseMaxHp,
        },
        temporaryHitPoints: character.temporaryHitPoints || 0,
        deathSaves: character.deathSaves || { successes: 0, failures: 0 },
        hitPointsNotes: character.hitPointsNotes || '',
        hpTracking: character.hpTracking || '',
      }),
      [
        character.armorClass,
        character.speed,
        character.initiative,
        character.hitPoints,
        character.temporaryHitPoints,
        character.deathSaves,
        character.hitPointsNotes,
        character.hpTracking,
        baseMaxHp,
      ],
    );

    const handlePhoneAddProf = () => {
      if (readOnly) return;
      if (editMode) {
        const value = newProfItem.trim();
        if (!value) return;
        setOtherProf([...otherProficienciesAndLanguages, value]);
        setNewProfItem('');
        return;
      }
      // Просмотр: Add включает правку и добавляет пустую строку в черновик;
      // пустой Add сразу досылается, чтобы save его отфильтровал.
      setEditMode(true);
      setOtherProf([...otherProficienciesAndLanguages, '']);
      otherProfDraft.flush();
    };

    return (
      <div
        className={cn(
          styles.sheet,
          'dnd-sheet space-y-8 pb-12',
          isCompactView && 'is-compact',
        )}
      >
        {isPhoneView && (
          <div
            // В компакте характеристики живут в этой закреплённой полосе, а не
            // в пустой обёртке грида, поэтому пункт рейла «Характеристики»
            // ведёт сюда — иначе якорь был бы на нулевом по высоте узле.
            id="stats-section"
            data-testid="compact-stats-bar"
            className="bg-card relative space-y-3 border-b px-4 py-3 shadow-sm"
          >
            <div className="mt-6 grid grid-cols-6 gap-1">
              {[
                'strength',
                'dexterity',
                'constitution',
                'intelligence',
                'wisdom',
                'charisma',
              ].map((key) => {
                const val = stats[key as keyof typeof stats];
                const mod = abilityModifier(val);
                return (
                  <div
                    key={key}
                    className="bg-background flex min-w-0 flex-col items-center justify-center rounded border py-1"
                  >
                    <span className="text-muted-foreground text-8px w-full truncate px-0.5 text-center font-bold uppercase">
                      {abilityStatAbbrLabel(t, key)}
                    </span>
                    {editMode ? (
                      <Input
                        type="number"
                        aria-label={abilityNameLabel(t, key)}
                        min={1}
                        max={30}
                        value={val}
                        onChange={(e) =>
                          setStats({
                            ...stats,
                            [key]: parseInt(e.target.value) || 1,
                          })
                        }
                        className="mt-1 h-6 w-12 p-0 text-center text-xs max-md:h-10"
                      />
                    ) : (
                      <>
                        <span className="text-xs font-black">
                          {mod >= 0 ? `+${mod}` : mod}
                        </span>
                        <span className="text-muted-foreground text-8px">
                          {val}
                        </span>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-background flex min-w-0 items-center justify-between rounded border px-2 py-1.5">
                <span
                  className="text-muted-foreground text-8px mr-1 leading-tight font-bold uppercase"
                  title={t('dnd.passivePerception')}
                >
                  {t('dnd.passivePerception')}
                </span>
                <span className="shrink-0 text-xs font-black">
                  {passivePerception}
                </span>
              </div>
              <div className="bg-background flex min-w-0 items-center justify-between rounded border px-2 py-1.5">
                <span
                  className="text-muted-foreground text-8px mr-1 leading-tight font-bold uppercase"
                  title={t('dnd.proficiencyBonus')}
                >
                  {t('dnd.proficiencyBonus')}
                </span>
                <span className="shrink-0 text-xs font-black">
                  +{proficiencyBonus}
                </span>
              </div>
            </div>
          </div>
        )}

        <div
          id="info-section"
          className={cn(
            'flex flex-col items-stretch gap-6',
            // В компактном режиме этот блок — экран «Информация», но внутри
            // него живут и божественные дары: у них свой пункт рейла, поэтому
            // скрывать блок при их выборе нельзя.
            isPhoneView &&
              activeCompactSection &&
              !['info-section', 'divine-boons-section'].includes(
                activeCompactSection,
              ) &&
              'hidden',
          )}
        >
          <div className="sheet-top-row flex flex-col items-stretch gap-6 md:flex-row">
            {/* LANDMARK: MULTICLASS_REQUIREMENTS */}
            {/* Пороги мультикласса считаются от текущих характеристик, поэтому
                stats передаётся пропсом. */}
            <DndProgressionSection
              progressionData={progressionData}
              setProgressionData={setProgressionData}
              flushProgression={progressionDraft.flush}
              expToCount={expToCount}
              setExpToCount={setExpToCount}
              stats={stats}
            />
            {(progressionData.level >= 20 ||
              character.allowDivineBoonsBeforeLevel20) && (
              <DndDivineBoonsSection
                characterId={character.id}
                initialBoons={character.divineBoons}
                isCompactView={isPhoneView}
                activeCompactSection={activeCompactSection}
              />
            )}
            <DndCharacterInfoSection
              characterId={character.id}
              initialName={character.name}
              initialHeaderData={headerData}
            />
            {isPhoneView && (
              <DndNarrativeSection
                characterId={character.id}
                initialData={narrativeData}
              />
            )}
          </div>
        </div>

        <div className="sheet-main-grid grid grid-cols-1 items-start gap-6 md:grid-cols-12">
          <DndStatsSection
            stats={stats}
            setStats={setStats}
            flushStats={statsDraft.flush}
            statNotes={statNotes}
            setStatNotes={setStatNotes}
            otherProficienciesAndLanguages={otherProficienciesAndLanguages}
            setOtherProficienciesAndLanguages={setOtherProf}
            flushOtherProf={otherProfDraft.flush}
            newProfItem={newProfItem}
            setNewProfItem={setNewProfItem}
            isCompactView={isPhoneView}
            isPhoneView={isPhoneView}
            activeCompactSection={activeCompactSection}
            proficiencyBonus={proficiencyBonus}
            passivePerception={passivePerception}
          />
          <DndSavesSkillsSection
            savingThrows={savingThrows}
            setSavingThrows={setSavingThrows}
            flushSaves={savesDraft.flush}
            calculatedSavingThrows={calculatedSavingThrows}
            skills={skills}
            setSkills={setSkills}
            flushSkills={skillsDraft.flush}
            calculatedSkills={calculatedSkills}
            isCompactView={isPhoneView}
            isPhoneView={isPhoneView}
            activeCompactSection={activeCompactSection}
            proficiencyBonus={proficiencyBonus}
          />
          {isPhoneView && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
                <MicroTitle>
                  {t('dnd.otherProficienciesAndLanguages')}
                </MicroTitle>
              </CardHeader>
              <CardContent className="space-y-2 p-4 pt-0">
                {otherProficienciesAndLanguages.map((it, i) => (
                  <div
                    key={i}
                    className="bg-muted/10 text-10px flex justify-between rounded p-1.5"
                  >
                    {editMode ? (
                      <Input
                        aria-label={t('dnd.otherProficienciesAndLanguages')}
                        value={it}
                        onChange={(e) => {
                          const n = [...otherProficienciesAndLanguages];
                          n[i] = e.target.value;
                          setOtherProf(n);
                        }}
                        className="text-10px mr-2 h-6 flex-1 max-md:h-10"
                      />
                    ) : (
                      <span className="font-medium break-words">
                        &bull; {it}
                      </span>
                    )}
                    {editMode && !readOnly && (
                      <MicroButton
                        variant="ghost"
                        className="text-destructive-soft-foreground"
                        aria-label={`${t('common.delete')}: ${it}`}
                        onClick={() =>
                          setOtherProf(
                            otherProficienciesAndLanguages.filter(
                              (_, idx) => idx !== i,
                            ),
                          )
                        }
                      >
                        <Trash2 className="h-3 w-3" />
                      </MicroButton>
                    )}
                  </div>
                ))}
                {!readOnly && (
                  <div className="flex gap-2 border-t pt-2">
                    {editMode && (
                      <Input
                        placeholder={t('dnd.newItemPlaceholder')}
                        value={newProfItem}
                        onChange={(e) => setNewProfItem(e.target.value)}
                        className="text-10px h-7 min-w-0 flex-1 max-md:h-10"
                      />
                    )}
                    <AddButton
                      editing={editMode}
                      size="icon-sm-touch"
                      className="shrink-0"
                      aria-label={t('common.add')}
                      title={t('common.add')}
                      onClick={handlePhoneAddProf}
                    >
                      <Plus className="h-4 w-4" />
                    </AddButton>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
          <DndCombatSection
            characterId={character.id}
            initialCombatStats={combatStats}
            initialExhaustion={character.exhaustion ?? 0}
            initialHitDiceUsed={character.hitDiceUsed}
            initialAttacks={character.attacks}
            initialCombatResources={character.combatResources}
            initialSpellcastingEntries={character.spellcastingEntries}
            stats={stats}
            proficiencyBonus={proficiencyBonus}
            progressionData={progressionData}
            isCompactView={isPhoneView}
            isPhoneView={isPhoneView}
            activeCompactSection={activeCompactSection}
            onLongRest={handleLongRest}
            onResetSpellSlots={handleResetSpellSlots}
          />

          <div
            id="inventory-section"
            className={cn(
              'space-y-6 md:col-span-3',
              isPhoneView &&
                activeCompactSection &&
                activeCompactSection !== 'inventory-section' &&
                'hidden',
            )}
          >
            {!isPhoneView && (
              <>
                <DndNarrativeSection
                  characterId={character.id}
                  initialData={narrativeData}
                />
                <DndAttunementSection
                  characterId={character.id}
                  initialItems={character.attunementItems}
                />
                <DndInventorySection
                  characterId={character.id}
                  initialCurrency={currencySource}
                  initialEquipment={character.equipment}
                />
              </>
            )}
            {isPhoneView && (
              <>
                <DndAttunementSection
                  characterId={character.id}
                  initialItems={character.attunementItems}
                />
                <DndInventorySection
                  characterId={character.id}
                  initialCurrency={currencySource}
                  initialEquipment={character.equipment}
                />
              </>
            )}
          </div>
        </div>
        <div className="flex flex-col gap-8">
          <DndSpellsSection
            characterId={character.id}
            initialSpells={character.spells}
            initialSpellSlots={character.spellSlots}
            isCompactView={isPhoneView}
            isPhoneView={isPhoneView}
            activeCompactSection={activeCompactSection}
            registerSpellSlotsReset={registerSpellSlotsReset}
          />

          <DndCompanionsSection
            characterId={character.id}
            companions={character.companions}
            isCompactView={isPhoneView}
            isPhoneView={isPhoneView}
            activeCompactSection={activeCompactSection}
          />
        </div>
      </div>
    );
  },
);
DndSheet.displayName = 'DndSheet';
