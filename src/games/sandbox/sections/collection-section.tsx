'use client';

import * as React from 'react';

import { Plus, Trash2 } from 'lucide-react';

import { AddButton } from '@/components/ui/add-button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  SortableItem,
  SortableRows,
  useCharacterContext,
  useSectionDraft,
  useTranslation,
} from '@/games/plugin-host';

import {
  addItem,
  itemsPatch,
  removeItem,
  reorderItems,
  updateItem,
} from '../items';
import { SectionCard, type SandboxSectionProps } from '../kit';
import { carryWeightOf } from '../rules';
import type { SandboxItem } from '../types';

/**
 * ─── PATTERN: SORTABLE COLLECTION (P01) ───────────────────────────────────
 * Коллекция предметов: добавление, удаление с подтверждением, вес и
 * перетаскивание строк за ручку. `SortableRows` приходит из хоста, потому
 * что `@dnd-kit` плагину импортировать нельзя; плагин описывает только
 * строку и порядок.
 *
 * Порядок — часть листа: массив сохраняется целиком, как и перестановка.
 * В просмотре список рисуется без `SortableRows`: в гостевой ссылке и в
 * обычном режиме тянуть нечего, а лишний drag-контекст ловит клики.
 *
 * `qty` и `weight` вводятся числами, но границы проверяются здесь, а не
 * только схемой: пустое поле `<input type="number">` приходит как `''` и
 * иначе превратилось бы в `NaN` до сохранения.
 */
export function CollectionSection({ character }: SandboxSectionProps) {
  const { updateCharacter, editMode, setEditMode, readOnly } =
    useCharacterContext();
  const { t } = useTranslation();
  const [removeId, setRemoveId] = React.useState<string | null>(null);
  const { draft, setDraft, flush } = useSectionDraft({
    source: character.items,
    syncKey: character.id,
    save: (value) => {
      // Нетронутые новые строки не уходят в лист: без имени предмет
      // невозможно опознать, а пустой черновик не должен шуметь записью.
      const meaningful = value.filter((item) => item.name.trim() !== '');
      if (sameItems(meaningful, character.items)) return;
      updateCharacter(character.id, itemsPatch(meaningful));
    },
  });

  const addRow = () => {
    if (!editMode) setEditMode(true);
    setDraft((current) => addItem(current));
    // Пустой Add сразу «сохраняем» (save его отфильтрует): он не должен
    // копить dirty и поднимать диалог при быстром выходе из правки.
    flush();
  };

  const labels = Object.fromEntries(
    draft.map((item) => [item.id, item.name || t('sandbox.item')]),
  );
  const removing = draft.find((item) => item.id === removeId);

  return (
    <SectionCard title={t('sandbox.items')} testId="sandbox-collection">
      {editMode ? (
        <>
          <SortableRows
            ids={draft.map((item) => item.id)}
            labelById={labels}
            onReorder={(from, to) =>
              setDraft((current) => reorderItems(current, from, to))
            }
          >
            <div className="space-y-2">
              {draft.map((item) => (
                <SortableItem
                  key={item.id}
                  id={item.id}
                  label={labels[item.id]}
                >
                  {(handle) => (
                    <div className="bg-background flex flex-wrap items-center gap-2 rounded-md border p-2">
                      {handle}
                      <Input
                        aria-label={t('common.name')}
                        value={item.name}
                        onChange={(event) =>
                          setDraft((current) =>
                            updateItem(current, item.id, {
                              name: event.target.value,
                            }),
                          )
                        }
                        className="min-w-40 flex-1"
                      />
                      <Input
                        aria-label={t('sandbox.qty')}
                        type="number"
                        min={0}
                        max={9999}
                        value={item.qty}
                        onChange={(event) =>
                          setDraft((current) =>
                            updateItem(current, item.id, {
                              qty: numberFrom(event.target.value, 0, 9999),
                            }),
                          )
                        }
                        className="w-20"
                      />
                      <Input
                        aria-label={t('sandbox.weight')}
                        type="number"
                        min={0}
                        step={0.1}
                        value={item.weight}
                        onChange={(event) =>
                          setDraft((current) =>
                            updateItem(current, item.id, {
                              weight: numberFrom(
                                event.target.value,
                                0,
                                1000000,
                              ),
                            }),
                          )
                        }
                        className="w-24"
                      />
                      <label className="flex items-center gap-1 text-xs">
                        <Checkbox
                          checked={item.status === 'carried'}
                          onCheckedChange={(checked) =>
                            setDraft((current) =>
                              updateItem(current, item.id, {
                                status: checked ? 'carried' : 'lost',
                              }),
                            )
                          }
                        />
                        {t('sandbox.statusCarried')}
                      </label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-destructive-soft-foreground"
                        aria-label={t('sandbox.removeItem')}
                        onClick={() => setRemoveId(item.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                </SortableItem>
              ))}
            </div>
          </SortableRows>

          {draft.length === 0 && (
            <p className="text-muted-foreground text-sm">
              {t('sandbox.emptyItems')}
            </p>
          )}
        </>
      ) : (
        <ul className="space-y-2" data-testid="sandbox-item-list">
          {character.items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center gap-2 text-sm"
            >
              <span className="font-medium">{item.name}</span>
              <span className="text-muted-foreground">
                {item.qty} × {item.weight}
              </span>
              {item.status === 'lost' && (
                <Badge variant="destructive">{t('sandbox.statusLost')}</Badge>
              )}
            </li>
          ))}
          {character.items.length === 0 && (
            <li className="text-muted-foreground text-sm">
              {t('sandbox.emptyItems')}
            </li>
          )}
        </ul>
      )}

      {!readOnly && (
        <AddButton
          editing={editMode}
          size="sm"
          onClick={addRow}
          data-testid="sandbox-add-item"
        >
          <Plus className="mr-1 h-4 w-4" />
          {t('sandbox.addItem')}
        </AddButton>
      )}

      <div className="text-muted-foreground border-t pt-2 text-xs">
        {t('sandbox.carryWeight')}:{' '}
        <span className="text-foreground font-medium">
          {editMode ? carryWeightOf(draft) : character.carryWeight}
        </span>
      </div>

      <AlertDialog
        open={removeId !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('sandbox.removeItemTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('sandbox.removeItemBody', {
                name: removing?.name || t('sandbox.item'),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (removeId) {
                  setDraft((current) => removeItem(current, removeId));
                }
                setRemoveId(null);
              }}
            >
              {t('sandbox.removeItem')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SectionCard>
  );
}

function sameItems(
  next: readonly SandboxItem[],
  current: readonly SandboxItem[],
): boolean {
  if (next.length !== current.length) return false;
  return next.every((item, index) => {
    const other = current[index];
    return (
      other !== undefined &&
      item.id === other.id &&
      item.name === other.name &&
      item.qty === other.qty &&
      item.weight === other.weight &&
      item.status === other.status &&
      item.notes === other.notes
    );
  });
}

function numberFrom(value: string, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(Math.max(parsed, min), max);
}
