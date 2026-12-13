'use client';

import * as React from 'react';

import { Edit, Info, Plus, Save, Trash2 } from 'lucide-react';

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
import { FIELD_LIMITS } from '@/games/shared/limits';
import { cn } from '@/lib/utils';

import { clampInt } from '../form-values';
import type { InventoryItem } from '../types';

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

interface InventorySectionProps {
  /**
   * Префикс для `id`: нужен, когда секция рендерится ещё и в листе
   * компаньона — иначе на странице появляются дубли `id`, а на них
   * держатся `htmlFor`, `aria-*`, якоря и селекторы `#...` в тестах.
   */
  idPrefix?: string;
  characterId: string;
  initialCurrency: {
    cp: number;
    sp: number;
    gp: number;
    pp: number;
    ep: number;
  };
  initialEquipment: InventoryItem[];
}

export const DndInventorySection = React.forwardRef<
  { saveAll: () => void },
  InventorySectionProps
>(({ characterId, initialCurrency, initialEquipment, idPrefix }, ref) => {
  const idp = idPrefix ? `${idPrefix}-` : '';
  const { updateCharacter, showEditButtons, hideNotes } = useCharacterContext();
  const { t } = useTranslation();

  const [currency, setCurrency] = React.useState(initialCurrency);
  const [equipment, setEquipment] =
    React.useState<InventoryItem[]>(initialEquipment);
  const [isMoneyEditing, setIsMoneyEditing] = React.useState(false);
  const [isItemsEditing, setIsItemsEditing] = React.useState(false);
  const [newEquipmentItem, setNewEquipmentItem] = React.useState('');

  React.useEffect(() => {
    setCurrency(initialCurrency);
    setEquipment(initialEquipment);
  }, [characterId]);

  const handleSaveMoney = React.useCallback(() => {
    updateCharacter(characterId, { currency });
    setIsMoneyEditing(false);
  }, [characterId, currency, updateCharacter]);

  const handleSaveItems = React.useCallback(() => {
    updateCharacter(characterId, { equipment });
    setIsItemsEditing(false);
  }, [characterId, equipment, updateCharacter]);

  React.useImperativeHandle(
    ref,
    () => ({
      saveAll: () => {
        if (isMoneyEditing) handleSaveMoney();
        if (isItemsEditing) handleSaveItems();
      },
    }),
    [isMoneyEditing, isItemsEditing, handleSaveMoney, handleSaveItems],
  );

  return (
    <Card id={`${idp}inventory-box`}>
      <CardHeader className="px-4 pt-2 pb-2">
        <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
          {t('common.inventory')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6 p-4 pt-0">
        <div className="bg-muted/30 rounded-lg border p-3">
          <div className="mb-3 flex items-center justify-between border-b pb-1">
            <Label className="text-10px font-bold uppercase">
              {t('dnd.money')}
            </Label>
            {(showEditButtons || isMoneyEditing) && (
              <EditSaveButton
                editing={isMoneyEditing}
                onEdit={() => setIsMoneyEditing(true)}
                onSave={handleSaveMoney}
              />
            )}
          </div>
          <div className="grid grid-cols-5 gap-2">
            {['cp', 'sp', 'ep', 'gp', 'pp'].map((c) => (
              <div key={c} className="flex flex-col items-center">
                <span className="text-8px font-bold uppercase">{c}</span>
                {isMoneyEditing ? (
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
                    className="text-10px h-6 p-0 text-center"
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
            <Label className="text-10px font-bold uppercase">
              {t('common.items')}
            </Label>
            {(showEditButtons || isItemsEditing) && (
              <EditSaveButton
                editing={isItemsEditing}
                onEdit={() => setIsItemsEditing(true)}
                onSave={handleSaveItems}
              />
            )}
          </div>
          <ul className="space-y-1 text-xs">
            {equipment.map((it) => (
              <li
                key={it.id}
                className="group flex items-center justify-between"
              >
                {isItemsEditing ? (
                  <div className="flex flex-1 items-center gap-2">
                    <Checkbox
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
                      value={it.name}
                      onChange={(e) =>
                        setEquipment(
                          equipment.map((i) =>
                            i.id === it.id ? { ...i, name: e.target.value } : i,
                          ),
                        )
                      }
                      className="h-7 flex-1 text-xs"
                    />

                    {!hideNotes && (
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button
                            variant={it.notes ? 'secondary' : 'ghost'}
                            size="icon-xs"
                            className="shrink-0"
                            title={t('common.notes')}
                          >
                            <Info className="h-3 w-3" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-64">
                          <Label className="mb-2 block text-xs">
                            {t('common.notesFor')} {it.name || t('dnd.item')}
                          </Label>
                          <Textarea
                            defaultValue={it.notes || ''}
                            onBlur={(e) => {
                              const next = equipment.map((item) =>
                                item.id === it.id
                                  ? { ...item, notes: e.target.value }
                                  : item,
                              );
                              setEquipment(next);
                              updateCharacter(characterId, { equipment: next });
                            }}
                            placeholder={`${t('common.addNotes')}...`}
                            className="mt-2 min-h-[100px] text-sm"
                          />
                        </PopoverContent>
                      </Popover>
                    )}

                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="text-destructive-soft-foreground"
                      onClick={() =>
                        setEquipment(equipment.filter((i) => i.id !== it.id))
                      }
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-1 items-center gap-2">
                    {!hideNotes && (
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button
                            variant={it.notes ? 'secondary' : 'ghost'}
                            size="icon"
                            className="h-5 w-5 shrink-0"
                            title={t('common.notes')}
                          >
                            <Info className="h-3 w-3" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-64">
                          <Label className="mb-2 block text-xs">
                            {t('common.notesFor')} {it.name || t('dnd.item')}
                          </Label>
                          <Textarea
                            defaultValue={it.notes || ''}
                            onBlur={(e) => {
                              const next = equipment.map((item) =>
                                item.id === it.id
                                  ? { ...item, notes: e.target.value }
                                  : item,
                              );
                              setEquipment(next);
                              updateCharacter(characterId, { equipment: next });
                            }}
                            placeholder={`${t('common.addNotes')}...`}
                            className="mt-2 min-h-[100px] text-sm"
                          />
                        </PopoverContent>
                      </Popover>
                    )}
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
            {isItemsEditing && (
              <div className="flex gap-2 border-t pt-2">
                <Input
                  placeholder={t('dnd.newItemPlaceholder')}
                  value={newEquipmentItem}
                  onChange={(e) => setNewEquipmentItem(e.target.value)}
                  className="h-8 text-xs"
                />
                <Button
                  size="sm"
                  onClick={() => {
                    if (newEquipmentItem.trim()) {
                      setEquipment([
                        ...equipment,
                        {
                          id: `eq-${Date.now()}`,
                          name: newEquipmentItem.trim(),
                          status: 'default',
                        },
                      ]);
                      setNewEquipmentItem('');
                    }
                  }}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            )}
          </ul>
        </div>
      </CardContent>
    </Card>
  );
});

DndInventorySection.displayName = 'DndInventorySection';
