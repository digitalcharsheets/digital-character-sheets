'use client';

import * as React from 'react';

import { Info, Plus, Trash2 } from 'lucide-react';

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
import {
  EditSaveBar,
  useCharacterContext,
  useSectionDraft,
  useToast,
  useTranslation,
} from '@/games/plugin-host';
import { cn } from '@/lib/utils';

import type { AttunementItem } from '../types';

interface AttunementSectionProps {
  /**
   * Префикс для `id`: нужен, когда секция рендерится ещё и в листе
   * компаньона — иначе на странице появляются дубли `id`, а на них
   * держатся `htmlFor`, `aria-*`, якоря и селекторы `#...` в тестах.
   */
  idPrefix?: string;
  characterId: string;
  initialItems: AttunementItem[];
}

export function DndAttunementSection({
  characterId,
  initialItems,
  idPrefix,
}: AttunementSectionProps) {
  const idp = idPrefix ? `${idPrefix}-` : '';
  const { updateCharacter, showEditButtons, hideNotes } = useCharacterContext();
  const { t } = useTranslation();
  const { toast } = useToast();

  const [isAttunementEditing, setIsAttunementEditing] = React.useState(false);
  const [newAttunementItem, setNewAttunementItem] = React.useState('');
  const {
    draft: attunementItems,
    setDraft: setAttunementItems,
    save: saveAttunement,
  } = useSectionDraft({
    source: initialItems,
    syncKey: characterId,
    autoRegister: isAttunementEditing,
    save: (value) => {
      updateCharacter(characterId, { attunementItems: value });
      setIsAttunementEditing(false);
    },
  });

  const handleAttunedChange = (id: string, attuned: boolean) => {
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
    setAttunementItems(next);
    if (!isAttunementEditing)
      updateCharacter(characterId, { attunementItems: next });
  };

  return (
    <Card id={`${idp}attunement-card`}>
      <CardHeader className="flex flex-row items-center justify-between px-4 pt-2 pb-2">
        <CardTitle className="text-muted-foreground text-10px font-bold tracking-tight uppercase">
          {t('dnd.attunement')}
        </CardTitle>
        {(showEditButtons || isAttunementEditing) && (
          <EditSaveBar
            saveVariant="ghost"
            iconClassName="h-4 w-4"
            editing={isAttunementEditing}
            onEdit={() => setIsAttunementEditing(true)}
            onSave={() => saveAttunement()}
          />
        )}
      </CardHeader>
      <CardContent className="space-y-2 p-4 pt-0">
        {attunementItems.map((it) => (
          <div
            key={it.id}
            className="group bg-muted/10 text-10px flex items-center justify-between rounded p-1.5"
          >
            <div className="flex flex-1 items-center gap-2">
              <Checkbox
                aria-label={t('dnd.attuned')}
                checked={it.attuned}
                onCheckedChange={(v) => handleAttunedChange(it.id, !!v)}
              />
              {isAttunementEditing ? (
                <Input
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
                  className="text-10px h-6 flex-1"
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
                      {t('common.notesFor')} {it.description || t('dnd.item')}
                    </Label>
                    <Textarea
                      defaultValue={it.notes || ''}
                      onBlur={(e) => {
                        const next = attunementItems.map((item) =>
                          item.id === it.id
                            ? { ...item, notes: e.target.value }
                            : item,
                        );
                        setAttunementItems(next);
                        updateCharacter(characterId, { attunementItems: next });
                      }}
                      placeholder={`${t('common.addNotes')}...`}
                      className="mt-2 min-h-[100px] text-sm"
                    />
                  </PopoverContent>
                </Popover>
              )}

              {isAttunementEditing && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-destructive-soft-foreground ml-1 h-5 w-5"
                  onClick={() =>
                    setAttunementItems(
                      attunementItems.filter((item) => item.id !== it.id),
                    )
                  }
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              )}
            </div>
          </div>
        ))}
        {isAttunementEditing && (
          <div className="flex gap-2 border-t pt-2">
            <Input
              placeholder={t('dnd.newItemPlaceholder')}
              value={newAttunementItem}
              onChange={(e) => setNewAttunementItem(e.target.value)}
              className="text-10px h-7"
            />
            <Button
              size="sm"
              className="h-7"
              onClick={() => {
                if (newAttunementItem.trim()) {
                  setAttunementItems([
                    ...attunementItems,
                    {
                      id: `att-${Date.now()}`,
                      description: newAttunementItem.trim(),
                      attuned: false,
                    },
                  ]);
                  setNewAttunementItem('');
                }
              }}
            >
              <Plus className="h-3 w-3" />
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
