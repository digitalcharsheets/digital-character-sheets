'use client';

import * as React from 'react';

import { Edit, Save, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCharacterContext, useTranslation } from '@/games/plugin-host';

import { savingThrowValue, skillValue } from '../derive';
import { longRestPatch } from '../rest';
import type { DnDCompanion, DnDSavingThrow, DnDSkill } from '../types';
import { DndAttunementSection } from './attunement-section';
import { DndCharacterInfoSection } from './character-info-section';
import { DndCombatSection } from './combat-section';
import { DndDivineBoonsSection } from './divine-boons-section';
import { DndInventorySection } from './inventory-section';
import { DndNarrativeSection } from './narrative-section';
import { DndProgressionSection } from './progression-section';
import { DndSavesSkillsSection } from './saves-skills-section';
import { DndSpellsSection } from './spells-section';
import { DndStatsSection } from './stats-section';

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

const DEFAULT_SAVING_THROWS: DnDSavingThrow[] = [
  { name: 'strength', proficient: false, value: 0 },
  { name: 'dexterity', proficient: false, value: 0 },
  { name: 'constitution', proficient: false, value: 0 },
  { name: 'intelligence', proficient: false, value: 0 },
  { name: 'wisdom', proficient: false, value: 0 },
  { name: 'charisma', proficient: false, value: 0 },
];

const SECTION_LABELS: Record<string, string> = {
  stats: 'common.characteristics',
  combat: 'dnd.combatStats',
  attacks: 'dnd.attacksAndSpellcasting',
  inventory: 'common.inventory',
  spells: 'dnd.spells',
  narrative: 'dnd.narrativeSection',
  info: 'dnd.characterInfo',
  progression: 'common.progression',
  divineBoons: 'dnd.divineBoons',
  hitDice: 'dnd.hitDice',
};

interface CompanionSheetProps {
  companion: DnDCompanion;
  onUpdate: (updates: Partial<DnDCompanion>) => void;
  onDelete: () => void;
  isEditing: boolean;
  onToggleEdit: () => void;
}

export const CompanionSheet = React.forwardRef<
  { saveAll: () => void },
  CompanionSheetProps
