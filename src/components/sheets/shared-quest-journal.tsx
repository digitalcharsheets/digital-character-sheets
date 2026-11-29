'use client';

import { useState } from 'react';

import {
  CheckCircle2,
  Circle,
  Gift,
  MapPin,
  ScrollText,
  StickyNote,
  User,
} from 'lucide-react';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useTranslation } from '@/context/language-context';
import { formatHistoryDate } from '@/lib/history-labels';
import { type Character, type Quest } from '@/lib/types';
import { cn } from '@/lib/utils';

type FilterType = 'all' | 'active' | 'completed';

/**
 * ─── LANDMARK: SHARED QUEST JOURNAL ────────────────────────────────────────
 * Гостевой журнал заданий только для чтения. Это отдельный компонент, а не
 * режим редактора: у редактора на каждом поле висит обновление листа, и
 * прятать их условными ветками дороже, чем показать тот же список без
 * элементов управления. Данные уже отфильтрованы сервером по правам ссылки.
 */
export function SharedQuestJournal({
  character,
  open,
  onOpenChange,
}: {
  character: Character;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, language } = useTranslation();
  const [filter, setFilter] = useState<FilterType>('all');

  const questLog = Array.isArray(character.questLog)
    ? (character.questLog as Quest[])
    : [];
  const filtered = questLog.filter((quest) => {
    if (filter === 'active') return quest.status === 'active';
    if (filter === 'completed') return quest.status === 'completed';
    return true;
  });

  const priorityBadge = (priority?: Quest['priority']) => {
    if (priority === 'main') {
      return (
        <Badge variant="destructive" className="text-9px h-4 px-1.5">
          {t('common.mainQuest')}
        </Badge>
      );
    }
    if (priority === 'personal') {
      return (
        <Badge
          variant="secondary"
          className="text-9px h-4 border-yellow-500/50 bg-yellow-500/20 px-1.5 text-yellow-600"
        >
          {t('common.personalQuest')}
        </Badge>
      );
    }
    return (
      <Badge
        variant="outline"
        className="text-9px h-4 border-blue-500/50 px-1.5 text-blue-500"
      >
        {t('common.sideQuest')}
      </Badge>
    );
  };

  const details = (quest: Quest) => {
    const rows: { icon: typeof Gift; label: string; value?: string }[] = [
      { icon: Gift, label: t('common.questRewards'), value: quest.rewards },
      {
        icon: MapPin,
        label: t('common.questLocations'),
        value: quest.locations,
      },
      { icon: User, label: t('common.questNpcs'), value: quest.npcs },
      { icon: StickyNote, label: t('common.questNotes'), value: quest.notes },
    ].filter((row) => Boolean(row.value?.trim()));

    if (rows.length === 0) return null;

    return (
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {rows.map(({ icon: Icon, label, value }) => (
          <div key={label} className="space-y-0.5">
            <p className="text-muted-foreground text-10px flex items-center gap-1 font-bold uppercase">
              <Icon className="h-3 w-3" /> {label}
            </p>
            <p className="text-sm break-words whitespace-pre-wrap">{value}</p>
          </div>
        ))}
      </div>
    );
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        className="flex w-full flex-col p-0 sm:max-w-2xl"
        data-testid="shared-quest-journal"
      >
        <SheetHeader className="border-b px-6 pt-6 pb-4">
          <SheetTitle className="flex items-center gap-2">
            <ScrollText className="text-primary h-5 w-5" />
            {t('common.questJournalTitle')}
          </SheetTitle>
          <SheetDescription>{t('common.questJournalDesc')}</SheetDescription>

          <div className="mt-4 flex gap-2">
            {(['all', 'active', 'completed'] as FilterType[]).map((value) => (
              <Button
                key={value}
                variant={filter === value ? 'default' : 'outline'}
                size="sm"
                className="h-8 flex-1 text-xs capitalize"
                onClick={() => setFilter(value)}
              >
                {value === 'all'
                  ? t('common.filterAll')
                  : value === 'active'
                    ? t('common.filterActive')
                    : t('common.filterCompleted')}
                {value === 'active' &&
                  ` (${questLog.filter((quest) => quest.status === 'active').length})`}
              </Button>
            ))}
          </div>
        </SheetHeader>

        <ScrollArea className="min-h-0 flex-grow">
          <div className="space-y-4 p-6">
            {filtered.length > 0 ? (
              <Accordion type="multiple" className="w-full space-y-2">
                {filtered.map((quest) => {
                  const completed = quest.status === 'completed';
                  const objectives = quest.objectives ?? [];
                  const done = objectives.filter(
                    (objective) => objective.completed,
                  ).length;

                  return (
                    <AccordionItem
                      key={quest.id}
                      value={quest.id}
                      className="bg-background overflow-hidden rounded-lg border shadow-sm"
                    >
                      <AccordionTrigger className="hover:bg-muted/50 rounded-md px-3 py-3 hover:no-underline">
                        <div className="flex min-w-0 flex-1 items-center justify-between gap-2 pr-2">
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            {priorityBadge(quest.priority)}
                            <span
                              className={cn(
                                'truncate text-sm font-semibold',
                                completed &&
                                  'text-muted-foreground line-through',
                              )}
                            >
                              {quest.title}
                            </span>
                            {objectives.length > 0 && (
                              <span className="text-muted-foreground text-10px font-bold">
                                {done}/{objectives.length}
                              </span>
                            )}
                          </div>
                          <Badge
                            variant={completed ? 'secondary' : 'default'}
                            className="text-9px h-4 shrink-0 px-1.5"
                          >
                            {completed
                              ? t('common.questDone')
                              : t('common.questActive')}
                          </Badge>
                        </div>
                      </AccordionTrigger>

                      <AccordionContent className="bg-muted/5 space-y-4 border-t px-4 pt-2 pb-4">
                        {quest.description?.trim() && (
                          <div className="space-y-0.5">
                            <p className="text-muted-foreground text-10px flex items-center gap-1 font-bold uppercase">
                              <ScrollText className="h-3 w-3" />{' '}
                              {t('common.questDescription')}
                            </p>
                            <p className="text-sm break-words whitespace-pre-wrap">
                              {quest.description}
                            </p>
                          </div>
                        )}

                        {objectives.length > 0 && (
                          <div className="space-y-1">
                            <p className="text-muted-foreground text-10px flex items-center gap-1 font-bold uppercase">
                              <CheckCircle2 className="h-3 w-3" />{' '}
                              {t('common.questObjectives')}
                            </p>
                            {objectives.map((objective) => (
                              <div
                                key={objective.id}
                                className="flex items-center gap-2"
                              >
                                {objective.completed ? (
                                  <CheckCircle2 className="h-4 w-4 shrink-0 text-green-500" />
                                ) : (
                                  <Circle className="text-muted-foreground h-4 w-4 shrink-0" />
                                )}
                                <span
                                  className={cn(
                                    'text-sm',
                                    objective.completed &&
                                      'text-muted-foreground line-through',
                                  )}
                                >
                                  {objective.text}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        {details(quest)}

                        <p className="text-muted-foreground text-10px border-t pt-2">
                          {t('common.updated')}{' '}
                          {formatHistoryDate(quest.updatedAt, language, {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })}
                        </p>
                      </AccordionContent>
                    </AccordionItem>
                  );
                })}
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
    </Sheet>
  );
}
