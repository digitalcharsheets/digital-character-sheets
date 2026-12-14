// src/games/dh2/sections/characteristics-section.tsx
'use client';

import * as React from 'react';

import { Info, Minus, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import {
  useCharacterContext,
  useSectionDraft,
  useTranslation,
} from '@/games/plugin-host';
import { cn } from '@/lib/utils';

import { getDarkHeresyCapabilities } from '../capabilities';
import {
  characteristicsPatch,
  characteristicsSource,
  toggleStatUpgrade,
} from '../characteristics-draft';
import { upgradeBonus } from '../dh-stats';
import { DH2E_STAT_STEPS } from '../dh2e-rules';
import { formatMovementValue, movementFromCharacter } from '../movement';
import type { DarkHeresyStatKey } from '../stats';
import type { DH2Character } from '../types';

const CharacteristicStat = ({
  statKey,
  label,
  fullName,
  value,
  upgrades,
  upgradeTitles,
  editing,
  onValueChange,
  onUpgradeChange,
  onStep,
  notes,
  onNoteChange,
  isCompactView,
  hideNotes,
  notesForText,
  addNotesText,
}: {
  statKey: DarkHeresyStatKey;
  label: string;
  fullName: string;
  value: number;
  upgrades: boolean[];
  upgradeTitles: readonly string[];
  editing: boolean;
  onValueChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onUpgradeChange: (index: number, checked: boolean) => void;
  onStep: (delta: number) => void;
  notes?: string;
  onNoteChange: (note: string) => void;
  isCompactView: boolean;
  hideNotes: boolean;
  notesForText: string;
  addNotesText: string;
}) => {
  const { t } = useTranslation();
  const isInfluence = statKey === 'influence';
  const currentUpgrades = (
    Array.isArray(upgrades)
      ? [...upgrades, ...Array(5 - upgrades.length).fill(false)]
      : [false, false, false, false, false]
  ).slice(0, 5);
  const bonus = upgradeBonus(currentUpgrades);
  const displayValue = value + bonus;
  const isCheckboxDisabled = (index: number) => {
    if (!currentUpgrades[index] && index > 0 && !currentUpgrades[index - 1])
      return true;
    return false;
  };
  return (
    <div
      data-testid={`stat-${statKey}`}
      className="bg-background relative flex h-full min-h-[80px] flex-col justify-between rounded-lg border px-0.5 py-1 text-center"
    >
      <div className="text-muted-foreground text-10px px-1 font-semibold tracking-wide uppercase">
        {isCompactView ? label : `${fullName} (${label})`}
      </div>
      {!hideNotes && (
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant={notes ? 'secondary' : 'ghost'}
              size="icon"
              aria-label={`${label} - ${t('common.notes')}`}
              className="absolute top-0.5 right-0.5 h-5 w-5"
            >
              <Info className="h-3 w-3" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64">
            {/* LANDMARK 2: Using translated strings inside the notes popover */}
            <Label className="mb-2 block text-xs">
              {notesForText} {fullName}
            </Label>
            <Textarea
              defaultValue={notes || ''}
              onBlur={(e) => onNoteChange(e.target.value)}
              placeholder={addNotesText}
              className="min-h-[100px] text-sm"
            />
          </PopoverContent>
        </Popover>
      )}
      {isInfluence ? (
        /*
         * У Влияния в 2e нет ступеней повышения: оно меняется по сюжету и
         * решению ГМ. Вместо галочек — шаг −/+ как у Безумия и Порчи; в
         * правке значение можно вписать числом.
         */
        <div className="mb-1 flex flex-1 items-center justify-center gap-1">
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="h-5 w-5"
            onClick={() => onStep(-1)}
            disabled={value <= 0}
            aria-label={t('dh2.decreaseInfluence')}
            data-testid="influence-decrease"
          >
            <Minus className="h-3 w-3" />
          </Button>
          {editing ? (
            <Input
              type="number"
              value={value === 0 ? '' : value}
              onChange={onValueChange}
              aria-label={fullName}
              data-testid="influence-input"
              className="h-8 w-14 [appearance:textfield] text-center text-base font-bold [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
          ) : (
            <div
              data-testid="influence-value"
              className="text-primary w-10 text-center text-base font-bold"
            >
              {displayValue}
            </div>
          )}
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="h-5 w-5"
            onClick={() => onStep(1)}
            aria-label={t('dh2.increaseInfluence')}
            data-testid="influence-increase"
          >
            <Plus className="h-3 w-3" />
          </Button>
        </div>
      ) : (
        <div className="mb-1 flex items-center justify-center gap-1">
          {editing ? (
            <Input
              type="number"
              value={value === 0 ? '' : value}
              onChange={onValueChange}
              className="h-8 w-14 [appearance:textfield] text-center text-base font-bold [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
          ) : (
            <div className="text-primary w-10 text-center text-base font-bold">
              {displayValue}
            </div>
          )}
          <div className="flex flex-col items-center gap-1 pr-1">
            {currentUpgrades.map((checked, index) => (
              <Checkbox
                key={index}
                checked={checked}
                disabled={isCheckboxDisabled(index)}
                onCheckedChange={(c) => onUpgradeChange(index, !!c)}
                title={upgradeTitles[index]}
                aria-label={upgradeTitles[index]}
                className="h-3 w-3"
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

interface CharacteristicsSectionProps {
  character: DH2Character;
  isCompactView: boolean;
  /** Телефонная подача: только она прячет блок перемещения. */
  isPhoneView: boolean;
  isSkillsPanelCollapsed: boolean;
  isEquipmentPanelCollapsed: boolean;
}

export function CharacteristicsSection({
  character,
  isCompactView,
  isPhoneView,
  isSkillsPanelCollapsed,
  isEquipmentPanelCollapsed,
}: CharacteristicsSectionProps) {
  const { updateCharacter, editMode, hideNotes, readOnly } =
    useCharacterContext();
  const { t } = useTranslation();
  const capabilities = getDarkHeresyCapabilities(character);
  // ─── LANDMARK: EDITION-AGNOSTIC STAT VIEW ───
  // Характеристики приводятся к одному словарю (девять + influence).
  // Для dh1 ключ influence отфильтровывается при сохранении, поэтому
  // лишнего поля в данных не появляется.
  const {
    stats: statsValue,
    statUpgrades: statUpgradesValue,
    statNotes: statNotesValue,
  } = character;
  const source = React.useMemo(
    () =>
      characteristicsSource({
        stats: statsValue,
        statUpgrades: statUpgradesValue,
        statNotes: statNotesValue,
      }),
    [statsValue, statUpgradesValue, statNotesValue],
  );

  const { draft, setDraft, setPatch, flush } = useSectionDraft({
    source,
    syncKey: character.id,
    save: (value) => {
      const patch = characteristicsPatch(value, source, capabilities.influence);
      if (Object.keys(patch).length === 0) return;
      updateCharacter(character.id, patch);
    },
  });

  // ─── LANDMARK: DYNAMIC CHARACTERISTICS BASED ON CAPABILITIES ───
  const upgradeTitles = React.useMemo(
    () => DH2E_STAT_STEPS.map((step) => t(step.labelKey)),
    [t],
  );

  const characteristics = React.useMemo(() => {
    const base = [
      { key: 'weaponSkill' },
      { key: 'ballisticSkill' },
      { key: 'strength' },
      { key: 'toughness' },
      { key: 'agility' },
      { key: 'intelligence' },
      { key: 'perception' },
      { key: 'willpower' },
      { key: 'fellowship' },
      { key: 'influence' },
    ] as const;

    if (!capabilities.influence) {
      return base.filter((char) => char.key !== 'influence');
    }
    return base;
  }, [capabilities.influence]);
  // ─── END DYNAMIC CHARACTERISTICS ───

  const handleUpgradeChange = (
    statKey: DarkHeresyStatKey,
    index: number,
    isChecked: boolean,
  ) => {
    if (readOnly) return;
    setPatch({
      statUpgrades: toggleStatUpgrade(
        draft.statUpgrades,
        statKey,
        index,
        isChecked,
      ),
    });
    // В просмотре апгрейд уходит сразу; в правке ждёт паузы/blur.
    if (!editMode) flush();
  };

  /**
   * Влияние меняется сразу, как Безумие и Порча: в правке шаг копится в
   * черновике, в просмотре — сохраняется сразу.
   */
  const handleInfluenceStep = (delta: number) => {
    if (readOnly) return;
    setDraft((prev) => ({
      ...prev,
      stats: {
        ...prev.stats,
        influence: Math.max(0, (prev.stats.influence || 0) + delta),
      },
    }));
    if (!editMode) flush();
  };

  /**
   * Заметка из поповера: в просмотре пишется сразу, в правке — в черновик,
   * откуда её досылают blur/пауза автосохранения.
   */
  const handleNoteChange = (statKey: DarkHeresyStatKey, note: string) => {
    if (readOnly) return;
    setDraft((prev) => ({
      ...prev,
      statNotes: { ...prev.statNotes, [statKey]: note },
    }));
    if (!editMode) flush();
  };

  return (
    <Card id="characteristics-card">
      <CardHeader className="flex flex-row items-center justify-between px-6 pt-3 pb-6">
        <CardTitle className="font-headline">
          {t('common.characteristics')}
        </CardTitle>
      </CardHeader>
      <CardContent
        className={cn(
          'space-y-2',
          isSkillsPanelCollapsed && isEquipmentPanelCollapsed
            ? 'grid grid-cols-2 gap-2 !space-y-0 sm:grid-cols-3 md:grid-cols-5'
            : 'grid grid-cols-1 gap-2',
        )}
      >
        {characteristics.map((char) => (
          <CharacteristicStat
            key={char.key}
            statKey={char.key}
            label={t(`dh2.${char.key}Abbr`)}
            // Полное имя — по ключу характеристики, а не по label: label может быть сокращён.
            fullName={t(`dh2.${char.key}`)}
            value={draft.stats[char.key]}
            upgrades={draft.statUpgrades[char.key]}
            upgradeTitles={upgradeTitles}
            editing={editMode}
            onValueChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                stats: {
                  ...prev.stats,
                  [char.key]: parseInt(e.target.value, 10) || 0,
                },
              }))
            }
            onUpgradeChange={(index, checked) =>
              handleUpgradeChange(char.key, index, checked)
            }
            onStep={handleInfluenceStep}
            notes={draft.statNotes[char.key] || undefined}
            onNoteChange={(note) => handleNoteChange(char.key, note)}
            isCompactView={isCompactView}
            hideNotes={hideNotes}
            // Поповер заметок не знает про i18n: готовые строки передаёт родитель.
            notesForText={t('common.notesFor')}
            addNotesText={t('common.addNotes')}
          />
        ))}
      </CardContent>
      {/* Desktop Movement Display */}
      {!isPhoneView && (
        <CardContent className="pt-0">
          {/* 2x2 на всех языках: в 4 колонки английские подписи
                переносились в две строки и ячейки выглядели тесно. */}
          <div className="grid grid-cols-2 gap-2">
            {(() => {
              const movement = movementFromCharacter(character);
              return (
                <>
                  <div className="bg-background rounded-lg border p-2 text-center">
                    <Label className="text-muted-foreground text-10px font-bold uppercase">
                      {t('dh2.halfMove')}
                    </Label>
                    <div className="text-primary text-lg font-bold">
                      {formatMovementValue(movement.walkHalf)}
                    </div>
                  </div>
                  <div className="bg-background rounded-lg border p-2 text-center">
                    <Label className="text-muted-foreground text-10px font-bold uppercase">
                      {t('dh2.moveFull')}
                    </Label>
                    <div className="text-primary text-lg font-bold">
                      {formatMovementValue(movement.walkFull)}
                    </div>
                  </div>
                  <div className="bg-background rounded-lg border p-2 text-center">
                    <Label className="text-muted-foreground text-10px font-bold uppercase">
                      {t('dh2.charge')}
                    </Label>
                    <div className="text-primary text-lg font-bold">
                      {formatMovementValue(movement.charge)}
                    </div>
                  </div>
                  <div className="bg-background rounded-lg border p-2 text-center">
                    <Label className="text-muted-foreground text-10px font-bold uppercase">
                      {t('dh2.run')}
                    </Label>
                    <div className="text-primary text-lg font-bold">
                      {formatMovementValue(movement.run)}
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </CardContent>
      )}
    </Card>
  );
}
