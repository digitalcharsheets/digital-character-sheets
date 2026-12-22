'use client';

import { useMemo, type ReactNode } from 'react';

import { closestCenter, DndContext, type DragEndEvent } from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTranslation } from '@/context/language-context';
import type {
  PartyChapterRecord,
  PartyLocationRecord,
} from '@/lib/parties/shared';
import { SCENE_LIMITS, type SceneSummaryView } from '@/lib/scene';
import { cn } from '@/lib/utils';

import { buildReorderAnnouncements } from './reorder-announcements';
import { useReorderSensors } from './use-reorder-sensors';

const CHAPTER_ITEM_CLASS =
  'h-auto! gap-0.5! rounded-lg! border px-2.5! py-2! text-left whitespace-normal!';

const CHAPTER_STATE_CLASS = (active: boolean) =>
  active
    ? 'border-primary/40 bg-primary-soft! text-primary-soft-foreground hover:bg-primary-soft!'
    : 'hover:bg-muted! border-transparent';

/**
 * ─── LANDMARK: CHAPTER LIST ───────────────────────────────────────────────
 * Панель глав библиотеки: выбор активной главы, счётчики локаций и
 * одиночных сцен, создание и меню «переименовать / выше / ниже / удалить».
 * Порядок меняется перетаскиванием за ручку (клавиатура — сенсор dnd-kit) и
 * кнопками «выше/ниже» в меню; удалить можно только пустую главу.
 */
