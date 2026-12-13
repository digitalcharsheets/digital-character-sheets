'use client';

import * as React from 'react';

import { Edit, Plus, Save, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useCharacterContext, useTranslation } from '@/games/plugin-host';
import { cn } from '@/lib/utils';

import { abilityModifier, deriveDnd5e } from './derive';
import { syncMulticlassDisabled } from './progression-rules';
import { longRestPatch } from './rest';
import { DndAttunementSection } from './sections/attunement-section';
import { DndCharacterInfoSection } from './sections/character-info-section';
import { DndCombatSection } from './sections/combat-section';
import { DndCompanionsSection } from './sections/companions-section';
import { DndDivineBoonsSection } from './sections/divine-boons-section';
import { DndInventorySection } from './sections/inventory-section';
import { DndNarrativeSection } from './sections/narrative-section';
import { DndProgressionSection } from './sections/progression-section';
import { DndSavesSkillsSection } from './sections/saves-skills-section';
import { DndSpellsSection } from './sections/spells-section';
import { DndStatsSection } from './sections/stats-section';
import styles from './sheet.module.css';
import { DnD5eCharacter, DnDCompanion, DnDSkill } from './types';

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

export const DndSheet = React.forwardRef<any, DndSheetProps>(
  ({ character, isCompactView, isPhoneView, activeCompactSection }, ref) => {
    const { updateCharacter, showEditButtons, setHasUnsavedChanges } =
      useCharacterContext();
    const { t } = useTranslation();

    const narrativeRef = React.useRef<{ saveAll: () => void }>(null);
    const attunementRef = React.useRef<{ saveAll: () => void }>(null);
    const inventoryRef = React.useRef<{ saveAll: () => void }>(null);
    const characterInfoRef = React.useRef<{ saveAll: () => void }>(null);
    const combatRef = React.useRef<{ saveAll: () => void }>(null);
    const boonsRef = React.useRef<{ saveAll: () => void }>(null);
    const spellsRef = React.useRef<{ saveAll: () => void }>(null);
    const companionsRef = React.useRef<{ saveAll: () => void }>(null);

    const [isProgressionEditing, setIsProgressionEditing] =
      React.useState(false);
    const [isStatsEditing, setIsStatsEditing] = React.useState(false);
    const [isSavesEditing, setIsSavesEditing] = React.useState(false);
    const [isSkillsEditing, setIsSkillsEditing] = React.useState(false);
    const [isOtherProficienciesEditing, setIsOtherProficienciesEditing] =
      React.useState(false);

    const [progressionData, setProgressionData] = React.useState({
      characterClass: character.characterClass,
      level: character.level,
      experiencePoints: character.experiencePoints || 0,
      isMulticlass: character.isMulticlass || false,
      multiclasses: character.multiclasses || [],
    });
    const [expToCount, setExpToCount] = React.useState(0);
    const [stats, setStats] = React.useState(character.stats);
    const [savingThrows, setSavingThrows] = React.useState(
      character.savingThrows && character.savingThrows.length > 0
        ? character.savingThrows
        : [],
    );
    const [skills, setSkills] = React.useState(
      character.skills && character.skills.length > 0
        ? character.skills
        : DEFAULT_SKILLS,
    );
    const [otherProficienciesAndLanguages, setOtherProficienciesAndLanguages] =
      React.useState<string[]>(character.otherProficienciesAndLanguages || []);
    const [newProfItem, setNewProfItem] = React.useState('');
    const companions = character.companions || [];
    const setCompanions = (
      newCompanions:
        DnDCompanion[] | ((prev: DnDCompanion[]) => DnDCompanion[]),
    ) => {
      const resolvedCompanions =
        typeof newCompanions === 'function'
          ? newCompanions(companions)
          : newCompanions;
      updateCharacter(character.id, { companions: resolvedCompanions });
    };

    // ─── LANDMARK: DND_REMOTE_RESYNC ───
    // Обновление листа из другой вкладки/устройства приходит новым объектом
    // `character`, но локальные редакторы инициализируются один раз. Без
    // синхронизации Save отправлял старые массивы и откатывал чужую правку.
    // Открытый редактор не трогаем: в нём живёт черновик пользователя.
    React.useEffect(() => {
      if (isStatsEditing) return;
      setStats(character.stats);
    }, [character.stats, isStatsEditing]);

    React.useEffect(() => {
      if (isSavesEditing) return;
      setSavingThrows(
        character.savingThrows && character.savingThrows.length > 0
          ? character.savingThrows
          : [],
      );
    }, [character.savingThrows, isSavesEditing]);

    React.useEffect(() => {
      if (isSkillsEditing) return;
      setSkills(
        character.skills && character.skills.length > 0
          ? character.skills
          : DEFAULT_SKILLS,
      );
    }, [character.skills, isSkillsEditing]);

    React.useEffect(() => {
      if (isOtherProficienciesEditing) return;
      setOtherProficienciesAndLanguages(
        character.otherProficienciesAndLanguages || [],
      );
    }, [character.otherProficienciesAndLanguages, isOtherProficienciesEditing]);

    React.useEffect(() => {
      if (isProgressionEditing) return;
      setProgressionData({
        characterClass: character.characterClass,
        level: character.level,
        experiencePoints: character.experiencePoints || 0,
        isMulticlass: character.isMulticlass || false,
        multiclasses: character.multiclasses || [],
      });
    }, [
      character.characterClass,
      character.level,
      character.experiencePoints,
      character.isMulticlass,
      character.multiclasses,
      isProgressionEditing,
    ]);

    // ─── LANDMARK: DND_DIRTY_TRACKING ───
    // Пока открыт хотя бы один редактор секции, уход со страницы должен
    // предупредить о несохранённых правках — независимо от редакции.
    const isAnyEditing =
      isProgressionEditing ||
      isStatsEditing ||
      isSavesEditing ||
      isSkillsEditing ||
      isOtherProficienciesEditing;
    React.useEffect(() => {
      setHasUnsavedChanges(isAnyEditing);
    }, [isAnyEditing, setHasUnsavedChanges]);

    // Опыт больше не ждёт кнопку Save: Add и ручной ввод пишутся сразу.
    // Вместе с уровнем пересчитываем и ветки мультикласса: после снижения
    // опыта они могут выйти за бюджет, и отдельный патч без `multiclasses`
    // сервер отклоняет по инварианту — опыт пропадал вместе с правкой.
    const handlePersistExperience = React.useCallback(
      (experiencePoints: number, level: number) => {
        const nextProgression = syncMulticlassDisabled({
          ...progressionData,
          experiencePoints,
          level,
        });
        if (nextProgression !== progressionData) {
          setProgressionData(nextProgression);
        }
        updateCharacter(character.id, {
          experiencePoints,
          level,
          ...(nextProgression.isMulticlass
            ? { multiclasses: nextProgression.multiclasses }
            : {}),
        });
      },
      [character.id, progressionData, updateCharacter],
    );

    // Производные значения считает та же функция, что и сервер:
    // собственных формул у листа нет, иначе клиент и файл расходятся.
    const derived = React.useMemo(
      () =>
        deriveDnd5e({
          ...character,
          level: progressionData.level,
          stats,
          savingThrows,
          skills,
        }),
      [character, progressionData.level, stats, savingThrows, skills],
    );
    const proficiencyBonus = derived.proficiencyBonus;

    const calculatedSkills = derived.skills;

    const passivePerception =
      10 + (calculatedSkills.find((s) => s.name === 'perception')?.value || 0);
    const conMod = abilityModifier(character.stats?.constitution ?? 10);
    const baseMaxHp = 8 + conMod;
    const safeHitPoints =
      character.hitPoints && character.hitPoints.max > 0
        ? character.hitPoints
        : { current: baseMaxHp, max: baseMaxHp };

    const calculatedSavingThrows = derived.savingThrows;

    // Долгий отдых — по PHB: хиты, половина костей, ячейки, истощение −1,
    // временные хиты и спасброски от смерти. Патч собирает чистая функция.
    const handleLongRest = React.useCallback(() => {
      updateCharacter(character.id, longRestPatch(character));
    }, [character, updateCharacter]);

    const handleSaveProgression = React.useCallback(() => {
      updateCharacter(character.id, { ...progressionData });
      setIsProgressionEditing(false);
    }, [character.id, progressionData, updateCharacter]);
    const handleSaveStats = React.useCallback(() => {
      updateCharacter(character.id, { stats });
      setIsStatsEditing(false);
    }, [character.id, stats, updateCharacter]);
    const handleSaveSaves = React.useCallback(() => {
      updateCharacter(character.id, { savingThrows: calculatedSavingThrows });
      setIsSavesEditing(false);
    }, [character.id, calculatedSavingThrows, updateCharacter]);
    const handleSaveSkills = React.useCallback(() => {
      updateCharacter(character.id, { skills: calculatedSkills });
      setIsSkillsEditing(false);
    }, [character.id, calculatedSkills, updateCharacter]);
    const handleSaveOtherProf = React.useCallback(() => {
      updateCharacter(character.id, {
        otherProficienciesAndLanguages: otherProficienciesAndLanguages,
      });
      setIsOtherProficienciesEditing(false);
    }, [character.id, otherProficienciesAndLanguages, updateCharacter]);

    const handleSaveAll = React.useCallback(() => {
      if (isProgressionEditing) handleSaveProgression();
      if (isStatsEditing) handleSaveStats();
      if (isSavesEditing) handleSaveSaves();
      if (isSkillsEditing) handleSaveSkills();
      if (isOtherProficienciesEditing) handleSaveOtherProf();
      characterInfoRef.current?.saveAll();
      combatRef.current?.saveAll();
      narrativeRef.current?.saveAll();
      attunementRef.current?.saveAll();
      inventoryRef.current?.saveAll();
      boonsRef.current?.saveAll();
      spellsRef.current?.saveAll();
      companionsRef.current?.saveAll();
    }, [
      isProgressionEditing,
      isStatsEditing,
      isSavesEditing,
      isSkillsEditing,
      isOtherProficienciesEditing,
      handleSaveProgression,
      handleSaveStats,
      handleSaveSaves,
      handleSaveSkills,
      handleSaveOtherProf,
    ]);

    React.useImperativeHandle(ref, () => ({ saveAll: handleSaveAll }));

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
            <div className="absolute top-2 right-2">
              {(showEditButtons || isStatsEditing) && (
                <Button
                  data-testid="compact-stats-edit-button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={
                    isStatsEditing ? t('common.save') : t('common.edit')
                  }
                  onClick={() => {
                    if (isStatsEditing) {
                      handleSaveStats();
                    } else {
                      setIsStatsEditing(true);
                    }
                  }}
                >
                  {isStatsEditing ? (
                    <Save className="h-4 w-4" />
                  ) : (
                    <Edit className="h-4 w-4" />
                  )}
                </Button>
              )}
            </div>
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
                      {t(`common.${key}`).slice(0, 3).toUpperCase()}
                    </span>
                    {isStatsEditing ? (
                      <Input
                        type="number"
                        min={1}
                        max={30}
                        value={val}
                        onChange={(e) =>
                          setStats({
                            ...stats,
                            [key]: parseInt(e.target.value) || 1,
                          })
                        }
                        className="mt-1 h-6 w-12 p-0 text-center text-xs"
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
              expToCount={expToCount}
              setExpToCount={setExpToCount}
              isProgressionEditing={isProgressionEditing}
              setIsProgressionEditing={setIsProgressionEditing}
              handleSaveProgression={handleSaveProgression}
              stats={stats}
              onPersistExperience={handlePersistExperience}
              onPersistProgression={(patch) =>
                updateCharacter(character.id, patch)
              }
            />
            {(progressionData.level >= 20 ||
              character.allowDivineBoonsBeforeLevel20) && (
              <DndDivineBoonsSection
                ref={boonsRef}
                characterId={character.id}
                initialBoons={character.divineBoons || []}
                isCompactView={isPhoneView}
                activeCompactSection={activeCompactSection}
              />
            )}
            <DndCharacterInfoSection
              ref={characterInfoRef}
              characterId={character.id}
              initialName={character.name}
              initialHeaderData={{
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
              }}
            />
            {isPhoneView && (
              <DndNarrativeSection
                ref={narrativeRef}
                characterId={character.id}
                initialData={{
                  personalityTraits: character.personalityTraits || [],
                  ideals: character.ideals || [],
                  bonds: character.bonds || [],
                  flaws: character.flaws || [],
                  featuresAndTraits: character.featuresAndTraits || [],
                  divineBoons: character.divineBoons || [],
                  treasure: character.treasure,
                  symbol: character.symbol,
                  allies: character.allies,
                }}
              />
            )}
          </div>
        </div>

        <div className="sheet-main-grid grid grid-cols-1 items-start gap-6 md:grid-cols-12">
          <DndStatsSection
            characterId={character.id}
            stats={stats}
            setStats={setStats}
            isStatsEditing={isStatsEditing}
            setIsStatsEditing={setIsStatsEditing}
            handleSaveStats={handleSaveStats}
            statNotes={character.statNotes}
            otherProficienciesAndLanguages={otherProficienciesAndLanguages}
            setOtherProficienciesAndLanguages={
              setOtherProficienciesAndLanguages
            }
            isOtherProficienciesEditing={isOtherProficienciesEditing}
            setIsOtherProficienciesEditing={setIsOtherProficienciesEditing}
            newProfItem={newProfItem}
            setNewProfItem={setNewProfItem}
            handleSaveOtherProf={handleSaveOtherProf}
            isCompactView={isPhoneView}
            isPhoneView={isPhoneView}
            activeCompactSection={activeCompactSection}
            proficiencyBonus={proficiencyBonus}
            passivePerception={passivePerception}
          />
          <DndSavesSkillsSection
            characterId={character.id}
            savingThrows={savingThrows}
            setSavingThrows={setSavingThrows}
            isSavesEditing={isSavesEditing}
            setIsSavesEditing={setIsSavesEditing}
            handleSaveSaves={handleSaveSaves}
            calculatedSavingThrows={calculatedSavingThrows}
            skills={skills}
            setSkills={setSkills}
            isSkillsEditing={isSkillsEditing}
            setIsSkillsEditing={setIsSkillsEditing}
            handleSaveSkills={handleSaveSkills}
            calculatedSkills={calculatedSkills}
            isCompactView={isPhoneView}
            isPhoneView={isPhoneView}
            activeCompactSection={activeCompactSection}
            proficiencyBonus={proficiencyBonus}
          />
          {isPhoneView && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
                <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
                  {t('dnd.otherProficienciesAndLanguages')}
                </CardTitle>
                {(showEditButtons || isOtherProficienciesEditing) && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={
                      isOtherProficienciesEditing
                        ? t('common.save')
                        : t('common.edit')
                    }
                    onClick={() => {
                      if (isOtherProficienciesEditing) {
                        handleSaveOtherProf();
                      } else {
                        setIsOtherProficienciesEditing(true);
                      }
                    }}
                  >
                    {isOtherProficienciesEditing ? (
                      <Save className="h-4 w-4" />
                    ) : (
                      <Edit className="h-4 w-4" />
                    )}
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-2 p-4 pt-0">
                {otherProficienciesAndLanguages.map((it, i) => (
                  <div
                    key={i}
                    className="bg-muted/10 text-10px flex justify-between rounded p-1.5"
                  >
                    {isOtherProficienciesEditing ? (
                      <Input
                        value={it}
                        onChange={(e) => {
                          const n = [...otherProficienciesAndLanguages];
                          n[i] = e.target.value;
                          setOtherProficienciesAndLanguages(n);
                        }}
                        className="text-10px mr-2 h-6 flex-1"
                      />
                    ) : (
                      <span className="font-medium break-words">
                        &bull; {it}
                      </span>
                    )}
                    {isOtherProficienciesEditing && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-destructive-soft-foreground h-5 w-5"
                        onClick={() =>
                          setOtherProficienciesAndLanguages(
                            otherProficienciesAndLanguages.filter(
                              (_, idx) => idx !== i,
                            ),
                          )
                        }
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                ))}
                {isOtherProficienciesEditing && (
                  <div className="flex gap-2 border-t pt-2">
                    <Input
                      placeholder={t('dnd.newItemPlaceholder')}
                      value={newProfItem}
                      onChange={(e) => setNewProfItem(e.target.value)}
                      className="text-10px h-7"
                    />
                    <Button
                      size="sm"
                      className="h-7"
                      onClick={() => {
                        if (newProfItem.trim()) {
                          setOtherProficienciesAndLanguages([
                            ...otherProficienciesAndLanguages,
                            newProfItem.trim(),
                          ]);
                          setNewProfItem('');
                        }
                      }}
                    >
                      <Plus className="h-3 w-3" />
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
          <DndCombatSection
            ref={combatRef}
            characterId={character.id}
            initialCombatStats={{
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
            }}
            initialExhaustion={character.exhaustion || 0}
            initialHitDiceUsed={character.hitDiceUsed || {}}
            initialAttacks={character.attacks || []}
            initialCombatResources={character.combatResources || []}
            initialSpellcastingEntries={character.spellcastingEntries || []}
            stats={stats}
            proficiencyBonus={proficiencyBonus}
            progressionData={progressionData}
            isCompactView={isPhoneView}
            isPhoneView={isPhoneView}
            activeCompactSection={activeCompactSection}
            onLongRest={handleLongRest}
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
                  ref={narrativeRef}
                  characterId={character.id}
                  initialData={{
                    personalityTraits: character.personalityTraits || [],
                    ideals: character.ideals || [],
                    bonds: character.bonds || [],
                    flaws: character.flaws || [],
                    featuresAndTraits: character.featuresAndTraits || [],
                    divineBoons: character.divineBoons || [],
                    treasure: character.treasure,
                    symbol: character.symbol,
                    allies: character.allies,
                  }}
                />
                <DndAttunementSection
                  ref={attunementRef}
                  characterId={character.id}
                  initialItems={character.attunementItems || []}
                />
                <DndInventorySection
                  ref={inventoryRef}
                  characterId={character.id}
                  initialCurrency={
                    character.currency || {
                      cp: 0,
                      sp: 0,
                      ep: 0,
                      gp: 150,
                      pp: 5,
                    }
                  }
                  initialEquipment={character.equipment ?? []}
                />
              </>
            )}
            {isPhoneView && (
              <>
                <DndAttunementSection
                  ref={attunementRef}
                  characterId={character.id}
                  initialItems={character.attunementItems || []}
                />
                <DndInventorySection
                  ref={inventoryRef}
                  characterId={character.id}
                  initialCurrency={
                    character.currency || {
                      cp: 0,
                      sp: 0,
                      ep: 0,
                      gp: 150,
                      pp: 5,
                    }
                  }
                  initialEquipment={character.equipment ?? []}
                />
              </>
            )}
          </div>
        </div>
        <div className="flex flex-col gap-8">
          <DndSpellsSection
            ref={spellsRef}
            characterId={character.id}
            initialSpells={character.spells || []}
            initialSpellSlots={character.spellSlots}
            isCompactView={isPhoneView}
            isPhoneView={isPhoneView}
            activeCompactSection={activeCompactSection}
          />

          <DndCompanionsSection
            ref={companionsRef}
            characterId={character.id}
            companions={companions}
            setCompanions={setCompanions}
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
