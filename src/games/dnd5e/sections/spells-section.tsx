'use client';

import * as React from 'react';

import { Info, Minus, Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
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

import { MicroButton, MicroTitle, SectionHeader, SheetCheckbox } from '../kit';
import type { Spell } from '../types';

const DEFAULT_SLOTS: Record<number, { max: number; current: number }> = {
  1: { max: 0, current: 0 },
  2: { max: 0, current: 0 },
  3: { max: 0, current: 0 },
  4: { max: 0, current: 0 },
  5: { max: 0, current: 0 },
  6: { max: 0, current: 0 },
  7: { max: 0, current: 0 },
  8: { max: 0, current: 0 },
  9: { max: 0, current: 0 },
};

const EMPTY_SPELLS: Spell[] = [];

type SpellSlots = Record<number, { max: number; current: number }>;

interface SpellsSectionProps {
  /**
   * Префикс для `id`: нужен, когда секция рендерится ещё и в листе
   * компаньона — иначе на странице появляются дубли `id`, а на них
   * держатся `htmlFor`, `aria-*`, якоря и селекторы `#...` в тестах.
   */
  idPrefix?: string;
  characterId: string;
  initialSpells?: Spell[];
  initialSpellSlots?: SpellSlots;
  isCompactView: boolean;
  /** Телефонная подача: только она прячет соседние секции (компакт — нет). */
  isPhoneView: boolean;
  activeCompactSection: string;
  /**
   * Маршрут патча для листа компаньона: массив `companions` пишет общий
   * черновик списка, а вложенная секция отдаёт ему свои поля.
   */
  onPersist?: (patch: { spells?: Spell[]; spellSlots?: SpellSlots }) => void;
  /**
   * Регистрация досрочного сброса ячеек (долгий отдых в правке): сброс идёт
   * в этот же черновик, чтобы «Не сохранять» отменил и его.
   */
  registerSpellSlotsReset?: (reset: (() => void) | null) => void;
}

function sameSpells(
  next: readonly Spell[],
  current: readonly Spell[],
): boolean {
  if (next.length !== current.length) return false;
  return next.every((spell, index) => {
    const other = current[index];
    return (
      other !== undefined &&
      spell.id === other.id &&
      spell.name === other.name &&
      spell.level === other.level &&
      (spell.prepared ?? false) === (other.prepared ?? false) &&
      (spell.notes ?? '') === (other.notes ?? '')
    );
  });
}

function sameSpellSlots(next: SpellSlots, current: SpellSlots): boolean {
  const keys = new Set([...Object.keys(next), ...Object.keys(current)]);
  for (const key of keys) {
    const left = next[Number(key)];
    const right = current[Number(key)];
    if (!left || !right) {
      if (left !== right) return false;
      continue;
    }
    if (left.max !== right.max || left.current !== right.current) return false;
  }
  return true;
}

function resetSpellSlots(slots: SpellSlots): SpellSlots {
  return Object.fromEntries(
    Object.entries(slots).map(([level, slot]) => [
      Number(level),
      { max: slot.max, current: slot.max },
    ]),
  );
}

export function DndSpellsSection({
  characterId,
  initialSpells,
  initialSpellSlots,
  isCompactView,
  isPhoneView,
  activeCompactSection,
  onPersist,
  registerSpellSlotsReset,
  idPrefix,
}: SpellsSectionProps) {
  const idp = idPrefix ? `${idPrefix}-` : '';
  const { updateCharacter, editMode, setEditMode, readOnly, hideNotes } =
    useCharacterContext();
  const { t } = useTranslation();
  const [isSpellsOpen, setIsSpellsOpen] = React.useState(true);
  const [newSpellName, setNewSpellName] = React.useState('');
  const spellsSource = initialSpells ?? EMPTY_SPELLS;
  const spellSlotsSource = initialSpellSlots ?? DEFAULT_SLOTS;
  const source = React.useMemo(
    () => ({ spells: spellsSource, spellSlots: spellSlotsSource }),
    [spellsSource, spellSlotsSource],
  );
  const { draft, setDraft, setPatch, flush } = useSectionDraft<{
    spells: Spell[];
    spellSlots: SpellSlots;
  }>({
    source,
    syncKey: characterId,
    save: (value) => {
      const meaningful = value.spells.filter(
        (spell) => spell.name.trim() !== '',
      );
      if (
        sameSpells(meaningful, source.spells) &&
        sameSpellSlots(value.spellSlots, source.spellSlots)
      ) {
        return;
      }
      if (onPersist) {
        onPersist({
          spells: meaningful,
          spellSlots: value.spellSlots,
        });
        return;
      }
      updateCharacter(characterId, {
        spells: meaningful,
        spellSlots: value.spellSlots,
      });
    },
  });
  const spells = draft.spells;
  const spellSlots = draft.spellSlots;
  const setSpells = (
    next: Spell[] | ((previous: Spell[]) => Spell[]),
  ): void => {
    setDraft((previous) => ({
      ...previous,
      spells: typeof next === 'function' ? next(previous.spells) : next,
    }));
  };
  const setSpellSlots = (next: SpellSlots): void => {
    setPatch({ spellSlots: next });
  };

  const resetSlotsInDraft = React.useCallback(() => {
    setDraft((previous) => ({
      ...previous,
      spellSlots: resetSpellSlots(previous.spellSlots),
    }));
  }, [setDraft]);

  React.useEffect(() => {
    if (!registerSpellSlotsReset) return;
    registerSpellSlotsReset(resetSlotsInDraft);
    return () => registerSpellSlotsReset(null);
  }, [registerSpellSlotsReset, resetSlotsInDraft]);

  const updateSlot = (level: number, next: SpellSlots) => {
    if (readOnly) return;
    if (editMode) {
      setSpellSlots(next);
      return;
    }
    // Просмотр: ячейки — быстрое действие, запись уходит сразу.
    updateCharacter(characterId, { spellSlots: next });
  };

  const handleAddSpell = (level: number) => {
    if (readOnly) return;
    if (editMode) {
      const name = newSpellName.trim();
      if (!name) return;
      setSpells([
        ...spells,
        {
          id: `spell-${Date.now()}`,
          name,
          level,
          notes: '',
        },
      ]);
      setNewSpellName('');
      return;
    }
    // Просмотр: Add включает правку и добавляет пустую строку в черновик.
    setEditMode(true);
    setSpells([
      ...spells,
      {
        id: `spell-${Date.now()}`,
        name: '',
        level,
        notes: '',
      },
    ]);
    // Пустой Add не ждёт паузы: save отфильтрует его и сразу очистит dirty.
    flush();
  };

  const handleSpellNotes = (id: string, notes: string) => {
    if (readOnly) return;
    const updated = spells.map((spell) =>
      spell.id === id ? { ...spell, notes } : spell,
    );
    if (editMode) {
      setSpells(updated);
      return;
    }
    // В просмотре заметка из поповера сохраняется сразу.
    updateCharacter(characterId, { spells: updated });
  };

  const renderSpellBox = (level: number, title: string) => {
    const levelSpells = spells.filter((s) => s.level === level);
    const slots = spellSlots[level] || { max: 0, current: 0 };
    return (
      <Card
        key={level}
        className="flex h-full flex-col overflow-hidden border-2"
      >
        <CardHeader className="bg-muted/10 flex flex-col border-b px-4 pt-2 pb-2">
          <div className="mb-1 flex w-full flex-row items-center justify-between">
            <MicroTitle>{title}</MicroTitle>
            {level > 0 && (
              <div className="flex items-center gap-2">
                <MicroTitle className="tracking-normal">
                  {t('dnd.slots')}
                </MicroTitle>
                <div className="flex items-center gap-1">
                  {!readOnly && (
                    <MicroButton
                      variant="outline"
                      aria-label={`${title}: ${t('dnd.slots')} ${t('common.decrease')}`}
                      onClick={() => {
                        const newMax = Math.max(0, slots.max - 1);
                        updateSlot(level, {
                          ...spellSlots,
                          [level]: {
                            ...slots,
                            max: newMax,
                            current: Math.min(slots.current, newMax),
                          },
                        });
                      }}
                    >
                      <Minus className="h-2 w-2" />
                    </MicroButton>
                  )}
                  <span className="w-4 text-center text-xs font-black">
                    {slots.max}
                  </span>
                  {!readOnly && (
                    <MicroButton
                      variant="outline"
                      aria-label={`${title}: ${t('dnd.slots')} ${t('common.increase')}`}
                      onClick={() => {
                        updateSlot(level, {
                          ...spellSlots,
                          [level]: {
                            ...slots,
                            max: slots.max + 1,
                            current: slots.current + 1,
                          },
                        });
                      }}
                    >
                      <Plus className="h-2 w-2" />
                    </MicroButton>
                  )}
                </div>
              </div>
            )}
          </div>
          {level > 0 && slots.max > 0 && (
            <div className="mt-1 flex items-center justify-center gap-2">
              {!readOnly && (
                <Button
                  size="icon-xs-touch"
                  variant="outline"
                  aria-label={`${title}: ${t('dnd.slots')} ${t('common.decrease')}`}
                  onClick={() => {
                    updateSlot(level, {
                      ...spellSlots,
                      [level]: {
                        ...slots,
                        current: Math.max(0, slots.current - 1),
                      },
                    });
                  }}
                  disabled={slots.current <= 0}
                >
                  <Minus className="h-3 w-3" />
                </Button>
              )}
              {/* Пипсы — только визуальная шкала: текущее значение дублирует
                  скрытая подпись, а сами точки не должны читаться как 11
                  безымянных чекбоксов. */}
              <div className="flex flex-wrap gap-1" aria-hidden="true">
                {Array.from({ length: slots.max }).map((_, i) => (
                  <Checkbox
                    key={i}
                    checked={i < slots.current}
                    disabled
                    className="h-3 w-3 disabled:opacity-100"
                  />
                ))}
              </div>
              <span className="sr-only">
                {`${title}: ${t('dnd.slots')} ${slots.current} / ${slots.max}`}
              </span>
              {!readOnly && (
                <Button
                  size="icon-xs-touch"
                  variant="outline"
                  aria-label={`${title}: ${t('dnd.slots')} ${t('common.increase')}`}
                  onClick={() => {
                    updateSlot(level, {
                      ...spellSlots,
                      [level]: {
                        ...slots,
                        current: Math.min(slots.max, slots.current + 1),
                      },
                    });
                  }}
                  disabled={slots.current >= slots.max}
                >
                  <Plus className="h-3 w-3" />
                </Button>
              )}
            </div>
          )}
        </CardHeader>
        <CardContent className="flex-1 space-y-4 p-3">
          <ul className="space-y-1">
            {levelSpells.map((spell) => (
              <li
                key={spell.id}
                className="group relative flex items-center gap-1"
              >
                {!hideNotes && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <MicroButton
                        variant={spell.notes ? 'secondary' : 'ghost'}
                        className="shrink-0"
                        aria-label={`${t('common.notesFor')} ${spell.name || t('common.notes')}`}
                      >
                        <Info className="h-3 w-3" />
                      </MicroButton>
                    </PopoverTrigger>
                    <PopoverContent className="w-64">
                      <Label className="mb-2 block text-xs">
                        {t('common.notesFor')} {spell.name}
                      </Label>
                      <Textarea
                        defaultValue={spell.notes || ''}
                        readOnly={readOnly}
                        onBlur={(e) =>
                          handleSpellNotes(spell.id, e.target.value)
                        }
                        placeholder={t('common.addNotes')}
                        className="mt-2 min-h-[100px] text-sm"
                      />
                    </PopoverContent>
                  </Popover>
                )}
                {editMode ? (
                  <div className="bg-muted/30 flex flex-1 items-start gap-1 rounded p-1">
                    {level > 0 && (
                      <SheetCheckbox
                        checked={spell.prepared ?? false}
                        aria-label={t('dnd.prepared')}
                        onCheckedChange={(v) =>
                          setSpells(
                            spells.map((s) =>
                              s.id === spell.id ? { ...s, prepared: !!v } : s,
                            ),
                          )
                        }
                        className="mt-1 h-4 w-4 shrink-0 max-md:mt-0"
                      />
                    )}
                    <Input
                      aria-label={t('dnd.spellNamePlaceholder')}
                      value={spell.name}
                      onChange={(e) =>
                        setSpells(
                          spells.map((s) =>
                            s.id === spell.id
                              ? { ...s, name: e.target.value }
                              : s,
                          ),
                        )
                      }
                      className="h-7 flex-1 text-xs max-md:h-10"
                    />
                    {!readOnly && (
                      <Button
                        variant="ghost"
                        size="icon-sm-touch"
                        className="text-destructive-soft-foreground"
                        aria-label={
                          spell.name
                            ? `${t('common.delete')}: ${spell.name}`
                            : t('common.delete')
                        }
                        onClick={() =>
                          setSpells(spells.filter((s) => s.id !== spell.id))
                        }
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="border-muted/50 hover:bg-muted/20 flex flex-1 cursor-default items-center gap-1 border-b py-1 text-xs font-medium transition-colors last:border-0">
                    <span>&bull; {spell.name}</span>
                    {spell.prepared && level > 0 && (
                      <span
                        title={t('dnd.prepared')}
                        className="text-muted-foreground text-9px font-bold uppercase"
                      >
                        {t('dnd.preparedShort')}
                      </span>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {!readOnly && (
            <div className="space-y-2 border-t pt-2">
              {editMode && (
                <Input
                  placeholder={t('dnd.spellNamePlaceholder')}
                  value={newSpellName}
                  onChange={(e) => setNewSpellName(e.target.value)}
                  className="h-7 text-xs max-md:h-10"
                />
              )}
              <Button
                size="dense"
                className="text-10px w-full"
                onClick={() => handleAddSpell(level)}
              >
                <Plus className="mr-1 h-3 w-3" /> {t('common.add')}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    );
  };

  return (
    <Collapsible
      id={`${idp}spells-section`}
      open={isSpellsOpen}
      onOpenChange={setIsSpellsOpen}
      className={cn(
        'space-y-6',
        isPhoneView && activeCompactSection !== 'spells-section' && 'hidden',
      )}
    >
      <div className="mb-4 flex items-center justify-center">
        <SectionHeader open={isSpellsOpen} title={t('dnd.spellList')} />
      </div>

      <CollapsibleContent className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
          {renderSpellBox(0, t('dnd.cantrips'))}
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((lvl) =>
            renderSpellBox(lvl, `${t('dnd.level')} ${lvl}`),
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
