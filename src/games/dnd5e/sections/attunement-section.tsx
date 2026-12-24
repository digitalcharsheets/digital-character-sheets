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
import {
  useCharacterContext,
  useSectionDraft,
  useToast,
  useTranslation,
} from '@/games/plugin-host';
import { cn } from '@/lib/utils';

import { MicroButton, MicroTitle, SheetCheckbox } from '../kit';
import type { AttunementItem } from '../types';

interface AttunementSectionProps {
  /**
   * Префикс для `id`: нужен, когда секция рендерится ещё и в листе
   * компаньона — иначе на странице появляются дубли `id`, а на них
   * держатся `htmlFor`, `aria-*`, якоря и селекторы `#...` в тестах.
   */
  idPrefix?: string;
  characterId: string;
  initialItems?: AttunementItem[];
  /**
   * Куда отдать патч, когда секция живёт в листе компаньона: там один
   * писатель массива `companions` (черновик списка), поэтому вложенные
   * секции не пишут в лист сами. На основном листе не передаётся.
   */
  onPersist?: (patch: { attunementItems: AttunementItem[] }) => void;
}

const EMPTY_ATTUNEMENT: AttunementItem[] = [];

function sameAttunementItems(
  next: readonly AttunementItem[],
  current: readonly AttunementItem[],
): boolean {
  if (next.length !== current.length) return false;
  return next.every((item, index) => {
    const other = current[index];
    return (
      other !== undefined &&
      item.id === other.id &&
      item.description === other.description &&
      item.attuned === other.attuned &&
      (item.notes ?? '') === (other.notes ?? '')
    );
  });
}

