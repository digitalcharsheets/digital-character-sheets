'use client';

import * as React from 'react';

import { Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  useCharacterContext,
  useSectionDraft,
  useTranslation,
} from '@/games/plugin-host';

import { savingThrowValue, skillValue } from '../derive';
import { SheetCheckbox } from '../kit';
import type { ProgressionData } from '../progression-rules';
import { longRestPatch } from '../rest';
import type { DnDAlly, DnDCompanion, DnDSavingThrow, DnDSkill } from '../types';
import { DndAttunementSection } from './attunement-section';
import { DndCharacterInfoSection } from './character-info-section';
import { DndCombatSection, type CombatStats } from './combat-section';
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

const EMPTY_STRINGS: string[] = [];
const EMPTY_STAT_NOTES: NonNullable<DnDCompanion['statNotes']> = {};
const EMPTY_COMPANION_CURRENCY = { cp: 0, sp: 0, gp: 0, pp: 0, ep: 0 };

function sameStringArray(
  next: readonly string[],
  current: readonly string[],
): boolean {
  return (
    next.length === current.length &&
    next.every((item, index) => item === current[index])
  );
}

/** Новый спутник: пустое имя, остальное — дефолты листа NPC. */
export function createEmptyCompanion(): DnDCompanion {
  return {
    id: `comp-${Date.now()}`,
    name: '',
    type: '',
    size: '',
    armorClass: 10,
    initiative: 0,
    speed: '30',
    proficiencyBonus: '+2',
    stats: {
      strength: 10,
      dexterity: 10,
      constitution: 10,
      intelligence: 10,
      wisdom: 10,
      charisma: 10,
    },
    skills: [],
    hitPoints: { current: 10, max: 10 },
    actions: [],
    features: [],
    characterClass: 'NPC',
    level: 1,
    experiencePoints: 0,
    hitDice: '1d8',
    showStats: true,
    showCombat: true,
    showAttacks: true,
    showInventory: true,
    showSpells: false,
    showNarrative: false,
    showInfo: false,
    showProgression: false,
    showDivineBoons: false,
    showHitDice: true,
  };
}

/**
 * Поля спутника, которыми управляет сам лист спутника (имя/тип/размер,
 * видимость секций, прогрессия, характеристики, спасброски, навыки и прочие
 * владения), живут в общем черновике списка компаньонов. Вложенные секции
 * (бой, заклинания, инвентарь, повествование, информация, дары) держат свои
 * черновики и в правке отдают патчи сюда через `onPersist` — поэтому запись
 * в лист всегда одна и не затирает соседние правки.
 */
interface CompanionSheetProps {
  companion: DnDCompanion;
  /** Спутника ещё нет в листе: он добавлен в черновик и не сохранялся. */
  isNew: boolean;
  /** Изменить общий черновик списка компаньонов (без немедленной записи). */
  onPatch: (patch: Record<string, unknown>) => void;
  /** Изменить черновик и сразу дослать его (патч вложенной секции). */
  onPersist: (patch: Record<string, unknown>) => void;
  /** Дослать общий черновик списка (быстрое действие в просмотре). */
  onFlush: () => void;
  onDelete: () => void;
}

