'use client';

import * as React from 'react';

import { Edit, Info, Minus, Plus, Save, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useCharacterContext, useTranslation } from '@/games/plugin-host';
import { cn } from '@/lib/utils';

import { spellAttackBonus, spellSaveDc } from '../derive';
import { SectionHeader } from '../kit';
import type { DnDAbility, Spell, SpellcastingEntry } from '../types';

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

const DEFAULT_SLOTS = {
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

interface SpellsSectionProps {
  /**
   * Префикс для `id`: нужен, когда секция рендерится ещё и в листе
   * компаньона — иначе на странице появляются дубли `id`, а на них
   * держатся `htmlFor`, `aria-*`, якоря и селекторы `#...` в тестах.
   */
  idPrefix?: string;
  characterId: string;
  initialSpells: Spell[];
  initialSpellSlots?: Record<number, { max: number; current: number }>;
  isCompactView: boolean;
  /** Телефонная подача: только она прячет соседние секции (компакт — нет). */
  isPhoneView: boolean;
  activeCompactSection: string;
  initialSpellcastingEntries?: SpellcastingEntry[];
  stats?: Record<string, number>;
  proficiencyBonus?: number;
}

export const DndSpellsSection = React.forwardRef<
  { saveAll: () => void },
  SpellsSectionProps
>(function DndSpellsSection(
  {
    characterId,
    initialSpells,
    initialSpellSlots,
    isCompactView,
    isPhoneView,
    activeCompactSection,
    initialSpellcastingEntries,
    stats,
    proficiencyBonus,
    idPrefix,
  },
  ref,
) {
  const idp = idPrefix ? `${idPrefix}-` : '';
  const { updateCharacter, showEditButtons, hideNotes } = useCharacterContext();
  const { t } = useTranslation();
  const [isSpellsOpen, setIsSpellsOpen] = React.useState(true);
  const [spells, setSpells] = React.useState<Spell[]>(initialSpells);
  const [spellSlots, setSpellSlots] = React.useState<
    Record<number, { max: number; current: number }>
  >(initialSpellSlots || DEFAULT_SLOTS);
  const [editingLevel, setEditingLevel] = React.useState<number | null>(null);
  const [newSpellName, setNewSpellName] = React.useState('');

  const [spellcastingEntries, setSpellcastingEntries] = React.useState<
    SpellcastingEntry[]
  >(initialSpellcastingEntries || []);
  const [isSpellcastingEditing, setIsSpellcastingEditing] =
    React.useState(false);

  // Синхронизация с сервером только вне редактирования. Пропсы приходят
  // новыми массивами после любого сохранения, а кнопки ячеек и автосохранение
  // заклинательских записей пишут в контекст прямо из этого режима — эффект
  // без проверки возвращал введённое имя/флаг «подготовлено» к сохранённому.
  const isAnySpellEditing = editingLevel !== null || isSpellcastingEditing;

  React.useEffect(() => {
    if (isAnySpellEditing) return;
    setSpells(initialSpells);
    setSpellSlots(initialSpellSlots || DEFAULT_SLOTS);
    setSpellcastingEntries(initialSpellcastingEntries || []);
  }, [
    characterId,
    initialSpells,
    initialSpellSlots,
    initialSpellcastingEntries,
    isAnySpellEditing,
  ]);

  // Формулы атаки и DC — из `derive`: у листа, секции и сервера один источник.
  const abilityScores = stats ?? {};
  const calculateSpellAttack = (ability: DnDAbility | 'none') =>
    spellAttackBonus(ability, abilityScores, proficiencyBonus || 0);

  const calculateSpellSaveDC = (ability: DnDAbility | 'none') =>
    spellSaveDc(ability, abilityScores, proficiencyBonus || 0);

  const handleSpellcastingFieldChange = (
    id: string,
    field: keyof SpellcastingEntry,
    value: string | number,
  ) => {
    setSpellcastingEntries((prev) => {
      const updated = prev.map((entry) => {
        if (entry.id !== id) return entry;
        const newEntry = { ...entry, [field]: value };
        if (field === 'ability' && typeof value === 'string') {
          const ability = value as DnDAbility | 'none';
          newEntry.attackBonus = calculateSpellAttack(ability);
          newEntry.saveDC = calculateSpellSaveDC(ability);
        }
        return newEntry;
      });
      updateCharacter(characterId, { spellcastingEntries: updated });
      return updated;
    });
  };

  const addSpellcastingEntry = () => {
    const newEntry: SpellcastingEntry = {
      id: `spellcast-${Date.now()}`,
      ability: 'none',
      attackBonus: '+0',
      saveDC: 10,
    };
    const updated = [...spellcastingEntries, newEntry];
    setSpellcastingEntries(updated);
    updateCharacter(characterId, { spellcastingEntries: updated });
  };

  const removeSpellcastingEntry = (id: string) => {
    const updated = spellcastingEntries.filter((e) => e.id !== id);
    setSpellcastingEntries(updated);
    updateCharacter(characterId, { spellcastingEntries: updated });
  };

  const handleSaveSpellcasting = React.useCallback(() => {
    setIsSpellcastingEditing(false);
  }, []);

  // Хостовый «сохранить всё» (уход со страницы, история, гостевая ссылка)
  // обязан забрать и открытый редактор заклинаний: без этого введённые имена,
  // флаги и ячейки терялись при навигации.
  React.useImperativeHandle(
    ref,
    () => ({
      saveAll: () => {
        if (editingLevel === null) return;
        updateCharacter(characterId, { spells, spellSlots });
        setEditingLevel(null);
      },
    }),
    [characterId, editingLevel, spells, spellSlots, updateCharacter],
  );

  const renderSpellBox = (level: number, title: string) => {
    const levelSpells = spells.filter((s) => s.level === level);
    const slots = spellSlots[level] || { max: 0, current: 0 };
    const isEditing = editingLevel === level;
    return (
      <Card
        key={level}
        className="flex h-full flex-col overflow-hidden border-2"
      >
        <CardHeader className="bg-muted/10 flex flex-col border-b px-4 pt-2 pb-2">
          <div className="mb-1 flex w-full flex-row items-center justify-between">
            <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
              {title}
            </CardTitle>
            {level > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground text-10px font-bold uppercase">
                  {t('dnd.slots')}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    size="icon"
                    variant="outline"
                    className="h-5 w-5"
                    aria-label={`${title}: ${t('dnd.slots')} ${t('common.decrease')}`}
                    onClick={() => {
                      const newMax = Math.max(0, slots.max - 1);
                      const n = {
                        ...spellSlots,
                        [level]: {
                          ...slots,
                          max: newMax,
                          current: Math.min(slots.current, newMax),
                        },
                      };
                      setSpellSlots(n);
                      updateCharacter(characterId, { spellSlots: n });
                    }}
                  >
                    <Minus className="h-2 w-2" />
                  </Button>
                  <span className="w-4 text-center text-xs font-black">
                    {slots.max}
                  </span>
                  <Button
                    size="icon"
                    variant="outline"
                    className="h-5 w-5"
                    aria-label={`${title}: ${t('dnd.slots')} ${t('common.increase')}`}
                    onClick={() => {
                      const n = {
                        ...spellSlots,
                        [level]: {
                          ...slots,
                          max: slots.max + 1,
                          current: slots.current + 1,
                        },
                      };
                      setSpellSlots(n);
                      updateCharacter(characterId, { spellSlots: n });
                    }}
                  >
                    <Plus className="h-2 w-2" />
                  </Button>
                </div>
              </div>
            )}
            {(showEditButtons || isEditing) && (
              <EditSaveButton
                editing={isEditing}
                onEdit={() => setEditingLevel(level)}
                onSave={() => {
                  updateCharacter(characterId, { spells, spellSlots });
                  setEditingLevel(null);
                }}
              />
            )}
          </div>
          {level > 0 && slots.max > 0 && (
            <div className="mt-1 flex items-center justify-center gap-2">
              <Button
                size="icon-xs"
                variant="outline"
                onClick={() => {
                  const n = {
                    ...spellSlots,
                    [level]: {
                      ...slots,
                      current: Math.max(0, slots.current - 1),
                    },
                  };
                  setSpellSlots(n);
                  updateCharacter(characterId, { spellSlots: n });
                }}
                disabled={slots.current <= 0}
                title={t('common.damage')}
              >
                <Minus className="h-3 w-3" />
              </Button>
              <div className="flex flex-wrap gap-1">
                {Array.from({ length: slots.max }).map((_, i) => (
                  <Checkbox
                    key={i}
                    checked={i < slots.current}
                    disabled
                    className="h-3 w-3 disabled:opacity-100"
                  />
                ))}
              </div>
              <Button
                size="icon-xs"
                variant="outline"
                onClick={() => {
                  const n = {
                    ...spellSlots,
                    [level]: {
                      ...slots,
                      current: Math.min(slots.max, slots.current + 1),
                    },
                  };
                  setSpellSlots(n);
                  updateCharacter(characterId, { spellSlots: n });
                }}
                disabled={slots.current >= slots.max}
                title={t('dnd.heal')}
              >
                <Plus className="h-3 w-3" />
              </Button>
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
                      <Button
                        variant={spell.notes ? 'secondary' : 'ghost'}
                        size="icon"
                        className="h-5 w-5 shrink-0"
                      >
                        <Info className="h-3 w-3" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-64">
                      <Label className="mb-2 block text-xs">
                        {t('common.notesFor')} {spell.name}
                      </Label>
                      <Textarea
                        defaultValue={spell.notes || ''}
                        onBlur={(e) => {
                          const updated = spells.map((s) =>
                            s.id === spell.id
                              ? { ...s, notes: e.target.value }
                              : s,
                          );
                          setSpells(updated);
                          // Остальные заметки листа (предметы, настройка,
                          // записи заклинателя) пишутся на blur сразу; без
                          // этого текст жил до перезагрузки и пропадал.
                          updateCharacter(characterId, { spells: updated });
                        }}
                        placeholder={t('common.addNotes')}
                        className="mt-2 min-h-[100px] text-sm"
                      />
                    </PopoverContent>
                  </Popover>
                )}
                {isEditing ? (
                  <div className="bg-muted/30 flex flex-1 items-start gap-1 rounded p-1">
                    {level > 0 && (
                      <Checkbox
                        checked={spell.prepared ?? false}
                        aria-label={t('dnd.prepared')}
                        onCheckedChange={(v) =>
                          setSpells(
                            spells.map((s) =>
                              s.id === spell.id ? { ...s, prepared: !!v } : s,
                            ),
                          )
                        }
                        className="mt-1 h-4 w-4 shrink-0"
                      />
                    )}
                    <Input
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
                      className="h-7 flex-1 text-xs"
                    />
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-destructive-soft-foreground"
                      onClick={() =>
                        setSpells(spells.filter((s) => s.id !== spell.id))
                      }
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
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
          {isEditing && (
            <div className="space-y-2 border-t pt-2">
              <Input
                placeholder={t('dnd.spellNamePlaceholder')}
                value={newSpellName}
                onChange={(e) => setNewSpellName(e.target.value)}
                className="h-7 text-xs"
              />
              <Button
                size="sm"
                className="text-10px h-7 w-full"
                onClick={() => {
                  if (newSpellName.trim()) {
                    setSpells([
                      ...spells,
                      {
                        id: `spell-${Date.now()}`,
                        name: newSpellName,
                        level,
                        notes: '',
                      },
                    ]);
                    setNewSpellName('');
                  }
                }}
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
        {isPhoneView && (
          <Card className="mb-6">
            <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
              <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
                {t('dnd.spellcastingStats')}
              </CardTitle>
              {(showEditButtons || isSpellcastingEditing) && (
                <EditSaveButton
                  editing={isSpellcastingEditing}
                  onEdit={() => setIsSpellcastingEditing(true)}
                  onSave={handleSaveSpellcasting}
                />
              )}
            </CardHeader>
            <CardContent className="space-y-2 p-4 pt-0">
              {spellcastingEntries.map((entry) => (
                <div
                  key={entry.id}
                  className="border-muted/20 bg-muted/10 grid grid-cols-12 items-center gap-2 rounded border p-2"
                >
                  <div className="col-span-6 w-full">
                    <div className="mb-1 flex items-center gap-1">
                      {!hideNotes && (
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              variant={entry.notes ? 'secondary' : 'ghost'}
                              size="icon"
                              className="h-5 w-5 shrink-0"
                              title={t('common.notes')}
                            >
                              <Info className="h-3 w-3" />
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-64">
                            <Label className="mb-2 block text-xs">
                              {t('common.notes')}:{' '}
                              {entry.ability === 'none'
                                ? t('dnd.spellcasting')
                                : t(`common.${entry.ability}`)}
                            </Label>
                            <Textarea
                              defaultValue={entry.notes || ''}
                              onBlur={(e) => {
                                const updated = spellcastingEntries.map((en) =>
                                  en.id === entry.id
                                    ? { ...en, notes: e.target.value }
                                    : en,
                                );
                                setSpellcastingEntries(updated);
                                updateCharacter(characterId, {
                                  spellcastingEntries: updated,
                                });
                              }}
                              placeholder={t('common.addNotes')}
                              className="mt-2 min-h-[100px] text-sm"
                            />
                          </PopoverContent>
                        </Popover>
                      )}
                      <Label className="text-muted-foreground text-9px uppercase">
                        {t('dnd.ability')}
                      </Label>
                    </div>
                    {isSpellcastingEditing ? (
                      <Select
                        value={entry.ability}
                        onValueChange={(v) =>
                          handleSpellcastingFieldChange(entry.id, 'ability', v)
                        }
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">
                            {t('common.none')}
                          </SelectItem>
                          <SelectItem value="strength">
                            {t('common.strength')}
                          </SelectItem>
                          <SelectItem value="dexterity">
                            {t('common.dexterity')}
                          </SelectItem>
                          <SelectItem value="constitution">
                            {t('common.constitution')}
                          </SelectItem>
                          <SelectItem value="intelligence">
                            {t('common.intelligence')}
                          </SelectItem>
                          <SelectItem value="wisdom">
                            {t('common.wisdom')}
                          </SelectItem>
                          <SelectItem value="charisma">
                            {t('common.charisma')}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    ) : (
                      <span className="text-xs font-bold">
                        {entry.ability === 'none'
                          ? t('common.none')
                          : t(`common.${entry.ability}`)}
                      </span>
                    )}
                  </div>
                  <div className="col-span-3 w-full">
                    <Label className="text-muted-foreground text-9px mb-1 block uppercase">
                      {t('dnd.atkBonus')}
                    </Label>
                    {isSpellcastingEditing ? (
                      <Input
                        value={entry.attackBonus}
                        onChange={(e) =>
                          handleSpellcastingFieldChange(
                            entry.id,
                            'attackBonus',
                            e.target.value,
                          )
                        }
                        className="h-8 text-center text-xs"
                      />
                    ) : (
                      <span className="text-xs font-bold">
                        {entry.attackBonus || '-'}
                      </span>
                    )}
                  </div>
                  <div className="col-span-2 w-full">
                    <Label className="text-muted-foreground text-9px mb-1 block uppercase">
                      {t('dnd.spellSaveDC')}
                    </Label>
                    {isSpellcastingEditing ? (
                      <Input
                        type="number"
                        aria-label={t('dnd.spellSaveDC')}
                        value={entry.saveDC}
                        onChange={(e) =>
                          handleSpellcastingFieldChange(
                            entry.id,
                            'saveDC',
                            parseInt(e.target.value) || 0,
                          )
                        }
                        className="h-8 text-center text-xs"
                      />
                    ) : (
                      <span className="text-xs font-bold">
                        {entry.saveDC || '-'}
                      </span>
                    )}
                  </div>
                  <div className="col-span-1 flex justify-end">
                    {isSpellcastingEditing && (
                      <Button
                        variant="ghost"
                        size="icon-md"
                        className="text-destructive-soft-foreground shrink-0"
                        onClick={() => removeSpellcastingEntry(entry.id)}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
              {isSpellcastingEditing && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-10px mt-2 h-8 w-full"
                  onClick={addSpellcastingEntry}
                >
                  <Plus className="mr-1 h-3 w-3" />{' '}
                  {t('dnd.addSpellcastingEntry')}
                </Button>
              )}
            </CardContent>
          </Card>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
          {renderSpellBox(0, t('dnd.cantrips'))}
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((lvl) =>
            renderSpellBox(lvl, `${t('dnd.level')} ${lvl}`),
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
});
