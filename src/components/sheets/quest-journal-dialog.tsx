'use client';

import { useState, type ComponentProps } from 'react';

import { arrayMove } from '@dnd-kit/sortable';
import {
  CheckCircle2,
  Circle,
  Gift,
  MapPin,
  PlusCircle,
  ScrollText,
  StickyNote,
  Trash2,
  User,
} from 'lucide-react';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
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
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useCharacterContext } from '@/context/character-context';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import { formatHistoryDate } from '@/lib/history-labels';
import { type Character, type Quest, type QuestObjective } from '@/lib/types';
import { cn } from '@/lib/utils';

import { Badge } from '../ui/badge';
import { ScrollArea } from '../ui/scroll-area';
import { SortableDragScope, SortableItem, SortableRows } from './sortable-rows';

interface QuestJournalSheetProps {
  character: Character;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type FilterType = 'all' | 'active' | 'completed';

/**
 * Журнал — модальный редактор вне общего editMode (Add/Delete работают и в
 * просмотре листа), поэтому его перестановка остаётся доступной: скоуп
 * разрешает ручки строк внутри, не меняя правило для листа.
 */
function JournalSortableRows(props: ComponentProps<typeof SortableRows>) {
  return (
    <SortableDragScope>
      <SortableRows {...props} />
    </SortableDragScope>
  );
}

export function QuestJournalSheet({
  character,
  open,
  onOpenChange,
}: QuestJournalSheetProps) {
  const { updateCharacter } = useCharacterContext();
  const { toast } = useToast();
  const { language, t } = useTranslation();

  const [questLog, setQuestLog] = useState<Quest[]>(
    (character.questLog as Quest[] | undefined) ?? [],
  );
  const [newQuestTitle, setNewQuestTitle] = useState('');
  const [filter, setFilter] = useState<FilterType>('all');
  const [newObjectiveText, setNewObjectiveText] = useState<
    Record<string, string>
  >({});
  const [questToDelete, setQuestToDelete] = useState<Quest | null>(null);

  const saveLog = (newLog: Quest[]) => {
    setQuestLog(newLog);
    updateCharacter(character.id, { questLog: newLog });
  };

  const updateQuest = (questId: string, updates: Partial<Quest>) => {
    const updatedLog = questLog.map((q) =>
      q.id === questId
        ? { ...q, ...updates, updatedAt: new Date().toISOString() }
        : q,
    );
    saveLog(updatedLog);
  };

  const handleAddQuest = () => {
    if (!newQuestTitle.trim()) {
      toast({
        variant: 'destructive',
        title: t('common.toastTitleRequired'),
        description: t('common.toastEnterTitle'),
      });
      return;
    }
    const newQuest: Quest = {
      id: `quest-${Date.now()}`,
      title: newQuestTitle.trim(),
      description: '',
      status: 'active',
      priority: 'side',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      objectives: [],
      notes: '',
      rewards: '',
      npcs: '',
      locations: '',
    };
    saveLog([newQuest, ...questLog]);
    setNewQuestTitle('');
  };

  const handleDeleteQuest = (questId: string) => {
    saveLog(questLog.filter((q) => q.id !== questId));
  };

  /**
   * Перестановка записей журнала. Список на экране может быть отфильтрован
   * (`активные`/`выполненные`), поэтому переставляем видимую подпоследовательность,
   * а скрытые записи остаются на своих местах — иначе drag терял бы их порядок.
   */
  const reorderQuests = (from: number, to: number) => {
    const moved = arrayMove(filteredQuests, from, to);
    const visible = new Set(filteredQuests.map((quest) => quest.id));
    let index = 0;
    saveLog(
      questLog.map((quest) => (visible.has(quest.id) ? moved[index++] : quest)),
    );
  };

  const addObjective = (questId: string) => {
    const text = newObjectiveText[questId]?.trim();
    if (!text) return;
    const quest = questLog.find((q) => q.id === questId);
    if (!quest) return;
    const newObj: QuestObjective = {
      id: `obj-${Date.now()}`,
      text,
      completed: false,
    };
    updateQuest(questId, { objectives: [...(quest.objectives || []), newObj] });
    setNewObjectiveText((prev) => ({ ...prev, [questId]: '' }));
  };

  const toggleObjective = (questId: string, objId: string) => {
    const quest = questLog.find((q) => q.id === questId);
    if (!quest) return;
    const objs = (quest.objectives || []).map((o) =>
      o.id === objId ? { ...o, completed: !o.completed } : o,
    );
    updateQuest(questId, { objectives: objs });
  };

  const deleteObjective = (questId: string, objId: string) => {
    const quest = questLog.find((q) => q.id === questId);
    if (!quest) return;
    const objs = (quest.objectives || []).filter((o) => o.id !== objId);
    updateQuest(questId, { objectives: objs });
  };

  const filteredQuests = questLog.filter((q) => {
    if (filter === 'active') return q.status === 'active';
    if (filter === 'completed') return q.status === 'completed';
    return true;
  });

  const getPriorityBadge = (priority?: string) => {
    switch (priority) {
      case 'main':
        return (
          <Badge variant="destructive" className="text-9px h-4 px-1.5">
            {t('common.mainQuest')}
          </Badge>
        );
      case 'personal':
        return (
          <Badge variant="warning" className="text-9px h-4 px-1.5">
            {t('common.personalQuest')}
          </Badge>
        );
      default:
        return (
          <Badge variant="info" className="text-9px h-4 px-1.5">
            {t('common.sideQuest')}
          </Badge>
        );
    }
  };

  const getProgressText = (quest: Quest) => {
    if (!quest.objectives || quest.objectives.length === 0) return null;
    const done = quest.objectives.filter((o) => o.completed).length;
    return (
      <span className="text-muted-foreground text-10px ml-2 font-bold">
        {done}/{quest.objectives.length}
      </span>
    );
  };

  const getProgressPercent = (quest: Quest): number => {
    if (!quest.objectives || quest.objectives.length === 0) return 0;
    const done = quest.objectives.filter((o) => o.completed).length;
    return Math.round((done / quest.objectives.length) * 100);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col p-0 sm:max-w-2xl">
        <SheetHeader className="border-b px-6 pt-6 pb-4">
          <SheetTitle className="flex items-center gap-2">
            <ScrollText className="text-primary-soft-foreground h-5 w-5" />{' '}
            {t('common.questJournalTitle')}
          </SheetTitle>
          <SheetDescription>{t('common.questJournalDesc')}</SheetDescription>

          <div className="mt-4 flex gap-2">
            {(['all', 'active', 'completed'] as FilterType[]).map((f) => (
              <Button
                key={f}
                variant={filter === f ? 'default' : 'outline'}
                size="dense"
                className="flex-1 capitalize"
                onClick={() => setFilter(f)}
              >
                {f === 'all'
                  ? t('common.filterAll')
                  : f === 'active'
                    ? t('common.filterActive')
                    : t('common.filterCompleted')}
                {f === 'active' &&
                  ` (${questLog.filter((q) => q.status === 'active').length})`}
              </Button>
            ))}
          </div>
        </SheetHeader>

        <ScrollArea className="flex-grow">
          <div className="space-y-6 p-6">
            {filter !== 'completed' && (
              <div className="flex gap-2">
                <Input
                  placeholder={t('common.newQuestTitlePlaceholder')}
                  value={newQuestTitle}
                  onChange={(e) => setNewQuestTitle(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddQuest()}
                  className="flex-1"
                />
                <AddButton
                  editing
                  onClick={handleAddQuest}
                  size="icon"
                  className="shrink-0"
                >
                  <PlusCircle className="h-4 w-4" />
                </AddButton>
              </div>
            )}

            {filteredQuests.length > 0 ? (
              <Accordion type="multiple" className="w-full space-y-2">
                <JournalSortableRows
                  ids={filteredQuests.map((quest) => quest.id)}
                  labelById={Object.fromEntries(
                    filteredQuests.map((quest) => [quest.id, quest.title]),
                  )}
                  onReorder={reorderQuests}
                >
                  {filteredQuests.map((quest) => {
                    const isCompleted = quest.status === 'completed';
                    return (
                      <SortableItem
                        key={quest.id}
                        id={quest.id}
                        label={quest.title}
                        className="relative"
                      >
                        {(handle) => (
                          <AccordionItem
                            value={quest.id}
                            className="bg-background overflow-hidden rounded-lg border shadow-sm"
                          >
                            <div className="flex items-center gap-1 pr-1 pl-2">
                              {handle}
                              <AccordionTrigger className="hover:bg-muted/50 min-w-0 flex-1 rounded-md px-2 py-3 transition-colors hover:no-underline">
                                <div className="flex min-w-0 flex-1 items-center justify-between gap-2 pr-2">
                                  <div className="flex min-w-0 flex-1 items-center gap-2">
                                    {getPriorityBadge(quest.priority)}
                                    <span
                                      className={cn(
                                        'truncate text-sm font-semibold',
                                        isCompleted &&
                                          'text-muted-foreground line-through',
                                      )}
                                    >
                                      {quest.title}
                                    </span>
                                    {getProgressText(quest)}
                                  </div>
                                  <Badge
                                    variant={
                                      isCompleted ? 'secondary' : 'default'
                                    }
                                    className="text-9px h-4 shrink-0 px-1.5"
                                  >
                                    {isCompleted
                                      ? t('common.questDone')
                                      : t('common.questActive')}
                                  </Badge>
                                </div>
                              </AccordionTrigger>
                            </div>
                            <AccordionContent className="bg-muted/5 space-y-4 border-t px-4 pt-2 pb-4">
                              <div className="space-y-1">
                                <Label className="text-muted-foreground text-10px flex items-center gap-1 font-bold uppercase">
                                  <ScrollText className="h-3 w-3" />{' '}
                                  {t('common.name')}
                                </Label>
                                <Input
                                  defaultValue={quest.title}
                                  aria-label={t('common.name')}
                                  onBlur={(e) => {
                                    const title = e.target.value.trim();
                                    if (title && title !== quest.title) {
                                      updateQuest(quest.id, { title });
                                      return;
                                    }
                                    // Пустое название не сохраняем: строка без
                                    // имени не находится ни поиском, ни в списке.
                                    e.target.value = quest.title;
                                  }}
                                  className="h-7 text-xs"
                                />
                              </div>
                              {quest.objectives &&
                                quest.objectives.length > 0 && (
                                  <div
                                    className="bg-muted h-1.5 w-full overflow-hidden rounded-full"
                                    role="progressbar"
                                    aria-valuemin={0}
                                    aria-valuemax={100}
                                    aria-valuenow={getProgressPercent(quest)}
                                    aria-label={t('common.questProgress')}
                                  >
                                    <div
                                      className="bg-primary h-full transition-[width]"
                                      style={{
                                        width: `${getProgressPercent(quest)}%`,
                                      }}
                                    />
                                  </div>
                                )}
                              <div className="flex gap-2">
                                <Select
                                  value={quest.priority || 'side'}
                                  onValueChange={(v: string) =>
                                    updateQuest(quest.id, {
                                      priority: v as Quest['priority'],
                                    })
                                  }
                                >
                                  <SelectTrigger className="h-8 w-32 text-xs">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="main">
                                      {t('common.selectMainQuest')}
                                    </SelectItem>
                                    <SelectItem value="side">
                                      {t('common.selectSideQuest')}
                                    </SelectItem>
                                    <SelectItem value="personal">
                                      {t('common.selectPersonalQuest')}
                                    </SelectItem>
                                  </SelectContent>
                                </Select>
                                <Button
                                  variant="outline"
                                  size="dense"
                                  className="flex-1"
                                  onClick={() =>
                                    updateQuest(quest.id, {
                                      status: isCompleted
                                        ? 'active'
                                        : 'completed',
                                    })
                                  }
                                >
                                  {isCompleted
                                    ? t('common.markAsActive')
                                    : t('common.markAsCompleted')}
                                </Button>
                              </div>

                              <div className="space-y-1">
                                <Label className="text-muted-foreground text-10px flex items-center gap-1 font-bold uppercase">
                                  <ScrollText className="h-3 w-3" />{' '}
                                  {t('common.questDescription')}
                                </Label>
                                <Textarea
                                  defaultValue={quest.description}
                                  onBlur={(e) =>
                                    updateQuest(quest.id, {
                                      description: e.target.value,
                                    })
                                  }
                                  placeholder={t(
                                    'common.questDescriptionPlaceholder',
                                  )}
                                  className="min-h-[60px] text-sm"
                                />
                              </div>

                              <div className="space-y-2">
                                <Label className="text-muted-foreground text-10px flex items-center gap-1 font-bold uppercase">
                                  <CheckCircle2 className="h-3 w-3" />{' '}
                                  {t('common.questObjectives')}
                                </Label>
                                <div className="space-y-1">
                                  {(quest.objectives || []).map((obj) => (
                                    <div
                                      key={obj.id}
                                      className="group flex items-center gap-2"
                                    >
                                      <Button
                                        variant="ghost"
                                        size="icon-xs"
                                        className="shrink-0"
                                        onClick={() =>
                                          toggleObjective(quest.id, obj.id)
                                        }
                                      >
                                        {obj.completed ? (
                                          <CheckCircle2 className="text-success h-4 w-4" />
                                        ) : (
                                          <Circle className="text-muted-foreground h-4 w-4" />
                                        )}
                                      </Button>
                                      <Input
                                        defaultValue={obj.text}
                                        onBlur={(e) => {
                                          const q = questLog.find(
                                            (q) => q.id === quest.id,
                                          );
                                          const objs = (
                                            q?.objectives || []
                                          ).map((o) =>
                                            o.id === obj.id
                                              ? { ...o, text: e.target.value }
                                              : o,
                                          );
                                          updateQuest(quest.id, {
                                            objectives: objs,
                                          });
                                        }}
                                        className={cn(
                                          'h-7 flex-1 text-xs',
                                          obj.completed &&
                                            'text-muted-foreground line-through',
                                        )}
                                      />
                                      <Button
                                        variant="ghost"
                                        size="icon-xs-touch"
                                        className="text-destructive-soft-foreground/70 hover:text-destructive-soft-foreground shrink-0"
                                        onClick={() =>
                                          deleteObjective(quest.id, obj.id)
                                        }
                                        title={t('common.deleteObjective')}
                                        aria-label={t('common.deleteObjective')}
                                        data-testid={`delete-objective-${obj.id}`}
                                      >
                                        <Trash2 className="h-3 w-3" />
                                      </Button>
                                    </div>
                                  ))}
                                </div>
                                <div className="flex gap-2">
                                  <Input
                                    placeholder={t(
                                      'common.addObjectivePlaceholder',
                                    )}
                                    value={newObjectiveText[quest.id] || ''}
                                    onChange={(e) =>
                                      setNewObjectiveText((prev) => ({
                                        ...prev,
                                        [quest.id]: e.target.value,
                                      }))
                                    }
                                    onKeyDown={(e) =>
                                      e.key === 'Enter' &&
                                      addObjective(quest.id)
                                    }
                                    className="h-7 flex-1 text-xs"
                                  />
                                  <AddButton
                                    editing
                                    size="xs"
                                    onClick={() => addObjective(quest.id)}
                                  >
                                    <PlusCircle className="h-3 w-3" />
                                  </AddButton>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div className="space-y-1">
                                  <Label className="text-muted-foreground text-10px flex items-center gap-1 font-bold uppercase">
                                    <Gift className="h-3 w-3" />{' '}
                                    {t('common.questRewards')}
                                  </Label>
                                  <Input
                                    defaultValue={quest.rewards || ''}
                                    onBlur={(e) =>
                                      updateQuest(quest.id, {
                                        rewards: e.target.value,
                                      })
                                    }
                                    placeholder={t(
                                      'common.questRewardsPlaceholder',
                                    )}
                                    className="h-7 text-xs"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <Label className="text-muted-foreground text-10px flex items-center gap-1 font-bold uppercase">
                                    <MapPin className="h-3 w-3" />{' '}
                                    {t('common.questLocations')}
                                  </Label>
                                  <Input
                                    defaultValue={quest.locations || ''}
                                    onBlur={(e) =>
                                      updateQuest(quest.id, {
                                        locations: e.target.value,
                                      })
                                    }
                                    placeholder={t(
                                      'common.questLocationsPlaceholder',
                                    )}
                                    className="h-7 text-xs"
                                  />
                                </div>
                                <div className="space-y-1 sm:col-span-2">
                                  <Label className="text-muted-foreground text-10px flex items-center gap-1 font-bold uppercase">
                                    <User className="h-3 w-3" />{' '}
                                    {t('common.questNpcs')}
                                  </Label>
                                  <Input
                                    defaultValue={quest.npcs || ''}
                                    onBlur={(e) =>
                                      updateQuest(quest.id, {
                                        npcs: e.target.value,
                                      })
                                    }
                                    placeholder={t(
                                      'common.questNpcsPlaceholder',
                                    )}
                                    className="h-7 text-xs"
                                  />
                                </div>
                              </div>

                              <div className="space-y-1">
                                <Label className="text-muted-foreground text-10px flex items-center gap-1 font-bold uppercase">
                                  <StickyNote className="h-3 w-3" />{' '}
                                  {t('common.questNotes')}
                                </Label>
                                <Textarea
                                  defaultValue={quest.notes || ''}
                                  onBlur={(e) =>
                                    updateQuest(quest.id, {
                                      notes: e.target.value,
                                    })
                                  }
                                  aria-label={t('common.questNotes')}
                                  placeholder={t(
                                    'common.questNotesPlaceholder',
                                  )}
                                  rows={3}
                                  className="min-h-[76px] text-xs"
                                />
                              </div>

                              <div className="flex items-center justify-between border-t pt-2">
                                <span className="text-muted-foreground text-10px">
                                  {t('common.updated')}{' '}
                                  {formatHistoryDate(
                                    quest.updatedAt,
                                    language,
                                    {
                                      month: 'short',
                                      day: 'numeric',
                                      year: 'numeric',
                                    },
                                  )}
                                </span>
                                <div className="flex items-center gap-1">
                                  <Button
                                    variant="ghost"
                                    size="icon-xs-touch"
                                    className="text-destructive-soft-foreground"
                                    onClick={() => setQuestToDelete(quest)}
                                    title={t('common.deleteQuest')}
                                    aria-label={t('common.deleteQuest')}
                                    data-testid="delete-quest"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              </div>
                            </AccordionContent>
                          </AccordionItem>
                        )}
                      </SortableItem>
                    );
                  })}
                </JournalSortableRows>
              </Accordion>
            ) : (
              <div className="text-muted-foreground flex flex-col items-center justify-center py-12 text-center">
                <ScrollText className="mb-4 h-12 w-12 opacity-20" />
                <p className="text-sm font-medium">
                  {filter === 'all'
                    ? t('common.journalEmpty')
                    : filter === 'active'
                      ? t('common.noActiveQuests')
                      : t('common.noCompletedQuests')}
                </p>
                <p className="mt-1 text-xs">
                  {filter === 'all'
                    ? t('common.journalEmptyDesc')
                    : t('common.noFilteredQuestsDesc')}
                </p>
              </div>
            )}
          </div>
        </ScrollArea>
      </SheetContent>

      <AlertDialog
        open={questToDelete !== null}
        onOpenChange={(next) => {
          if (!next) setQuestToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('common.deleteQuestConfirm')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('common.deleteQuestConfirmDesc')}
              {questToDelete ? ` «${questToDelete.title}»` : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (questToDelete) handleDeleteQuest(questToDelete.id);
                setQuestToDelete(null);
              }}
              data-testid="delete-quest-confirm"
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Sheet>
  );
}
