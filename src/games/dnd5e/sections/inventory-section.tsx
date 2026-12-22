'use client';

import * as React from 'react';

import { Info, Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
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
import { FIELD_LIMITS } from '@/games/shared/limits';
import { cn } from '@/lib/utils';

import { clampInt } from '../form-values';
import { MicroButton, MicroTitle, SheetCheckbox } from '../kit';
import type { InventoryItem } from '../types';

type Currency = {
  cp: number;
  sp: number;
  gp: number;
  pp: number;
  ep: number;
};

interface InventorySectionProps {
  /**
   * Префикс для `id`: нужен, когда секция рендерится ещё и в листе
   * компаньона — иначе на странице появляются дубли `id`, а на них
   * держатся `htmlFor`, `aria-*`, якоря и селекторы `#...` в тестах.
   */
  idPrefix?: string;
  characterId: string;
  initialCurrency: Currency;
  initialEquipment?: InventoryItem[];
  /**
   * Маршрут патча для листа компаньона: там массив `companions` пишет один
   * черновик списка, а вложенные секции отдают ему только свои поля.
   */
  onPersist?: (patch: {
    currency?: Currency;
    equipment?: InventoryItem[];
  }) => void;
}

const EMPTY_EQUIPMENT: InventoryItem[] = [];

function sameCurrency(next: Currency, current: Currency): boolean {
  return (
    next.cp === current.cp &&
    next.sp === current.sp &&
    next.gp === current.gp &&
    next.pp === current.pp &&
    next.ep === current.ep
  );
}

function sameInventory(
  next: readonly InventoryItem[],
  current: readonly InventoryItem[],
): boolean {
  if (next.length !== current.length) return false;
  return next.every((item, index) => {
    const other = current[index];
    return (
      other !== undefined &&
      item.id === other.id &&
      item.name === other.name &&
      item.status === other.status &&
      (item.notes ?? '') === (other.notes ?? '')
    );
  });
}

export function DndInventorySection({
  characterId,
  initialCurrency,
  initialEquipment,
  onPersist,
  idPrefix,
}: InventorySectionProps) {
  const idp = idPrefix ? `${idPrefix}-` : '';
  const { updateCharacter, editMode, setEditMode, readOnly, hideNotes } =
    useCharacterContext();
  const { t } = useTranslation();

  const [newEquipmentItem, setNewEquipmentItem] = React.useState('');
  const { draft: currency, setDraft: setCurrency } = useSectionDraft<Currency>({
    source: initialCurrency,
    syncKey: characterId,
    save: (value) => {
      if (sameCurrency(value, initialCurrency)) return;
      if (onPersist) {
        onPersist({ currency: value });
        return;
      }
      updateCharacter(characterId, { currency: value });
    },
  });
  const equipmentSource = initialEquipment ?? EMPTY_EQUIPMENT;
  const {
    draft: equipment,
    setDraft: setEquipment,
    flush: flushEquipment,
  } = useSectionDraft<InventoryItem[]>({
    source: equipmentSource,
    syncKey: characterId,
    save: (value) => {
      const meaningful = value.filter((item) => item.name.trim() !== '');
      if (sameInventory(meaningful, equipmentSource)) return;
      if (onPersist) {
        onPersist({ equipment: meaningful });
        return;
      }
      updateCharacter(characterId, { equipment: meaningful });
    },
  });

  const updateNotes = (id: string, notes: string) => {
    if (readOnly) return;
    const next = equipment.map((item) =>
      item.id === id ? { ...item, notes } : item,
    );
    if (editMode) {
      setEquipment(next);
      return;
    }
    // В просмотре заметка из поповера сохраняется сразу.
    updateCharacter(characterId, { equipment: next });
  };

  const handleAddItem = () => {
    if (readOnly) return;
    if (editMode) {
      const name = newEquipmentItem.trim();
      if (!name) return;
      setEquipment((prev) => [
        ...prev,
        { id: `eq-${Date.now()}`, name, status: 'default' },
      ]);
      setNewEquipmentItem('');
      return;
    }
    setEditMode(true);
    setEquipment((prev) => [
      ...prev,
      { id: `eq-${Date.now()}`, name: '', status: 'default' },
    ]);
    // Пустой Add не ждёт паузы: save отфильтрует его и сразу очистит dirty.
    flushEquipment();
  };

  const renderNotesPopover = (it: InventoryItem, compact: boolean) => (
    <Popover>
      <PopoverTrigger asChild>
        {compact ? (
          <Button
            variant={it.notes ? 'secondary' : 'ghost'}
            size="icon-xs-touch"
            className="shrink-0"
            title={t('common.notes')}
          >
            <Info className="h-3 w-3" />
          </Button>
        ) : (
          <MicroButton
            variant={it.notes ? 'secondary' : 'ghost'}
            title={t('common.notes')}
          >
            <Info className="h-3 w-3" />
          </MicroButton>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-64">
        <Label className="mb-2 block text-xs">
          {t('common.notesFor')} {it.name || t('dnd.item')}
        </Label>
        <Textarea
          defaultValue={it.notes || ''}
          readOnly={readOnly}
          onBlur={(e) => updateNotes(it.id, e.target.value)}
          placeholder={`${t('common.addNotes')}...`}
          className="mt-2 min-h-[100px] text-sm"
        />
      </PopoverContent>
    </Popover>
  );

  return (
    <Card id={`${idp}inventory-box`}>
      <CardHeader className="px-4 pt-2 pb-2">
        <MicroTitle>{t('common.inventory')}</MicroTitle>
      </CardHeader>
      <CardContent className="space-y-6 p-4 pt-0">
        <div className="bg-muted/30 rounded-lg border p-3">
          <div className="mb-3 flex items-center justify-between border-b pb-1">
            <MicroTitle className="text-card-foreground tracking-normal">
              {t('dnd.money')}
            </MicroTitle>
          </div>
          <div className="grid grid-cols-5 gap-2">
            {['cp', 'sp', 'ep', 'gp', 'pp'].map((c) => (
              <div key={c} className="flex flex-col items-center">
                <span className="text-8px font-bold uppercase">{c}</span>
                {editMode ? (
                  <Input
                    type="number"
                    aria-label={t('dnd.money')}
                    value={currency[c as keyof typeof currency]}
                    onChange={(e) =>
                      setCurrency({
                        ...currency,
                        [c]: clampInt(e.target.value, 0, FIELD_LIMITS.money, 0),
                      })
                    }
                    className="text-10px h-6 p-0 text-center max-md:h-10"
                  />
                ) : (
                  <div className="text-sm font-bold">
                    {currency[c as keyof typeof currency]}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <MicroTitle className="text-card-foreground tracking-normal">
              {t('common.items')}
            </MicroTitle>
          </div>
          <ul className="space-y-1 text-xs">
            {equipment.map((it) => (
              <li
                key={it.id}
                className="group flex items-center justify-between"
              >
                {editMode ? (
                  <div className="flex flex-1 items-center gap-2">
                    <SheetCheckbox
                      aria-label={t('dnd.itemStatusLost')}
                      checked={it.status === 'lost'}
                      onCheckedChange={(v) =>
                        setEquipment(
                          equipment.map((i) =>
                            i.id === it.id
                              ? { ...i, status: v ? 'lost' : 'default' }
                              : i,
                          ),
                        )
                      }
                    />
                    <Input
                      aria-label={`${t('common.items')}: ${t('common.name')}`}
                      value={it.name}
                      onChange={(e) =>
                        setEquipment(
                          equipment.map((i) =>
                            i.id === it.id ? { ...i, name: e.target.value } : i,
                          ),
                        )
                      }
                      className="h-7 flex-1 text-xs max-md:h-10"
                    />

                    {!hideNotes && renderNotesPopover(it, true)}

                    {!readOnly && (
                      <Button
                        variant="ghost"
                        size="icon-xs-touch"
                        className="text-destructive-soft-foreground"
                        aria-label={`${t('common.delete')}: ${it.name || t('dnd.item')}`}
                        onClick={() =>
                          setEquipment(equipment.filter((i) => i.id !== it.id))
                        }
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-1 items-center gap-2">
                    {!hideNotes && renderNotesPopover(it, false)}
                    <span
                      className={cn(
                        'flex-1 truncate',
                        it.status === 'lost' && 'line-through',
                      )}
                    >
                      &bull; {it.name}
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {!readOnly && (
            <div className="flex gap-2 border-t pt-2">
              {editMode && (
                <Input
                  placeholder={t('dnd.newItemPlaceholder')}
                  value={newEquipmentItem}
                  onChange={(e) => setNewEquipmentItem(e.target.value)}
                  className="h-8 min-w-0 flex-1 text-xs max-md:h-10"
                />
              )}
              <Button
                size="icon-md"
                className="shrink-0 max-md:h-10 max-md:w-10"
                aria-label={t('common.add')}
                title={t('common.add')}
                onClick={handleAddItem}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
