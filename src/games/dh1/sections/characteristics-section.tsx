// src/games/dh1/sections/characteristics-section.tsx
'use client';

import * as React from 'react';

import { Info } from 'lucide-react';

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

import { STAT_UPGRADE_STEP, upgradeBonus } from '../dh-stats';
import { MicroButton } from '../kit';
import { formatMovementValue, movementFromCharacter } from '../movement';
import {
  EMPTY_STAT_UPGRADE,
  pickAllowedStats,
  statRecord,
  type DarkHeresyStatKey,
} from '../stats';
import type {
  DH1Character as Character,
  DarkHeresyStatUpgrade,
  DH1Character,
} from '../types';

type CharacteristicsDraft = {
  stats: Record<DarkHeresyStatKey, number>;
  statUpgrades: Record<DarkHeresyStatKey, DarkHeresyStatUpgrade>;
  statNotes: Record<DarkHeresyStatKey, string>;
};

/** Снять/поставить ступень апгрейда, погасив все последующие. */
function applyUpgrade(
  upgrades: Record<DarkHeresyStatKey, DarkHeresyStatUpgrade>,
  statKey: DarkHeresyStatKey,
  index: number,
  isChecked: boolean,
): Record<DarkHeresyStatKey, DarkHeresyStatUpgrade> {
  const next = { ...upgrades };
  const specific = [...(next[statKey] || [false, false, false, false])];
  specific[index] = isChecked;
  if (!isChecked) {
    for (let i = index + 1; i < specific.length; i++) specific[i] = false;
  }
  next[statKey] = specific as DarkHeresyStatUpgrade;
  return next;
}

const CharacteristicStat = ({
  label,
  fullName,
  value,
  upgrades,
  editing,
  readOnly,
  onValueChange,
  onUpgradeChange,
  notes,
  onNoteChange,
  isCompactView,
  hideNotes,
  notesForText,
  addNotesText,
}: {
  label: string;
  fullName: string;
  value: number;
  upgrades: boolean[];
  editing: boolean;
  readOnly: boolean;
  onValueChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onUpgradeChange: (index: number, checked: boolean) => void;
  notes?: string;
  onNoteChange: (note: string) => void;
  isCompactView: boolean;
  hideNotes: boolean;
  notesForText: string;
  addNotesText: string;
}) => {
  const { t } = useTranslation();
  const currentUpgrades = (
    Array.isArray(upgrades)
      ? [...upgrades, ...Array(4 - upgrades.length).fill(false)]
      : [false, false, false, false]
  ).slice(0, 4) as [boolean, boolean, boolean, boolean];
  const bonus = upgradeBonus(currentUpgrades);
  const displayValue = value + bonus;
  const isCheckboxDisabled = (index: number) => {
    if (readOnly) return true;
    if (!currentUpgrades[index] && index > 0 && !currentUpgrades[index - 1])
      return true;
    return false;
  };
  return (
    <div className="bg-background relative flex h-full min-h-[80px] flex-col justify-between rounded-lg border px-0.5 py-1 text-center">
      <div className="text-muted-foreground text-10px px-1 font-semibold tracking-wide uppercase">
        {isCompactView ? label : `${fullName} (${label})`}
      </div>
      {!hideNotes && (
        <Popover>
          <PopoverTrigger asChild>
            <MicroButton
              variant={notes ? 'secondary' : 'ghost'}
              aria-label={`${label} - ${t('common.notes')}`}
              className="absolute top-0.5 right-0.5"
            >
              <Info className="h-3 w-3" />
            </MicroButton>
          </PopoverTrigger>
          <PopoverContent className="w-64">
            {/* LANDMARK 2: Using translated strings inside the notes popover */}
            <Label className="mb-2 block text-xs">
              {notesForText} {fullName}
            </Label>
            <Textarea
              defaultValue={notes || ''}
              onBlur={(e) => onNoteChange(e.target.value)}
              aria-label={`${notesForText} ${fullName}`}
              placeholder={addNotesText}
              className="min-h-[100px] text-sm"
            />
          </PopoverContent>
        </Popover>
      )}
      <div className="mb-1 flex items-center justify-center gap-1">
        {editing ? (
          <Input
            type="number"
            aria-label={fullName}
            value={value === 0 ? '' : value}
            onChange={onValueChange}
            className="h-8 w-14 [appearance:textfield] text-center text-base font-bold [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
        ) : (
          <div className="text-primary w-10 text-center text-base font-bold">
            {displayValue}
          </div>
        )}
        <div className="flex flex-col gap-1 pr-1">
          {currentUpgrades.map((checked, index) => (
            <Checkbox
              key={index}
              aria-label={`${fullName}: ${t('dh1.statUpgrades')} +${(index + 1) * STAT_UPGRADE_STEP}`}
              checked={checked}
              disabled={isCheckboxDisabled(index)}
              onCheckedChange={(c) => onUpgradeChange(index, !!c)}
              className="h-3 w-3"
            />
          ))}
        </div>
      </div>
    </div>
  );
};

