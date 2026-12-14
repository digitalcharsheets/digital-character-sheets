'use client';

import * as React from 'react';

import { RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { useCharacterContext, useTranslation } from '@/games/plugin-host';
import { cn } from '@/lib/utils';

import { clampInt } from '../form-values';
import type { DnDSavingThrow, DnDSkill } from '../types';

// Внутренние имена навыков — английские, для UI нужны ключ словаря и
// сокращение (STR/DEX…).
const getSkillTranslationKey = (name: string): string => {
  const map: Record<string, string> = {
    acrobatics: 'dnd.skillAcrobatics',
    animalHandling: 'dnd.skillAnimalHandling',
    arcana: 'dnd.skillArcana',
    athletics: 'dnd.skillAthletics',
    deception: 'dnd.skillDeception',
    history: 'dnd.skillHistory',
    insight: 'dnd.skillInsight',
    intimidation: 'dnd.skillIntimidation',
    investigation: 'dnd.skillInvestigation',
    medicine: 'dnd.skillMedicine',
    nature: 'dnd.skillNature',
    perception: 'dnd.skillPerception',
    performance: 'dnd.skillPerformance',
    persuasion: 'dnd.skillPersuasion',
    religion: 'dnd.skillReligion',
    sleightOfHand: 'dnd.skillSleightOfHand',
    stealth: 'dnd.skillStealth',
    survival: 'dnd.skillSurvival',
  };
  return map[name] || name;
};

// То же для спасбросков: имя в данных не совпадает с ключом словаря.
const getSaveTranslationKey = (name: string): string => {
  const map: Record<string, string> = {
    strength: 'dnd.saveStrength',
    dexterity: 'dnd.saveDexterity',
    constitution: 'dnd.saveConstitution',
    intelligence: 'dnd.saveIntelligence',
    wisdom: 'dnd.saveWisdom',
    charisma: 'dnd.saveCharisma',
  };
  return map[name.toLowerCase()] || name;
};

interface SavesSkillsSectionProps {
  /**
   * Префикс для `id` карточек. Нужен, когда секция рендерится дважды —
   * например, в листе компаньона: без префикса на странице появляются
   * дубли `id` (`stats-card`, `hit-points-card`, ...), а на них держатся
   * `htmlFor`/`aria-*` и селекторы визуальных тестов.
   */
  idPrefix?: string;
  savingThrows: DnDSavingThrow[];
  setSavingThrows: (next: DnDSavingThrow[]) => void;
  flushSaves: () => void;
  calculatedSavingThrows: DnDSavingThrow[];
  skills: DnDSkill[];
  setSkills: (next: DnDSkill[]) => void;
  flushSkills: () => void;
  calculatedSkills: DnDSkill[];
  isCompactView: boolean;
  /** Телефонная подача: только она прячет соседние секции (компакт — нет). */
  isPhoneView: boolean;
  activeCompactSection: string;
  proficiencyBonus: number;
}

export function DndSavesSkillsSection({
  savingThrows,
  setSavingThrows,
  flushSaves,
  calculatedSavingThrows,
  skills,
  setSkills,
  flushSkills,
  calculatedSkills,
  isCompactView,
  isPhoneView,
  activeCompactSection,
  proficiencyBonus,
  idPrefix,
}: SavesSkillsSectionProps) {
  const idp = idPrefix ? `${idPrefix}-` : '';
  const { editMode, readOnly } = useCharacterContext();
  const { t } = useTranslation();

  const updateSavingThrow = (index: number, updated: DnDSavingThrow) => {
    if (readOnly) return;
    setSavingThrows(
      savingThrows.map((save, idx) => (idx === index ? updated : save)),
    );
  };

  const clearSavingThrowModifier = (index: number) => {
    if (readOnly) return;
    setSavingThrows(
      savingThrows.map((save, idx) =>
        idx === index ? { ...save, manualModifier: undefined } : save,
      ),
    );
  };

  const handleSavingThrowProficient = (index: number, value: boolean) => {
    if (readOnly) return;
    setSavingThrows(
      savingThrows.map((save, idx) =>
        idx === index ? { ...save, proficient: value } : save,
      ),
    );
    // В просмотре владение — быстрое действие; в правке ждёт автосохранения.
    if (!editMode) flushSaves();
  };

  const handleSavingThrowModifier = (index: number, rawValue: string) => {
    if (readOnly) return;
    const value =
      rawValue === '' ? undefined : clampInt(rawValue, -100, 100, 0);
    updateSavingThrow(index, {
      ...savingThrows[index],
      manualModifier: value,
    });
  };

  const handleSkillProficient = (index: number, value: boolean) => {
    if (readOnly) return;
    setSkills(
      skills.map((skill, idx) =>
        idx === index
          ? {
              ...skill,
              proficient: value,
              expertise: value ? skill.expertise : false,
            }
          : skill,
      ),
    );
    if (!editMode) flushSkills();
  };

  const handleSkillExpertise = (index: number, value: boolean) => {
    if (readOnly) return;
    setSkills(
      skills.map((skill, idx) =>
        idx === index ? { ...skill, expertise: value } : skill,
      ),
    );
    if (!editMode) flushSkills();
  };

  const handleSkillModifier = (index: number, rawValue: string) => {
    if (readOnly) return;
    const value =
      rawValue === '' ? undefined : clampInt(rawValue, -100, 100, 0);
    setSkills(
      skills.map((skill, idx) =>
        idx === index ? { ...skill, manualModifier: value } : skill,
      ),
    );
  };

  const clearSkillModifier = (index: number) => {
    if (readOnly) return;
    setSkills(
      skills.map((skill, idx) =>
        idx === index ? { ...skill, manualModifier: undefined } : skill,
      ),
    );
  };

  return (
    <div
      className={cn(
        'space-y-4 md:col-span-3',
        isPhoneView && activeCompactSection !== 'stats-section' && 'hidden',
      )}
    >
      {/* PROFICIENCY BONUS BOX */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
          <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
            {t('dnd.proficiencyBonus')}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          <div className="py-2 text-center text-2xl font-black">
            +{proficiencyBonus}
          </div>
        </CardContent>
      </Card>

      <Card id={`${idp}saving-throws-card`}>
        <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
          <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
            {t('dnd.savingThrows')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 p-4 pt-0">
          {calculatedSavingThrows.map((st, i) => {
            const originalSt = savingThrows[i];
            const hasModifier = (originalSt?.manualModifier ?? 0) !== 0;

            return (
              <div
                key={st.name}
                className="border-muted flex items-center gap-2 border-b py-1 last:border-0"
              >
                <Checkbox
                  aria-label={t('dnd.proficient')}
                  checked={st.proficient}
                  disabled={readOnly}
                  onCheckedChange={(v) => handleSavingThrowProficient(i, !!v)}
                />
                <div className="w-10 text-center">
                  {editMode ? (
                    <div className="flex flex-col items-center gap-0.5">
                      <Input
                        type="number"
                        aria-label={t('dnd.modifier')}
                        value={
                          originalSt?.manualModifier === undefined
                            ? ''
                            : originalSt.manualModifier
                        }
                        onChange={(e) =>
                          handleSavingThrowModifier(i, e.target.value)
                        }
                        className="h-6 w-12 p-0 text-center text-xs"
                        placeholder="+0"
                      />
                      {hasModifier && !readOnly && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="text-muted-foreground hover:text-foreground h-4 w-4 p-0"
                          onClick={() => clearSavingThrowModifier(i)}
                          title={t('dnd.clearManualModifier')}
                        >
                          <RefreshCw className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  ) : (
                    <span
                      className={cn(
                        'text-sm font-bold',
                        hasModifier && 'text-warning',
                      )}
                    >
                      {st.value >= 0 ? '+' : ''}
                      {st.value}
                    </span>
                  )}
                </div>
                <span className="text-10px flex-1 font-bold uppercase">
                  {t(getSaveTranslationKey(st.name))}
                </span>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card id={`${idp}skills-card`}>
        <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
          <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
            {t('common.skills')}
          </CardTitle>
        </CardHeader>

        <CardContent className="space-y-1 p-4 pt-0">
          {calculatedSkills.map((sk, i) => {
            const originalSk = skills[i];
            const hasModifier = (originalSk?.manualModifier ?? 0) !== 0;
            const displayValue = sk.value;

            return (
              <div
                key={sk.name}
                className="border-muted flex items-center gap-1.5 border-b py-1 last:border-0"
              >
                <Checkbox
                  aria-label={t('dnd.proficient')}
                  checked={sk.proficient}
                  disabled={readOnly}
                  onCheckedChange={(v) => handleSkillProficient(i, !!v)}
                />
                <Checkbox
                  aria-label={t('dnd.expertise')}
                  checked={sk.expertise || false}
                  disabled={!sk.proficient || readOnly}
                  onCheckedChange={(v) => handleSkillExpertise(i, !!v)}
                  className="border-primary/50 data-[state=checked]:bg-accent"
                />
                <div className="w-10 text-center">
                  {editMode ? (
                    <div className="flex flex-col items-center gap-0.5">
                      <Input
                        type="number"
                        aria-label={t('dnd.modifier')}
                        value={
                          originalSk?.manualModifier === undefined
                            ? ''
                            : originalSk.manualModifier
                        }
                        onChange={(e) => handleSkillModifier(i, e.target.value)}
                        className="h-6 w-12 p-0 text-center text-xs"
                        placeholder="+0"
                      />
                      {hasModifier && !readOnly && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="text-muted-foreground hover:text-foreground h-4 w-4 p-0"
                          onClick={() => clearSkillModifier(i)}
                          title={t('dnd.clearManualModifier')}
                        >
                          <RefreshCw className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  ) : (
                    <span
                      className={cn(
                        'text-sm font-black',
                        hasModifier && 'text-warning',
                      )}
                    >
                      {displayValue >= 0 ? '+' : ''}
                      {displayValue}
                    </span>
                  )}
                </div>
                <span className="flex-1 text-xs font-semibold">
                  {t(getSkillTranslationKey(sk.name))}
                </span>
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