export function DndAttunementSection({
  characterId,
  initialItems,
  onPersist,
  idPrefix,
}: AttunementSectionProps) {
  const idp = idPrefix ? `${idPrefix}-` : '';
  const { updateCharacter, editMode, setEditMode, readOnly, hideNotes } =
    useCharacterContext();
  const { t } = useTranslation();
  const { toast } = useToast();

  const source = initialItems ?? EMPTY_ATTUNEMENT;
  const [newAttunementItem, setNewAttunementItem] = React.useState('');
  const {
    draft: attunementItems,
    setDraft: setAttunementItems,
    flush,
  } = useSectionDraft<AttunementItem[]>({
    source,
    syncKey: characterId,
    save: (value) => {
      // Пустая строка — нетронутый Add: в лист не уходит, а при выходе из
      // правки её убирает `discardAll`/reset.
      const meaningful = value.filter((item) => item.description.trim() !== '');
      if (sameAttunementItems(meaningful, source)) return;
      if (onPersist) {
        onPersist({ attunementItems: meaningful });
        return;
      }
      updateCharacter(characterId, { attunementItems: meaningful });
    },
  });

  const handleAttunedChange = (id: string, attuned: boolean) => {
    if (readOnly) return;
    if (attuned) {
      const count = attunementItems.filter((i) => i.attuned).length;
      if (count >= 3) {
        toast({
          variant: 'destructive',
          title: t('dnd.attunementLimitTitle'),
          description: t('dnd.attunementLimitDesc'),
        });
        return;
      }
    }
    const next = attunementItems.map((i) =>
      i.id === id ? { ...i, attuned } : i,
    );
    if (editMode) {
      setAttunementItems(next);
      return;
    }
    // Просмотр: настройка — быстрое действие, запись уходит сразу.
    updateCharacter(characterId, { attunementItems: next });
  };

  const handleAddItem = () => {
    if (readOnly) return;
    if (editMode) {
      const description = newAttunementItem.trim();
      if (!description) return;
      setAttunementItems((prev) => [
        ...prev,
        { id: `att-${Date.now()}`, description, attuned: false },
      ]);
      setNewAttunementItem('');
      return;
    }
    // Просмотр: Add включает правку и добавляет пустую строку в черновик,
    // чтобы её можно было заполнить без отдельного «Edit».
    setEditMode(true);
    setAttunementItems((prev) => [
      ...prev,
      { id: `att-${Date.now()}`, description: '', attuned: false },
    ]);
    // Пустой Add не ждёт паузы: save отфильтрует его и сразу очистит dirty.
    flush();
  };

  return (
    <Card id={`${idp}attunement-card`}>
      <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
        <MicroTitle>{t('dnd.attunement')}</MicroTitle>
      </CardHeader>
      <CardContent className="space-y-2 p-4 pt-0">
        {attunementItems.map((it) => (
          <div
            key={it.id}
            className="group bg-muted/10 text-10px flex items-center justify-between rounded p-1.5"
          >
            <div className="flex flex-1 items-center gap-2">
              <SheetCheckbox
                aria-label={t('dnd.attuned')}
                checked={it.attuned}
                disabled={readOnly}
                onCheckedChange={(v) => handleAttunedChange(it.id, !!v)}
              />
              {editMode ? (
                <Input
                  aria-label={t('dnd.attunement')}
                  value={it.description}
                  onChange={(e) =>
                    setAttunementItems(
                      attunementItems.map((item) =>
                        item.id === it.id
                          ? { ...item, description: e.target.value }
                          : item,
                      ),
                    )
                  }
                  className="text-10px h-6 flex-1 max-md:h-10"
                />
              ) : (
                <span
                  className={cn(
                    'flex-1 truncate font-medium',
                    !it.attuned && 'opacity-50',
                  )}
                >
                  {it.description}
                  {it.attuned && (
                    <span className="text-primary text-8px ml-1 font-black uppercase">
                      ({t('dnd.attuned')})
                    </span>
                  )}
                </span>
              )}

              {!hideNotes && (
                <Popover>
                  <PopoverTrigger asChild>
                    <NoteButton
                      hasNote={Boolean(it.notes)}
                      label={`${t('common.notesFor')} ${it.description || t('dnd.item')}`}
                      size="row"
                      className="shrink-0"
                      title={t('common.notes')}
                    />
                  </PopoverTrigger>
                  <PopoverContent className="w-64">
                    <Label className="mb-2 block text-xs">
                      {t('common.notesFor')} {it.description || t('dnd.item')}
                    </Label>
                    <Textarea
                      defaultValue={it.notes || ''}
                      readOnly={readOnly}
                      onBlur={(e) => {
                        if (readOnly) return;
                        const next = attunementItems.map((item) =>
                          item.id === it.id
                            ? { ...item, notes: e.target.value }
                            : item,
                        );
                        if (editMode) {
                          setAttunementItems(next);
                          return;
                        }
                        // В просмотре заметка из поповера сохраняется сразу.
                        updateCharacter(characterId, {
                          attunementItems: next,
                        });
                      }}
                      placeholder={`${t('common.addNotes')}...`}
                      className="mt-2 min-h-[100px] text-sm"
                    />
                  </PopoverContent>
                </Popover>
              )}

              {editMode && !readOnly && (
                <MicroButton
                  variant="ghost"
                  className="text-destructive-soft-foreground ml-1"
                  aria-label={`${t('common.delete')}: ${it.description || t('dnd.item')}`}
                  onClick={() =>
                    setAttunementItems(
                      attunementItems.filter((item) => item.id !== it.id),
                    )
                  }
                >
                  <Trash2 className="h-3 w-3" />
                </MicroButton>
              )}
            </div>
          </div>
        ))}
        {!readOnly && (
          <div className="flex gap-2 border-t pt-2">
            {editMode && (
              <Input
                placeholder={t('dnd.newItemPlaceholder')}
                value={newAttunementItem}
                onChange={(e) => setNewAttunementItem(e.target.value)}
                className="text-10px h-7 min-w-0 flex-1 max-md:h-10"
              />
            )}
            <AddButton
              editing={editMode}
              size="icon-sm-touch"
              className="shrink-0"
              aria-label={t('common.add')}
              title={t('common.add')}
              onClick={handleAddItem}
            >
              <Plus className="h-4 w-4" />
            </AddButton>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