export function CompanionSheet({
  companion,
  isNew,
  onPatch,
  onPersist,
  onFlush,
  onDelete,
}: CompanionSheetProps) {
  const { t } = useTranslation();
  const { editMode, readOnly } = useCharacterContext();
  const companionId = `companion-${companion.id}`;

  const [expToCount, setExpToCount] = React.useState(0);
  const [newProfItem, setNewProfItem] = React.useState('');
  const spellSlotsResetRef = React.useRef<(() => void) | null>(null);
  const registerSpellSlotsReset = React.useCallback(
    (reset: (() => void) | null) => {
      spellSlotsResetRef.current = reset;
    },
    [],
  );

  /**
   * Патч собственных полей спутника. Пока у нового спутника нет имени, он
   * всё ещё нетронутый Add: `save` его отфильтрует, поэтому сразу досылаем
   * черновик, чтобы не поднимать диалог «не сохранять» на пустом.
   */
  const patchOwn = (patch: Record<string, unknown>) => {
    onPatch(patch);
    const name = typeof patch.name === 'string' ? patch.name : companion.name;
    if (isNew && name.trim() === '') onFlush();
  };

  const progressionData = React.useMemo<ProgressionData>(
    () => ({
      characterClass: companion.characterClass || companion.type || 'NPC',
      level: companion.level || 1,
      experiencePoints: companion.experiencePoints || 0,
      isMulticlass: companion.isMulticlass || false,
      multiclasses: companion.multiclasses || [],
    }),
    [
      companion.characterClass,
      companion.type,
      companion.level,
      companion.experiencePoints,
      companion.isMulticlass,
      companion.multiclasses,
    ],
  );

  const stats = companion.stats;
  const statNotes = companion.statNotes ?? EMPTY_STAT_NOTES;
  const savingThrows =
    companion.savingThrows && companion.savingThrows.length > 0
      ? companion.savingThrows
      : DEFAULT_SAVING_THROWS;
  const skills =
    companion.skills && companion.skills.length > 0
      ? companion.skills
      : DEFAULT_SKILLS;
  const otherProfSource = React.useMemo(
    () => companion.otherProficienciesAndLanguages ?? EMPTY_STRINGS,
    [companion.otherProficienciesAndLanguages],
  );

  const profBonus = parseInt(
    companion.proficiencyBonus?.replace('+', '') || '2',
  );

  // Формулы — общие с листом персонажа: вторая копия в компоненте давала
  // экспертизу в 3× мастерства и теряла ручную поправку спасбросков.
  const calculatedSkills = React.useMemo(
    () =>
      skills.map((skill) => ({
        ...skill,
        value: skillValue(skill, stats, profBonus),
      })),
    [skills, stats, profBonus],
  );

  const passivePerception =
    10 + (calculatedSkills.find((s) => s.name === 'perception')?.value || 0);

  const calculatedSavingThrows = React.useMemo(
    () =>
      savingThrows.map((st) => ({
        ...st,
        value: savingThrowValue(st, stats, profBonus),
      })),
    [savingThrows, stats, profBonus],
  );

  const setProgressionData = (next: ProgressionData) => {
    patchOwn({
      characterClass: next.characterClass,
      level: next.level,
      experiencePoints: next.experiencePoints,
      isMulticlass: next.isMulticlass,
      multiclasses: next.multiclasses,
    });
  };

  const setStats = (next: DnDCompanion['stats']) => {
    patchOwn({ stats: next });
  };

  const setStatNotes = (next: NonNullable<DnDCompanion['statNotes']>) => {
    patchOwn({ statNotes: next });
  };

  // Владения и ручные поправки сохраняем уже пересчитанными — так же, как
  // основной лист: сервер пересчитает их и сам, но файл остаётся согласованным.
  const setSavingThrows = (next: DnDSavingThrow[]) => {
    patchOwn({
      savingThrows: next.map((st) => ({
        ...st,
        value: savingThrowValue(st, stats, profBonus),
      })),
    });
  };

  const setSkills = (next: DnDSkill[]) => {
    patchOwn({
      skills: next.map((skill) => ({
        ...skill,
        value: skillValue(skill, stats, profBonus),
      })),
    });
  };

  // Прочие владения — отдельный черновик: пустой Add в просмотре не должен
  // уходить в общий патч списка, а заполненная строка — теряться.
  const otherProfDraft = useSectionDraft<string[]>({
    source: otherProfSource,
    syncKey: companionId,
    save: (value) => {
      const meaningful = value.filter((item) => item.trim() !== '');
      if (sameStringArray(meaningful, otherProfSource)) return;
      onPersist({ otherProficienciesAndLanguages: meaningful });
    },
  });
  const otherProficienciesAndLanguages = otherProfDraft.draft;
  const setOtherProficienciesAndLanguages = (next: string[]) =>
    otherProfDraft.setDraft(next);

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

  const combatStats = React.useMemo<CombatStats>(
    () => ({
      armorClass: companion.armorClass,
      // Скорость спутника в схеме — строка (shortString): «5 ft, fly 60 ft».
      // parseInt здесь терял хвост и отдавал секции число, из-за чего PUT
      // отклонялся валидацией как «speed: expected string, received number».
      speed: companion.speed ?? '30',
      initiative: companion.initiative ?? 0,
      hitPoints: companion.hitPoints || { current: 10, max: 10 },
      temporaryHitPoints: companion.temporaryHitPoints || 0,
      deathSaves: companion.deathSaves || { successes: 0, failures: 0 },
      hitPointsNotes: companion.hitPointsNotes || '',
      hpTracking: companion.hpTracking || '',
    }),
    [
      companion.armorClass,
      companion.speed,
      companion.initiative,
      companion.hitPoints,
      companion.temporaryHitPoints,
      companion.deathSaves,
      companion.hitPointsNotes,
      companion.hpTracking,
    ],
  );

  const headerData = React.useMemo(
    () => ({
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
    }),
    [
      companion.background,
      companion.race,
      companion.type,
      companion.alignment,
      companion.age,
      companion.eyes,
      companion.skin,
      companion.height,
      companion.weight,
      companion.hair,
      companion.backstory,
      companion.notes,
    ],
  );

  // Схема спутника — looseObject: старые/ручные правки могли сохранить
  // сокровища, символ и союзников, поэтому отдаём их секции повествования.
  const companionNarrative = companion as DnDCompanion & {
    treasure?: string;
    symbol?: string;
    allies?: DnDAlly[];
  };
  const narrativeData = React.useMemo(
    () => ({
      personalityTraits: companion.personalityTraits || [],
      ideals: companion.ideals || [],
      bonds: companion.bonds || [],
      flaws: companion.flaws || [],
      featuresAndTraits: companion.featuresAndTraits || [],
      divineBoons: [],
      treasure: companionNarrative.treasure,
      symbol: companionNarrative.symbol,
      allies: companionNarrative.allies,
    }),
    [
      companion.personalityTraits,
      companion.ideals,
      companion.bonds,
      companion.flaws,
      companion.featuresAndTraits,
      companionNarrative.treasure,
      companionNarrative.symbol,
      companionNarrative.allies,
    ],
  );

  const currencySource = React.useMemo(
    () => companion.currency ?? EMPTY_COMPANION_CURRENCY,
    [companion.currency],
  );

  const toggleVisibility = (key: keyof typeof show) => {
    if (readOnly) return;
    const fieldKey =
      `show${key.charAt(0).toUpperCase() + key.slice(1)}` as keyof DnDCompanion;
    patchOwn({ [fieldKey]: !show[key] });
  };

  const handleLongRest = () => {
    const patch = longRestPatch(companion);
    if (Object.keys(patch).length === 0) return;
    // Просмотр: отдых — быстрое действие, запись уходит сразу (патч + flush).
    onPersist(patch);
  };

  const handleResetSpellSlots = () => {
    if (spellSlotsResetRef.current) {
      spellSlotsResetRef.current();
      return;
    }
    // Секция заклинаний скрыта: сбрасываем ячейки в общем черновике.
    if (!companion.spellSlots) return;
    const reset = Object.fromEntries(
      Object.entries(companion.spellSlots).map(([level, slot]) => [
        Number(level),
        { max: slot.max, current: slot.max },
      ]),
    );
    onPatch({ spellSlots: reset });
  };

  const handleManualHitDiceChange = (value: string) => {
    if (editMode) {
      onPatch({ hitDice: value });
      return;
    }
    onPersist({ hitDice: value });
  };

  return (
    <Card className="border-2 p-6">
      <CardHeader className="mb-6 flex flex-col justify-between gap-4 border-b p-0 pb-4 md:flex-row md:items-center">
        <div className="flex-1">
          {editMode ? (
            <div className="space-y-2">
              <Input
                value={companion.name}
                onChange={(e) => patchOwn({ name: e.target.value })}
                className="h-10 w-full text-xl font-bold"
                placeholder={t('dnd.companionNamePlaceholder')}
              />
              <div className="flex gap-2">
                <Input
                  value={companion.type}
                  onChange={(e) => patchOwn({ type: e.target.value })}
                  className="h-8 flex-1 text-sm max-md:h-10"
                  placeholder={t('dnd.companionTypePlaceholder')}
                />
                <Input
                  value={companion.size}
                  onChange={(e) => patchOwn({ size: e.target.value })}
                  className="h-8 flex-1 text-sm max-md:h-10"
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
          {editMode && !readOnly && (
            <Button
              variant="ghost"
              size="icon-md"
              className="text-destructive-soft-foreground hover:bg-destructive/10 max-md:h-10 max-md:w-10"
              aria-label={t('common.delete')}
              onClick={onDelete}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      </CardHeader>

      {editMode && (
        <div className="bg-muted/30 mb-6 flex flex-wrap gap-4 rounded-lg border p-4">
          <Label className="mb-1 w-full text-xs font-bold uppercase">
            {t('dnd.showSections')}
          </Label>
          {(
            Object.keys(SECTION_LABELS) as Array<keyof typeof SECTION_LABELS>
          ).map((key) => (
            <div key={key} className="flex items-center gap-2">
              <SheetCheckbox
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
                idPrefix={companionId}
                progressionData={progressionData}
                setProgressionData={setProgressionData}
                flushProgression={onFlush}
                expToCount={expToCount}
                setExpToCount={setExpToCount}
                stats={stats}
              />
            )}

            {show.divineBoons && (
              <DndDivineBoonsSection
                idPrefix={companionId}
                characterId={companionId}
                initialBoons={companion.divineBoons}
                isCompactView={false}
                activeCompactSection=""
                onPersist={onPersist}
              />
            )}

            {show.info && (
              <DndCharacterInfoSection
                idPrefix={companionId}
                characterId={companionId}
                initialName={companion.name}
                initialHeaderData={headerData}
                onPersist={onPersist}
              />
            )}
          </div>

          <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-12">
            {show.stats && (
              <DndStatsSection
                idPrefix={companionId}
                stats={stats}
                setStats={setStats}
                flushStats={onFlush}
                statNotes={statNotes}
                setStatNotes={setStatNotes}
                otherProficienciesAndLanguages={otherProficienciesAndLanguages}
                setOtherProficienciesAndLanguages={
                  setOtherProficienciesAndLanguages
                }
                flushOtherProf={otherProfDraft.flush}
                newProfItem={newProfItem}
                setNewProfItem={setNewProfItem}
                isCompactView={false}
                isPhoneView={false}
                activeCompactSection=""
                proficiencyBonus={profBonus}
                passivePerception={passivePerception}
              />
            )}

            {show.stats && (
              <DndSavesSkillsSection
                idPrefix={companionId}
                savingThrows={savingThrows}
                setSavingThrows={setSavingThrows}
                flushSaves={onFlush}
                calculatedSavingThrows={calculatedSavingThrows}
                skills={skills}
                setSkills={setSkills}
                flushSkills={onFlush}
                calculatedSkills={calculatedSkills}
                isCompactView={false}
                isPhoneView={false}
                activeCompactSection=""
                proficiencyBonus={profBonus}
              />
            )}

            {show.combat && (
              <DndCombatSection
                idPrefix={companionId}
                key={`combat-${companion.id}`}
                characterId={companionId}
                initialCombatStats={combatStats}
                initialExhaustion={companion.exhaustion ?? 0}
                initialHitDiceUsed={companion.hitDiceUsed}
                initialAttacks={companion.attacks}
                initialCombatResources={companion.combatResources}
                initialSpellcastingEntries={companion.spellcastingEntries}
                stats={stats}
                proficiencyBonus={profBonus}
                progressionData={progressionData}
                isCompactView={false}
                isPhoneView={false}
                activeCompactSection=""
                manualHitDice={companion.hitDice || 'None'}
                onManualHitDiceChange={handleManualHitDiceChange}
                onLongRest={handleLongRest}
                onResetSpellSlots={handleResetSpellSlots}
                hideAttacks={!show.attacks}
                hideHitDice={!show.hitDice}
                onPersist={onPersist}
              />
            )}

            <div className="space-y-6 md:col-span-3">
              {show.narrative && (
                <DndNarrativeSection
                  idPrefix={companionId}
                  characterId={companionId}
                  initialData={narrativeData}
                  onPersist={onPersist}
                />
              )}

              {show.inventory && (
                <>
                  <DndAttunementSection
                    idPrefix={companionId}
                    characterId={companionId}
                    initialItems={companion.attunementItems}
                    onPersist={onPersist}
                  />
                  <DndInventorySection
                    idPrefix={companionId}
                    characterId={companionId}
                    initialCurrency={currencySource}
                    initialEquipment={companion.equipment}
                    onPersist={onPersist}
                  />
                </>
              )}
            </div>
          </div>

          {show.spells && (
            <DndSpellsSection
              idPrefix={companionId}
              characterId={companionId}
              initialSpells={companion.spells}
              initialSpellSlots={companion.spellSlots}
              isCompactView={false}
              isPhoneView={false}
              activeCompactSection=""
              onPersist={onPersist}
              registerSpellSlotsReset={registerSpellSlotsReset}
            />
          )}
        </div>
      </CardContent>
    </Card>
  );
}
