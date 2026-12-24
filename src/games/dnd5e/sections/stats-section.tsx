'use client';

import * as React from 'react';

import { Plus, Trash2 } from 'lucide-react';

import { AddButton } from '@/components/ui/add-button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NoteButton } from '@/components/ui/note-button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { useCharacterContext, useTranslation } from '@/games/plugin-host';
import { cn } from '@/lib/utils';

import { abilityNameLabel } from '../ability-labels';
import { abilityModifier } from '../derive';
import { clampInt } from '../form-values';
import { MicroButton, MicroTitle } from '../kit';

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
  readOnly,
}: {
  label: string;
  value: number;
  editing: boolean;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  isCompactView: boolean;
  notes?: string;
  onNoteChange: (val: string) => void;
  hideNotes: boolean;
  readOnly: boolean;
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
            <NoteButton
              hasNote={Boolean(notes)}
              label={`${t('common.notesFor')} ${label}`}
              size="compact"
              className="absolute top-1 right-1"
            />
          </PopoverTrigger>
          <PopoverContent className="w-64">
            <Label className="mb-2 block text-xs">
              {t('common.notesFor')} {label}
            </Label>
            <Textarea
              defaultValue={notes || ''}
              readOnly={readOnly}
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
              'h-7 w-24 text-center text-base font-bold max-md:h-10',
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

interface StatsSectionProps {
  /**
   * Префикс для `id` карточек. Нужен, когда секция рендерится дважды —
   * например, в листе компаньона: без префикса на странице появляются
   * дубли `id` (`stats-card`, `hit-points-card`, ...), а на них держатся
   * `htmlFor`/`aria-*` и селекторы визуальных тестов.
   */
  idPrefix?: string;
  stats: DnDStats;
  setStats: (next: DnDStats) => void;
  flushStats: () => void;
  statNotes?: DnDStatNotes;
  setStatNotes: (next: DnDStatNotes) => void;
  otherProficienciesAndLanguages: string[];
  setOtherProficienciesAndLanguages: (next: string[]) => void;
  flushOtherProf: () => void;
  newProfItem: string;
  setNewProfItem: React.Dispatch<React.SetStateAction<string>>;
  isCompactView: boolean;
  /** Телефонная подача: только она прячет соседние секции (компакт — нет). */
  isPhoneView: boolean;
  activeCompactSection: string;
  proficiencyBonus: number;
  passivePerception: number;
}

export function DndStatsSection({
  stats,
  setStats,
  flushStats,
  statNotes,
  setStatNotes,
  otherProficienciesAndLanguages,
  setOtherProficienciesAndLanguages,
  flushOtherProf,
  newProfItem,
  setNewProfItem,
  isCompactView,
  isPhoneView,
  activeCompactSection,
  proficiencyBonus,
  passivePerception,
  idPrefix,
}: StatsSectionProps) {
  const idp = idPrefix ? `${idPrefix}-` : '';
  const { editMode, setEditMode, readOnly, hideNotes } = useCharacterContext();
  const { t } = useTranslation();

  const wisdomMod = abilityModifier(stats.wisdom);

  const handleStatNoteChange = (key: keyof DnDStatNotes, value: string) => {
    if (readOnly) return;
    const next = { ...(statNotes || {}), [key]: value };
    setStatNotes(next);
    // В просмотре заметка из поповера сохраняется сразу, в правке — в черновик.
    if (!editMode) flushStats();
  };

  const handleOtherProfAdd = () => {
    if (readOnly) return;
    if (editMode) {
      const value = newProfItem.trim();
      if (!value) return;
      setOtherProficienciesAndLanguages([
        ...otherProficienciesAndLanguages,
        value,
      ]);
      setNewProfItem('');
      return;
    }
    // Просмотр: Add включает правку и добавляет пустую строку в черновик;
    // пустой Add сразу досылается, чтобы save его отфильтровал.
    setEditMode(true);
    setOtherProficienciesAndLanguages([...otherProficienciesAndLanguages, '']);
    flushOtherProf();
  };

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
            <MicroTitle>{t('common.characteristics')}</MicroTitle>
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
                label={abilityNameLabel(t, key)}
                value={stats[key as keyof DnDStats]}
                editing={editMode}
                onChange={(e) =>
                  setStats({
                    ...stats,
                    [key]: clampInt(e.target.value, 1, 30, 1),
                  })
                }
                isCompactView={isCompactView}
                notes={statNotes?.[key as keyof DnDStatNotes]}
                onNoteChange={(v) =>
                  handleStatNoteChange(key as keyof DnDStatNotes, v)
                }
                hideNotes={hideNotes}
                readOnly={readOnly}
              />
            ))}

            <div className="mt-3 border-t pt-3">
              <div className="border-primary/20 bg-primary/5 flex items-center justify-between rounded-lg border p-3">
                <div className="flex flex-col">
                  <MicroTitle className="tracking-normal">
                    {t('dnd.passivePerception')}
                  </MicroTitle>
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
            <MicroTitle>{t('dnd.otherProficienciesAndLanguages')}</MicroTitle>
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
                      setOtherProficienciesAndLanguages(n);
                    }}
                    className="text-10px mr-2 h-6 flex-1 max-md:h-10"
                  />
                ) : (
                  <span className="font-medium break-words">&bull; {it}</span>
                )}
                {editMode && !readOnly && (
                  <MicroButton
                    variant="ghost"
                    className="text-destructive-soft-foreground"
                    aria-label={`${t('common.delete')}: ${it}`}
                    onClick={() =>
                      setOtherProficienciesAndLanguages(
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
                  onClick={handleOtherProfAdd}
                >
                  <Plus className="h-4 w-4" />
                </AddButton>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
