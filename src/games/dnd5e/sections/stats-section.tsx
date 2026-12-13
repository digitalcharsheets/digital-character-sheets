'use client';

import * as React from 'react';

import { Edit, Info, Plus, Save, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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

import { abilityModifier } from '../derive';
import { clampInt } from '../form-values';

type DnDStats = {
  strength: number;
  dexterity: number;
  constitution: number;
  intelligence: number;
  wisdom: number;
  charisma: number;
};
type DnDStatNotes = {
  strength?: string;
  dexterity?: string;
  constitution?: string;
  intelligence?: string;
  wisdom?: string;
  charisma?: string;
};

const StatBox = ({
  label,
  value,
  editing,
  onChange,
  isCompactView,
  notes,
  onNoteChange,
  hideNotes,
}: {
  label: string;
  value: number;
  editing: boolean;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  isCompactView: boolean;
  notes?: string;
  onNoteChange: (val: string) => void;
  hideNotes: boolean;
}) => {
  const { t } = useTranslation();
  const modifier = abilityModifier(value);
  const displayModifier = modifier >= 0 ? `+${modifier}` : modifier.toString();
  return (
    <div
      className={cn(
        'bg-background relative flex flex-col items-center justify-center rounded-lg border text-center',
        isCompactView ? 'p-1' : 'p-4',
      )}
    >
      {!hideNotes && (
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant={notes ? 'secondary' : 'ghost'}
              size="icon"
              className="absolute top-1 right-1 h-5 w-5"
              aria-label={`${t('common.notesFor')} ${label}`}
            >
              <Info className="h-3 w-3" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64">
            <Label className="mb-2 block text-xs">
              {t('common.notesFor')} {label}
            </Label>
            <Textarea
              defaultValue={notes || ''}
              onBlur={(e) => onNoteChange(e.target.value)}
              placeholder={`${t('common.addNotes')}...`}
              className="min-h-[100px] text-sm"
            />
          </PopoverContent>
        </Popover>
      )}
      <div
        className={cn(
          'text-muted-foreground text-10px font-bold tracking-wider uppercase',
          isCompactView && 'text-8px',
        )}
      >
        {label}
      </div>
      <div className="mt-1">
        {editing ? (
          <Input
            type="number"
            aria-label={label}
            min={1}
            max={30}
            value={value === 0 ? '' : value}
            onChange={onChange}
            className={cn(
              'h-7 w-24 text-center text-base font-bold',
              isCompactView && 'h-6 w-16 text-sm',
            )}
          />
        ) : (
          <div
            className={cn(
              'text-muted-foreground text-base font-bold',
              isCompactView && 'text-sm',
            )}
          >
            {value}
          </div>
        )}
      </div>
      <div className="mt-2 w-full">
        <div className="text-muted-foreground text-8px mb-0.5 font-bold uppercase">
          {t('dnd.mod')}
        </div>
        <div
          className={cn(
            'border-border bg-background text-foreground rounded border py-1 text-base font-bold shadow-inner',
            isCompactView && 'py-0.5 text-sm',
          )}
        >
          {displayModifier}
        </div>
      </div>
    </div>
  );
};

const EditSaveButton = ({
  editing,
  onEdit,
  onSave,
}: {
  editing: boolean;
  onEdit: () => void;
  onSave: () => void;
}) => {
  const { t } = useTranslation();
  return editing ? (
    <Button
      data-testid="save-button"
      aria-label={t('common.save')}
      size="icon-sm"
      variant="ghost"
      onClick={onSave}
    >
      <Save className="h-4 w-4" />
    </Button>
  ) : (
    <Button
      data-testid="edit-button"
      aria-label={t('common.edit')}
      size="icon-sm"
      variant="outline"
      onClick={onEdit}
    >
      <Edit className="h-4 w-4" />
    </Button>
  );
};

interface StatsSectionProps {
  /**
   * Префикс для `id` карточек. Нужен, когда секция рендерится дважды —
   * например, в листе компаньона: без префикса на странице появляются
   * дубли `id` (`stats-card`, `hit-points-card`, ...), а на них держатся
   * `htmlFor`/`aria-*` и селекторы визуальных тестов.
   */
  idPrefix?: string;
  characterId: string;
  stats: DnDStats;
  setStats: React.Dispatch<React.SetStateAction<DnDStats>>;
  isStatsEditing: boolean;
  setIsStatsEditing: React.Dispatch<React.SetStateAction<boolean>>;
  handleSaveStats: () => void;
  statNotes?: DnDStatNotes;
  otherProficienciesAndLanguages: string[];
  setOtherProficienciesAndLanguages: React.Dispatch<
    React.SetStateAction<string[]>
  >;
  isOtherProficienciesEditing: boolean;
  setIsOtherProficienciesEditing: React.Dispatch<React.SetStateAction<boolean>>;
  newProfItem: string;
  setNewProfItem: React.Dispatch<React.SetStateAction<string>>;
  handleSaveOtherProf: () => void;
  isCompactView: boolean;
  /** Телефонная подача: только она прячет соседние секции (компакт — нет). */
  isPhoneView: boolean;
  activeCompactSection: string;
  proficiencyBonus: number;
  passivePerception: number;
}

export function DndStatsSection({
  characterId,
  stats,
  setStats,
  isStatsEditing,
  setIsStatsEditing,
  handleSaveStats,
  statNotes,
  otherProficienciesAndLanguages,
  setOtherProficienciesAndLanguages,
  isOtherProficienciesEditing,
  setIsOtherProficienciesEditing,
  newProfItem,
  setNewProfItem,
  handleSaveOtherProf,
  isCompactView,
  isPhoneView,
  activeCompactSection,
  proficiencyBonus,
  passivePerception,
  idPrefix,
}: StatsSectionProps) {
  const idp = idPrefix ? `${idPrefix}-` : '';
  const { updateCharacter, showEditButtons, hideNotes } = useCharacterContext();
  const { t } = useTranslation();

  const wisdomMod = abilityModifier(stats.wisdom);

  return (
    <div
      className={cn(
        'space-y-4 md:col-span-2',
        isPhoneView && activeCompactSection !== 'stats-section' && 'hidden',
      )}
    >
      {!isPhoneView && (
        <Card id={`${idp}stats-card`}>
          <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
            <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
              {t('common.characteristics')}
            </CardTitle>
            {(showEditButtons || isStatsEditing) && (
              <EditSaveButton
                editing={isStatsEditing}
                onEdit={() => setIsStatsEditing(true)}
                onSave={handleSaveStats}
              />
            )}
          </CardHeader>
          <CardContent className="space-y-3 p-4 pt-0">
            {[
              'strength',
              'dexterity',
              'constitution',
              'intelligence',
              'wisdom',
              'charisma',
            ].map((key) => (
              <StatBox
                key={key}
                label={t(`common.${key}`)}
                value={stats[key as keyof DnDStats]}
                editing={isStatsEditing}
                onChange={(e) =>
                  setStats({
                    ...stats,
                    [key]: clampInt(e.target.value, 1, 30, 1),
                  })
                }
                isCompactView={isCompactView}
                notes={statNotes?.[key as keyof DnDStatNotes]}
                onNoteChange={(v) =>
                  updateCharacter(characterId, {
                    statNotes: { ...(statNotes || {}), [key]: v },
                  })
                }
                hideNotes={hideNotes}
              />
            ))}

            <div className="mt-3 border-t pt-3">
              <div className="border-primary/20 bg-primary/5 flex items-center justify-between rounded-lg border p-3">
                <div className="flex flex-col">
                  <Label className="text-muted-foreground text-10px font-bold uppercase">
                    {t('dnd.passivePerception')}
                  </Label>
                  <span className="text-muted-foreground text-10px">
                    10 + {t('dnd.wisdomMod')}{' '}
                    {passivePerception > 10 + wisdomMod
                      ? `+ ${passivePerception - (10 + wisdomMod)}`
                      : ''}
                  </span>
                </div>
                <div className="text-primary text-2xl font-black">
                  {passivePerception}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {!isPhoneView && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
            <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
              {t('dnd.otherProficienciesAndLanguages')}
            </CardTitle>
            {(showEditButtons || isOtherProficienciesEditing) && (
              <EditSaveButton
                editing={isOtherProficienciesEditing}
                onEdit={() => setIsOtherProficienciesEditing(true)}
                onSave={handleSaveOtherProf}
              />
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
                  <span className="font-medium break-words">&bull; {it}</span>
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
    </div>
  );
}