export function ChapterList({
  chapters,
  locations,
  scenes,
  activeChapterId,
  readOnly,
  atLimit,
  onSelect,
  onCreate,
  onRename,
  onDelete,
  onMove,
  onReorder,
}: {
  chapters: readonly PartyChapterRecord[];
  locations: readonly PartyLocationRecord[];
  scenes: readonly SceneSummaryView[];
  activeChapterId: string | null;
  readOnly: boolean;
  atLimit: boolean;
  onSelect: (chapterId: string) => void;
  onCreate: () => void;
  onRename: (chapter: PartyChapterRecord) => void;
  onDelete: (chapter: PartyChapterRecord) => void;
  onMove: (chapterId: string, direction: -1 | 1) => void;
  onReorder: (ids: string[]) => void;
}) {
  const { t } = useTranslation();
  const sensors = useReorderSensors();

  const stats = useMemo(() => {
    const map = new Map<string, { locations: number; standalone: number }>();
    for (const chapter of chapters) {
      map.set(chapter.id, { locations: 0, standalone: 0 });
    }
    for (const location of locations) {
      const entry = map.get(location.chapterId);
      if (entry) entry.locations += 1;
    }
    for (const scene of scenes) {
      if (scene.chapterId && !scene.locationId) {
        const entry = map.get(scene.chapterId);
        if (entry) entry.standalone += 1;
      }
    }
    return map;
  }, [chapters, locations, scenes]);

  const metaFor = (chapterId: string) => {
    const entry = stats.get(chapterId) ?? { locations: 0, standalone: 0 };
    if (entry.locations === 0 && entry.standalone === 0) {
      return t('scenes.chapterEmpty');
    }
    return t('scenes.chapterMeta', {
      locations: entry.locations,
      standalone: entry.standalone,
    });
  };

  const ids = chapters.map((chapter) => chapter.id);
  const announcements = buildReorderAnnouncements(
    t,
    new Map(chapters.map((chapter) => [chapter.id, chapter.name])),
  );

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    onReorder(arrayMove(ids, from, to));
  };

  const menuFor = (chapter: PartyChapterRecord, index: number) => {
    const entry = stats.get(chapter.id) ?? { locations: 0, standalone: 0 };
    const notEmpty = entry.locations > 0 || entry.standalone > 0;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('scenes.chapterActions')}
            title={t('scenes.chapterActions')}
            data-testid="chapter-menu"
            data-chapter-id={chapter.id}
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onClick={() => onRename(chapter)}
            data-testid="chapter-rename"
          >
            <Pencil className="h-4 w-4" aria-hidden />
            {t('scenes.renameChapter')}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={index === 0}
            onClick={() => onMove(chapter.id, -1)}
            data-testid="chapter-move-up"
          >
            <ArrowUp className="h-4 w-4" aria-hidden />
            {t('scenes.chapterOrderUp')}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={index === chapters.length - 1}
            onClick={() => onMove(chapter.id, 1)}
            data-testid="chapter-move-down"
          >
            <ArrowDown className="h-4 w-4" aria-hidden />
            {t('scenes.chapterOrderDown')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={notEmpty}
            title={notEmpty ? t('scenes.deleteChapterNotEmpty') : undefined}
            onClick={() => onDelete(chapter)}
            data-testid="chapter-delete"
            className="text-destructive-soft-foreground"
          >
            <Trash2 className="h-4 w-4" aria-hidden />
            {t('scenes.deleteChapter')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  return (
    <div className="min-w-0 space-y-3">
      <h3 className="text-muted-foreground text-11px font-semibold tracking-wide uppercase">
        {t('scenes.chapters')}
      </h3>
      {readOnly || chapters.length === 0 ? (
        <div className="flex flex-col gap-1" data-testid="chapter-list">
          {chapters.map((chapter) => {
            const active = chapter.id === activeChapterId;
            const meta = metaFor(chapter.id);
            return (
              <Button
                key={chapter.id}
                type="button"
                variant="ghost"
                aria-current={active ? 'true' : undefined}
                aria-label={t('scenes.chapterSelect', { name: chapter.name })}
                data-testid="chapter-select"
                data-chapter-id={chapter.id}
                onClick={() => onSelect(chapter.id)}
                className={cn(
                  CHAPTER_ITEM_CLASS,
                  'w-full',
                  CHAPTER_STATE_CLASS(active),
                )}
              >
                <span className="flex w-full min-w-0 flex-col items-start gap-0.5">
                  <span
                    title={chapter.name}
                    className="line-clamp-2 w-full text-sm leading-snug font-semibold break-words"
                  >
                    {chapter.name}
                  </span>
                  <span
                    title={meta}
                    data-testid="chapter-meta"
                    className={cn(
                      'text-11px w-full leading-tight break-words',
                      active
                        ? 'text-primary-soft-foreground'
                        : 'text-muted-foreground',
                    )}
                  >
                    {meta}
                  </span>
                </span>
              </Button>
            );
          })}
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
          accessibility={{
            announcements,
            screenReaderInstructions: { draggable: t('common.reorderHint') },
          }}
        >
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <ul className="space-y-1" data-testid="chapter-list">
              {chapters.map((chapter, index) => (
                <SortableChapterItem
                  key={chapter.id}
                  chapter={chapter}
                  active={chapter.id === activeChapterId}
                  meta={metaFor(chapter.id)}
                  selectLabel={t('scenes.chapterSelect', {
                    name: chapter.name,
                  })}
                  onSelect={() => onSelect(chapter.id)}
                  menu={menuFor(chapter, index)}
                  dragLabel={t('common.reorderNamed', { name: chapter.name })}
                  dragTitle={t('common.reorder')}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
      {readOnly ? null : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-full"
          disabled={atLimit}
          title={
            atLimit
              ? t('scenes.chaptersLimit', {
                  limit: SCENE_LIMITS.chaptersPerParty,
                })
              : undefined
          }
          onClick={onCreate}
          data-testid="chapter-create"
        >
          <Plus className="h-4 w-4" aria-hidden />
          {t('scenes.newChapter')}
        </Button>
      )}
    </div>
  );
}

/** Строка главы с ручкой перетаскивания и меню действий (GM). */
function SortableChapterItem({
  chapter,
  active,
  meta,
  selectLabel,
  onSelect,
  menu,
  dragLabel,
  dragTitle,
}: {
  chapter: PartyChapterRecord;
  active: boolean;
  meta: string;
  selectLabel: string;
  onSelect: () => void;
  menu: ReactNode;
  dragLabel: string;
  dragTitle: string;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: chapter.id });

  return (
    <li
      ref={setNodeRef}
      style={{
        transform: isDragging ? undefined : CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.45 : undefined,
      }}
      data-testid="chapter-item"
      data-chapter-id={chapter.id}
      className="flex items-center gap-0.5"
    >
      <Button
        type="button"
        variant="ghost"
        aria-current={active ? 'true' : undefined}
        aria-label={selectLabel}
        data-testid="chapter-select"
        data-chapter-id={chapter.id}
        onClick={onSelect}
        className={cn(
          CHAPTER_ITEM_CLASS,
          'min-w-0 flex-1',
          CHAPTER_STATE_CLASS(active),
        )}
      >
        <span className="flex w-full min-w-0 flex-col items-start gap-0.5">
          <span
            title={chapter.name}
            className="line-clamp-2 w-full text-sm leading-snug font-semibold break-words"
          >
            {chapter.name}
          </span>
          <span
            title={meta}
            data-testid="chapter-meta"
            className={cn(
              'text-11px w-full leading-tight break-words',
              active ? 'text-primary-soft-foreground' : 'text-muted-foreground',
            )}
          >
            {meta}
          </span>
        </span>
      </Button>
      <Button
        ref={setActivatorNodeRef}
        type="button"
        variant="ghost"
        size="icon-md"
        {...attributes}
        {...listeners}
        aria-label={dragLabel}
        title={dragTitle}
        data-testid="chapter-drag-handle"
        className="text-muted-foreground hover:bg-muted shrink-0 cursor-grab touch-none active:cursor-grabbing"
      >
        <GripVertical className="h-4 w-4" aria-hidden />
      </Button>
      {menu}
    </li>
  );
}