>(function CompanionSheet(
  { companion, onUpdate, onDelete, isEditing, onToggleEdit },
  ref,
) {
  const { t } = useTranslation();
  const { showEditButtons } = useCharacterContext();
  const narrativeRef = React.useRef<{ saveAll: () => void }>(null);
  const attunementRef = React.useRef<{ saveAll: () => void }>(null);
  const inventoryRef = React.useRef<{ saveAll: () => void }>(null);
  const characterInfoRef = React.useRef<{ saveAll: () => void }>(null);
  const combatRef = React.useRef<{ saveAll: () => void }>(null);
  const boonsRef = React.useRef<{ saveAll: () => void }>(null);
  const spellsRef = React.useRef<{ saveAll: () => void }>(null);

  const [isProgressionEditing, setIsProgressionEditing] = React.useState(false);
  const [isStatsEditing, setIsStatsEditing] = React.useState(false);
  const [isSavesEditing, setIsSavesEditing] = React.useState(false);
  const [isSkillsEditing, setIsSkillsEditing] = React.useState(false);
  const [isOtherProficienciesEditing, setIsOtherProficienciesEditing] =
    React.useState(false);

  const [progressionData, setProgressionData] = React.useState({
    characterClass: companion.characterClass || companion.type || 'NPC',
    level: companion.level || 1,
    experiencePoints: companion.experiencePoints || 0,
    isMulticlass: companion.isMulticlass || false,
    multiclasses: companion.multiclasses || [],
  });
  const [expToCount, setExpToCount] = React.useState(0);

  const [stats, setStats] = React.useState(companion.stats);
  const [savingThrows, setSavingThrows] = React.useState<DnDSavingThrow[]>(
    companion.savingThrows && companion.savingThrows.length > 0
      ? companion.savingThrows
      : DEFAULT_SAVING_THROWS,
  );
  const [skills, setSkills] = React.useState(
    companion.skills && companion.skills.length > 0
      ? companion.skills
      : DEFAULT_SKILLS,
  );
  const [otherProficienciesAndLanguages, setOtherProficienciesAndLanguages] =
    React.useState<string[]>(companion.otherProficienciesAndLanguages || []);
  const [newProfItem, setNewProfItem] = React.useState('');

  const profBonus = parseInt(
    companion.proficiencyBonus?.replace('+', '') || '2',
  );

  // Формулы — общие с листом персонажа: вторая копия в компоненте давала
  // экспертизу в 3× мастерства и теряла ручную поправку спасбросков.
  const calculatedSkills = React.useMemo(() => {
    return skills.map((skill) =>
      isSkillsEditing
        ? skill
        : { ...skill, value: skillValue(skill, stats, profBonus) },
    );
  }, [skills, stats, profBonus, isSkillsEditing]);

  const passivePerception =
    10 + (calculatedSkills.find((s) => s.name === 'perception')?.value || 0);

  const calculatedSavingThrows = React.useMemo(() => {
    return savingThrows.map((st) => ({
      ...st,
      value: savingThrowValue(st, stats, profBonus),
    }));
  }, [savingThrows, stats, profBonus]);

  const handleSaveProgression = React.useCallback(() => {
    onUpdate({ ...progressionData });
    setIsProgressionEditing(false);
  }, [progressionData, onUpdate]);

  // Опыт компаньона сохраняется сразу, как и у основного персонажа.
  const handlePersistExperience = React.useCallback(
    (experiencePoints: number, level: number) => {
      onUpdate({ experiencePoints, level });
    },
    [onUpdate],
  );

  const handleSaveStats = React.useCallback(() => {
    onUpdate({ stats });
    setIsStatsEditing(false);
  }, [stats, onUpdate]);

  const handleSaveSaves = React.useCallback(() => {
    onUpdate({ savingThrows: calculatedSavingThrows });
    setIsSavesEditing(false);
  }, [calculatedSavingThrows, onUpdate]);

  const handleSaveSkills = React.useCallback(() => {
    onUpdate({ skills: calculatedSkills });
    setIsSkillsEditing(false);
  }, [calculatedSkills, onUpdate]);

  const handleSaveOtherProf = React.useCallback(() => {
    onUpdate({ otherProficienciesAndLanguages });
    setIsOtherProficienciesEditing(false);
  }, [otherProficienciesAndLanguages, onUpdate]);

  const show = {
    stats: companion.showStats ?? true,
    combat: companion.showCombat ?? true,
    attacks: companion.showAttacks ?? true,
    inventory: companion.showInventory ?? true,
    spells: companion.showSpells ?? false,
    narrative: companion.showNarrative ?? false,
    info: companion.showInfo ?? false,
    progression: companion.showProgression ?? false,
    divineBoons: companion.showDivineBoons ?? false,
    hitDice: companion.showHitDice ?? true,
  };

  const combatStats = React.useMemo(
    () => ({
      armorClass: companion.armorClass,
      // Скорость спутника в схеме — строка (shortString): «5 ft, fly 60 ft».
      // parseInt здесь терял хвост и отдавал секции число, из-за чего PUT
      // отклонялся валидацией как «speed: expected string, received number».
      speed: companion.speed ?? '30',
      hitPoints: companion.hitPoints || { current: 10, max: 10 },
      temporaryHitPoints: companion.temporaryHitPoints || 0,
      deathSaves: companion.deathSaves || { successes: 0, failures: 0 },
      hitPointsNotes: companion.hitPointsNotes || '',
      hpTracking: companion.hpTracking || '',
    }),
    [
      companion.armorClass,
      companion.speed,
      companion.hitPoints,
      companion.temporaryHitPoints,
      companion.deathSaves,
      companion.hitPointsNotes,
      companion.hpTracking,
    ],
  );

  const stableEmptyArray = React.useMemo(() => [], []);
  const stableEmptyObject = React.useMemo(() => ({}), []);

  const toggleVisibility = (key: keyof typeof show) => {
    const fieldKey =
      `show${key.charAt(0).toUpperCase() + key.slice(1)}` as keyof DnDCompanion;
    onUpdate({ [fieldKey]: !show[key] });
  };

  // Хостовый «сохранить всё» (история, гостевая ссылка, уход со страницы)
  // должен забрать и открытые редакторы спутника: до этого ссылки на секции
  // создавались, но не вызывались, и правка терялась при навигации.
  React.useImperativeHandle(
    ref,
    () => ({
      saveAll: () => {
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
      },
    }),
    [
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
    ],
  );

  return (
    <Card className="border-2 p-6">
      <CardHeader className="mb-6 flex flex-col justify-between gap-4 border-b p-0 pb-4 md:flex-row md:items-center">
        <div className="flex-1">
          {isEditing ? (
            <div className="space-y-2">
              <Input
                value={companion.name}
                onChange={(e) => onUpdate({ name: e.target.value })}
                className="h-10 w-full text-xl font-bold"
                placeholder={t('dnd.companionNamePlaceholder')}
              />
              <div className="flex gap-2">
                <Input
                  value={companion.type}
                  onChange={(e) => onUpdate({ type: e.target.value })}
                  className="h-8 flex-1 text-sm"
                  placeholder={t('dnd.companionTypePlaceholder')}
                />
                <Input
                  value={companion.size}
                  onChange={(e) => onUpdate({ size: e.target.value })}
                  className="h-8 flex-1 text-sm"
                  placeholder={t('dnd.companionSizePlaceholder')}
                />
              </div>
            </div>
          ) : (
            <div>
              <CardTitle className="text-2xl font-bold">
                {companion.name || t('dnd.unnamedCompanion')}
              </CardTitle>
              {(companion.type || companion.size) && (
                <p className="text-muted-foreground mt-1 text-sm">
                  {companion.size}
                  {companion.size && companion.type ? ', ' : ''}
                  {companion.type}
                </p>
              )}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {(showEditButtons || isEditing) && (
            <Button
              data-testid={isEditing ? 'save-button' : 'edit-button'}
              aria-label={isEditing ? t('common.save') : t('common.edit')}
              size="icon-md"
              variant={isEditing ? 'default' : 'outline'}
              onClick={onToggleEdit}
            >
              {isEditing ? (
                <Save className="h-4 w-4" />
              ) : (
                <Edit className="h-4 w-4" />
              )}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-md"
            className="text-destructive-soft-foreground hover:bg-destructive/10"
            onClick={onDelete}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>

      {isEditing && (
        <div className="bg-muted/30 mb-6 flex flex-wrap gap-4 rounded-lg border p-4">
          <Label className="mb-1 w-full text-xs font-bold uppercase">
            {t('dnd.showSections')}
          </Label>
          {(
            Object.keys(SECTION_LABELS) as Array<keyof typeof SECTION_LABELS>
          ).map((key) => (
            <div key={key} className="flex items-center gap-2">
              <Checkbox
                id={`show-${companion.id}-${key}`}
                checked={show[key as keyof typeof show]}
                onCheckedChange={() =>
                  toggleVisibility(key as keyof typeof show)
                }
              />
              <Label
                htmlFor={`show-${companion.id}-${key}`}
                className="cursor-pointer text-sm capitalize"
              >
                {t(SECTION_LABELS[key])}
              </Label>
            </div>
          ))}
        </div>
      )}

      <CardContent className="p-0">
        <div className="space-y-8">
          <div className="flex flex-col items-stretch gap-6 md:flex-row">
            {show.progression && (
              <DndProgressionSection
                idPrefix={`companion-${companion.id}`}
                progressionData={progressionData}
                setProgressionData={setProgressionData}
                expToCount={expToCount}
                setExpToCount={setExpToCount}
                isProgressionEditing={isProgressionEditing}
                setIsProgressionEditing={setIsProgressionEditing}
                handleSaveProgression={handleSaveProgression}
                stats={stats}
                onPersistExperience={handlePersistExperience}
                onPersistProgression={(patch) => onUpdate(patch)}
              />
            )}

            {show.divineBoons && (
              <DndDivineBoonsSection
                idPrefix={`companion-${companion.id}`}
                ref={boonsRef}
                characterId={`companion-${companion.id}`}
                initialBoons={companion.divineBoons || []}
                isCompactView={false}
                activeCompactSection=""
              />
            )}

            {show.info && (
              <DndCharacterInfoSection
                idPrefix={`companion-${companion.id}`}
                ref={characterInfoRef}
                characterId={`companion-${companion.id}`}
                initialName={companion.name}
                initialHeaderData={{
                  background: companion.background || '',
                  race: companion.race || companion.type || '',
                  alignment: companion.alignment || '',
                  age: companion.age || '',
                  eyes: companion.eyes || '',
                  skin: companion.skin || '',
                  height: companion.height || '',
                  weight: companion.weight || '',
                  hair: companion.hair || '',
                  backstory: companion.backstory || '',
                  notes: companion.notes || '',
                }}
              />
            )}
          </div>

          <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-12">
            {show.stats && (
              <DndStatsSection
                idPrefix={`companion-${companion.id}`}
                characterId={`companion-${companion.id}`}
                stats={stats}
                setStats={setStats}
                isStatsEditing={isStatsEditing}
                setIsStatsEditing={setIsStatsEditing}
                handleSaveStats={handleSaveStats}
                statNotes={companion.statNotes}
                otherProficienciesAndLanguages={otherProficienciesAndLanguages}
                setOtherProficienciesAndLanguages={
                  setOtherProficienciesAndLanguages
                }
                isOtherProficienciesEditing={isOtherProficienciesEditing}
                setIsOtherProficienciesEditing={setIsOtherProficienciesEditing}
                newProfItem={newProfItem}
                setNewProfItem={setNewProfItem}
                handleSaveOtherProf={handleSaveOtherProf}
                isCompactView={false}
                isPhoneView={false}
                activeCompactSection=""
                proficiencyBonus={profBonus}
                passivePerception={passivePerception}
              />
            )}

            {show.stats && (
              <DndSavesSkillsSection
                idPrefix={`companion-${companion.id}`}
                characterId={`companion-${companion.id}`}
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
                isCompactView={false}
                isPhoneView={false}
                activeCompactSection=""
                proficiencyBonus={profBonus}
              />
            )}

            {show.combat && (
              <DndCombatSection
                idPrefix={`companion-${companion.id}`}
                key={`combat-${companion.id}`}
                ref={combatRef}
                characterId={`companion-${companion.id}`}
                initialCombatStats={{
                  ...combatStats,
                  initiative: companion.initiative ?? 0,
                }}
                initialExhaustion={companion.exhaustion || 0}
                initialHitDiceUsed={companion.hitDiceUsed ?? stableEmptyObject}
                initialAttacks={companion.attacks ?? stableEmptyArray}
                initialCombatResources={
                  companion.combatResources ?? stableEmptyArray
                }
                initialSpellcastingEntries={
                  companion.spellcastingEntries ?? stableEmptyArray
                }
                stats={stats}
                proficiencyBonus={profBonus}
                progressionData={progressionData}
                isCompactView={false}
                isPhoneView={false}
                activeCompactSection=""
                manualHitDice={companion.hitDice || 'None'}
                onManualHitDiceChange={(value) => onUpdate({ hitDice: value })}
                onLongRest={() => onUpdate(longRestPatch(companion))}
                hideAttacks={!show.attacks}
                hideHitDice={!show.hitDice}
              />
            )}

            <div className="space-y-6 md:col-span-3">
              {show.narrative && (
                <DndNarrativeSection
                  idPrefix={`companion-${companion.id}`}
                  ref={narrativeRef}
                  characterId={`companion-${companion.id}`}
                  initialData={{
                    personalityTraits: companion.personalityTraits || [],
                    ideals: companion.ideals || [],
                    bonds: companion.bonds || [],
                    flaws: companion.flaws || [],
                    featuresAndTraits: companion.featuresAndTraits || [],
                    divineBoons: [],
                  }}
                />
              )}

              {show.inventory && (
                <>
                  <DndAttunementSection
                    idPrefix={`companion-${companion.id}`}
                    ref={attunementRef}
                    characterId={`companion-${companion.id}`}
                    initialItems={companion.attunementItems || []}
                  />
                  <DndInventorySection
                    idPrefix={`companion-${companion.id}`}
                    ref={inventoryRef}
                    characterId={`companion-${companion.id}`}
                    initialCurrency={
                      companion.currency || {
                        cp: 0,
                        sp: 0,
                        ep: 0,
                        gp: 0,
                        pp: 0,
                      }
                    }
                    initialEquipment={companion.equipment || []}
                  />
                </>
              )}
            </div>
          </div>

          {show.spells && (
            <DndSpellsSection
              ref={spellsRef}
              idPrefix={`companion-${companion.id}`}
              characterId={`companion-${companion.id}`}
              initialSpells={companion.spells || []}
              initialSpellSlots={companion.spellSlots}
              isCompactView={false}
              isPhoneView={false}
              activeCompactSection=""
            />
          )}
        </div>
      </CardContent>
    </Card>
  );
});
