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
import { useCharacterContext, useTranslation } from '@/games/plugin-host';
import { cn } from '@/lib/utils';

import { getDarkHeresyCapabilities } from '../capabilities';
import { upgradeBonus } from '../dh-stats';
import { DH2E_STAT_STEPS } from '../dh2e-rules';
import { formatMovementValue, movementFromCharacter } from '../movement';
import {
  EMPTY_STAT_UPGRADE,
  pickAllowedStats,
  statRecord,
  type DarkHeresyStatKey,
} from '../stats';
import type {
  DH2Character as Character,
  DarkHeresyStatUpgrade,
  DH2Character,
} from '../types';
import { EditSaveButton } from './dh-ui-helpers';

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
    if (editing) return true;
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
         * правке значение по-прежнему можно вписать числом.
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
                hideIndicator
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
  onEditingChange?: (val: boolean) => void;
}

export const CharacteristicsSection = React.forwardRef<
  { saveAll: () => void },
  CharacteristicsSectionProps
>(
  (
    {
      character,
      isCompactView,
      isPhoneView,
      isSkillsPanelCollapsed,
      isEquipmentPanelCollapsed,
      onEditingChange,
    },
    ref,
  ) => {
    const { updateCharacter, hideNotes, showEditButtons } =
      useCharacterContext();
    const { t } = useTranslation();
    const capabilities = getDarkHeresyCapabilities(character);
    const [isCharacteristicsEditing, setIsCharacteristicsEditing] =
      React.useState(false);
    // ─── LANDMARK: EDITION-AGNOSTIC STAT VIEW ───
    // Характеристики приводятся к одному словарю (девять + influence).
    // Для dh1 ключ influence отфильтровывается при сохранении, поэтому
    // лишнего поля в данных не появляется.
    const [editableStats, setEditableStats] = React.useState(() =>
      statRecord<number>(character, 'stats', 0),
    );
    const [editableStatUpgrades, setEditableStatUpgrades] = React.useState(() =>
      statRecord<DarkHeresyStatUpgrade>(
        character,
        'statUpgrades',
        EMPTY_STAT_UPGRADE,
      ),
    );

    // ─── LANDMARK: SYNC EDITABLE STATE WITH CHARACTER DATA ───
    React.useEffect(() => {
      setEditableStats(statRecord<number>(character, 'stats', 0));
      setEditableStatUpgrades(
        statRecord<DarkHeresyStatUpgrade>(
          character,
          'statUpgrades',
          EMPTY_STAT_UPGRADE,
        ),
      );
    }, [character]);
    // ─── END SYNC EDITABLE STATE ───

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

    const handleSaveCharacteristics = React.useCallback(() => {
      // Сохраняем только ключи, которые существуют в редакции: dh1 не должен
      // получить influence, даже если он был в форме/старом файле.
      updateCharacter(character.id, {
        stats: pickAllowedStats(editableStats, capabilities.influence),
        statUpgrades: pickAllowedStats(
          editableStatUpgrades,
          capabilities.influence,
        ),
      } as Partial<Character>);
      setIsCharacteristicsEditing(false);
    }, [
      character.id,
      editableStats,
      editableStatUpgrades,
      updateCharacter,
      capabilities.influence,
    ]);

    const isAnyEditing = isCharacteristicsEditing;
    React.useEffect(() => {
      onEditingChange?.(isAnyEditing);
    }, [isAnyEditing, onEditingChange]);

    React.useImperativeHandle(
      ref,
      () => ({
        saveAll: () => {
          if (isCharacteristicsEditing) handleSaveCharacteristics();
        },
      }),
      [isCharacteristicsEditing, handleSaveCharacteristics],
    );

    const handleUpgradeChange = (
      statKey: DarkHeresyStatKey,
      index: number,
      isChecked: boolean,
    ) => {
      const apply = (
        upgrades: Record<DarkHeresyStatKey, DarkHeresyStatUpgrade>,
      ) => {
        const next = { ...upgrades };
        const specific = [
          ...(next[statKey] || [false, false, false, false, false]),
        ];
        specific[index] = isChecked;
        if (!isChecked)
          for (let i = index + 1; i < specific.length; i++) specific[i] = false;
        next[statKey] = specific as DarkHeresyStatUpgrade;
        return next;
      };

      if (isCharacteristicsEditing) {
        setEditableStatUpgrades((prev) => apply(prev));
      } else {
        updateCharacter(character.id, {
          statUpgrades: pickAllowedStats(
            apply(
              statRecord<DarkHeresyStatUpgrade>(
                character,
                'statUpgrades',
                EMPTY_STAT_UPGRADE,
              ),
            ),
            capabilities.influence,
          ),
        } as Partial<Character>);
      }
    };

    /**
     * Влияние меняется сразу, как Безумие и Порча: в правке шаг копится в
     * локальном состоянии и уходит на сервер по «Сохранить», в чтении —
     * сохраняется сразу.
     */
    const handleInfluenceStep = (delta: number) => {
      const step = (base: number) => Math.max(0, base + delta);
      if (isCharacteristicsEditing) {
        setEditableStats((prev) => ({
          ...prev,
          influence: step(prev.influence || 0),
        }));
        return;
      }
      const stats = statRecord<number>(character, 'stats', 0);
      updateCharacter(character.id, {
        stats: { ...stats, influence: step(stats.influence || 0) },
      } as Partial<Character>);
    };

    const currentStats = statRecord<number>(character, 'stats', 0);
    const currentUpgrades = statRecord<DarkHeresyStatUpgrade>(
      character,
      'statUpgrades',
      EMPTY_STAT_UPGRADE,
    );
    const currentNotes = statRecord<string>(character, 'statNotes', '');

    return (
      <Card id="characteristics-card">
        <CardHeader className="flex flex-row items-center justify-between px-6 pt-3 pb-6">
          <CardTitle className="font-headline">
            {t('common.characteristics')}
          </CardTitle>
          {(showEditButtons || isCharacteristicsEditing) && (
            <EditSaveButton
              editing={isCharacteristicsEditing}
              onEdit={() => setIsCharacteristicsEditing(true)}
              onSave={handleSaveCharacteristics}
            />
          )}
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
              value={
                isCharacteristicsEditing
                  ? editableStats[char.key]
                  : currentStats[char.key]
              }
              upgrades={
                isCharacteristicsEditing
                  ? editableStatUpgrades[char.key]
                  : currentUpgrades[char.key]
              }
              upgradeTitles={upgradeTitles}
              editing={isCharacteristicsEditing}
              onValueChange={(e) =>
                setEditableStats((prev) => ({
                  ...prev,
                  [char.key]: parseInt(e.target.value, 10) || 0,
                }))
              }
              onUpgradeChange={(index, checked) =>
                handleUpgradeChange(char.key, index, checked)
              }
              onStep={handleInfluenceStep}
              notes={currentNotes[char.key] || undefined}
              onNoteChange={(note) => {
                updateCharacter(character.id, {
                  statNotes: pickAllowedStats(
                    { ...currentNotes, [char.key]: note },
                    capabilities.influence,
                  ),
                } as Partial<Character>);
              }}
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
  },
);
CharacteristicsSection.displayName = 'CharacteristicsSection';