interface CharacteristicsSectionProps {
  character: DH1Character;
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
  // ─── LANDMARK: DH1 CHARACTERISTICS ───
  // У 1-й редакции девять характеристик: `influence` — поле 2e.
  const source = React.useMemo<CharacteristicsDraft>(
    () => ({
      stats: statRecord<number>(character, 'stats', 0),
      statUpgrades: statRecord<DarkHeresyStatUpgrade>(
        character,
        'statUpgrades',
        EMPTY_STAT_UPGRADE,
      ),
      statNotes: statRecord<string>(character, 'statNotes', ''),
    }),
    // `statRecord` читает весь снимок листа; пересборка на его смену дешевле,
    // чем риск рассинхрона с внешним обновлением.
    [character],
  );

  // Сохраняем только ключи редакции: старый файл с influence не должен
  // вернуть поле в данные dh1. Пишем лишь изменённые поля, чтобы правка
  // характеристик не переписывала заметки (и наоборот).
  const draft = useSectionDraft<CharacteristicsDraft>({
    source,
    syncKey: character.id,
    save: (value) => {
      const patch: Partial<DH1Character> = {};
      if (value.stats !== source.stats) {
        patch.stats = pickAllowedStats(value.stats) as Character['stats'];
      }
      if (value.statUpgrades !== source.statUpgrades) {
        patch.statUpgrades = pickAllowedStats(
          value.statUpgrades,
        ) as Character['statUpgrades'];
      }
      if (value.statNotes !== source.statNotes) {
        patch.statNotes = pickAllowedStats(
          value.statNotes,
        ) as Character['statNotes'];
      }
      if (Object.keys(patch).length === 0) return;
      updateCharacter(character.id, patch);
    },
  });

  // ─── LANDMARK: DH1 CHARACTERISTIC LIST ───
  const characteristics = [
    { key: 'weaponSkill' },
    { key: 'ballisticSkill' },
    { key: 'strength' },
    { key: 'toughness' },
    { key: 'agility' },
    { key: 'intelligence' },
    { key: 'perception' },
    { key: 'willpower' },
    { key: 'fellowship' },
  ] as const;
  // ─── END DH1 CHARACTERISTIC LIST ───

  const handleUpgradeChange = (
    statKey: DarkHeresyStatKey,
    index: number,
    isChecked: boolean,
  ) => {
    if (readOnly) return;
    if (editMode) {
      draft.setDraft((prev) => ({
        ...prev,
        statUpgrades: applyUpgrade(
          prev.statUpgrades,
          statKey,
          index,
          isChecked,
        ),
      }));
      return;
    }
    updateCharacter(character.id, {
      statUpgrades: pickAllowedStats(
        applyUpgrade(source.statUpgrades, statKey, index, isChecked),
      ),
    } as Partial<Character>);
  };

  const handleNoteChange = (statKey: DarkHeresyStatKey, note: string) => {
    if (readOnly) return;
    if (editMode) {
      draft.setDraft((prev) => ({
        ...prev,
        statNotes: { ...prev.statNotes, [statKey]: note },
      }));
      return;
    }
    updateCharacter(character.id, {
      statNotes: pickAllowedStats({
        ...source.statNotes,
        [statKey]: note,
      }),
    } as Partial<Character>);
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
            label={t(`dh1.${char.key}Abbr`)}
            // Полное имя — по ключу характеристики, а не по label: label может быть сокращён.
            fullName={t(`dh1.${char.key}`)}
            value={draft.draft.stats[char.key]}
            upgrades={draft.draft.statUpgrades[char.key]}
            editing={editMode}
            readOnly={readOnly}
            onValueChange={(e) =>
              draft.setDraft((prev) => ({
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
            notes={draft.draft.statNotes[char.key] || undefined}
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
                      {t('dh1.halfMove')}
                    </Label>
                    <div className="text-primary text-lg font-bold">
                      {formatMovementValue(movement.walkHalf)}
                    </div>
                  </div>
                  <div className="bg-background rounded-lg border p-2 text-center">
                    <Label className="text-muted-foreground text-10px font-bold uppercase">
                      {t('dh1.moveFull')}
                    </Label>
                    <div className="text-primary text-lg font-bold">
                      {formatMovementValue(movement.walkFull)}
                    </div>
                  </div>
                  <div className="bg-background rounded-lg border p-2 text-center">
                    <Label className="text-muted-foreground text-10px font-bold uppercase">
                      {t('dh1.charge')}
                    </Label>
                    <div className="text-primary text-lg font-bold">
                      {formatMovementValue(movement.charge)}
                    </div>
                  </div>
                  <div className="bg-background rounded-lg border p-2 text-center">
                    <Label className="text-muted-foreground text-10px font-bold uppercase">
                      {t('dh1.run')}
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
