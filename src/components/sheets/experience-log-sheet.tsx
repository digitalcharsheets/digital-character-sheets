'use client';

import * as React from 'react';

import { ArrowDownUp, Check, Pencil, Trash2, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useCharacterContext } from '@/context/character-context';
import type { Language } from '@/lib/language';
import { cn } from '@/lib/utils';

/**
 * Направление операции в журнале: награда пополняет опыт, покупка его
 * списывает. Штраф — это награда с отрицательной ценой, адаптер редакции
 * относит его к списаниям.
 */
export type ExperienceLogDirection = 'award' | 'spend';

/** Строка журнала опыта, приведённая к общему виду адаптером редакции. */
export interface ExperienceLogRow {
  id: string;
  label: string;
  cost: number;
  createdAt: string;
  /** Локализованный вид покупки (DH2 `kind`); DH1 не использует. */
  kind?: string;
  /**
   * Направление операции. Без поля строка нейтральна: плагин, который не
   * делит записи на начисления и списания, получает прежний вид.
   */
  direction?: ExperienceLogDirection;
  /**
   * Описание вводил игрок (ручная покупка или награда). Автоматические
   * покупки правке не подлежат: их подпись собрана правилами.
   */
  editable?: boolean;
}

export interface ExperienceLogSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  empty: string;
  deleteLabel: string;
  editLabel: string;
  saveLabel: string;
  cancelLabel: string;
  sortNewestLabel: string;
  sortOldestLabel: string;
  language: Language;
  rows: readonly ExperienceLogRow[];
  onDelete: (id: string) => void;
  /** Правка описания ручной строки; без колбэка карандаш не показывается. */
  onUpdate?: (id: string, label: string) => void;
}

function formatEntryDate(iso: string, language: Language): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(language === 'ru' ? 'ru-RU' : 'en-GB').format(
    date,
  );
}

function entryTime(iso: string): number {
  const time = Date.parse(iso);
  return Number.isNaN(time) ? 0 : time;
}

/**
 * Сумма со знаком операции. Знак важен не меньше цвета: правило контракта
 * «смысл не только цветом» требует текстового признака, а игрок читает
 * строку журнала как приход/расход, а не как абсолютную стоимость.
 */
function formatSignedCost(row: ExperienceLogRow): string {
  if (row.direction === 'award') return `+${row.cost}`;
  if (row.direction === 'spend') return `−${Math.abs(row.cost)}`;
  return String(row.cost);
}

/**
 * ─── LANDMARK: EXPERIENCE LOG SHEET ────────────────────────────────────────
 * Журнал опыта в правом Sheet — тот же паттерн, что у журнала заданий.
 * Компонент общий: строки приводят адаптеры редакций (`label/cost/createdAt`
 * у DH1, `kind/ref/cost/createdAt` у DH2), подписи приходят из словаря
 * плагина, поэтому в ядре нет ни названий покупок, ни форматов редакций.
 *
 * Сортировка по дате и правка описания живут здесь же: обе операции не знают
 * правил редакции, а `editable` решает, какую строку можно править.
 * `direction` приходит из адаптера редакции: он задаёт мягкую подсветку и
 * знак суммы, поэтому начисления и списания видны сразу.
 */
export function ExperienceLogSheet({
  open,
  onOpenChange,
  title,
  description,
  empty,
  deleteLabel,
  editLabel,
  saveLabel,
  cancelLabel,
  sortNewestLabel,
  sortOldestLabel,
  language,
  rows,
  onDelete,
  onUpdate,
}: ExperienceLogSheetProps) {
  const { readOnly } = useCharacterContext();
  const [newestFirst, setNewestFirst] = React.useState(true);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState('');

  const sortedRows = React.useMemo(() => {
    const indexed = rows.map((row, index) => ({ row, index }));
    indexed.sort((left, right) => {
      const leftTime = entryTime(left.row.createdAt);
      const rightTime = entryTime(right.row.createdAt);
      if (leftTime !== rightTime) {
        return newestFirst ? rightTime - leftTime : leftTime - rightTime;
      }
      return left.index - right.index;
    });
    return indexed.map((entry) => entry.row);
  }, [newestFirst, rows]);

  const startEditing = (row: ExperienceLogRow) => {
    if (readOnly || !row.editable || !onUpdate) return;
    setEditingId(row.id);
    setDraft(row.label);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setDraft('');
  };

  const commitEditing = (row: ExperienceLogRow) => {
    const next = draft.trim();
    if (onUpdate && next && next !== row.label) onUpdate(row.id, next);
    cancelEditing();
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col p-0 sm:max-w-2xl">
        <SheetHeader className="border-b px-6 pt-6 pb-4">
          <SheetTitle>{title}</SheetTitle>
          <div className="flex items-start justify-between gap-3">
            <SheetDescription className="min-w-0 flex-1">
              {description}
            </SheetDescription>
            <Button
              type="button"
              variant="outline"
              size="icon-md"
              className="shrink-0"
              aria-label={newestFirst ? sortOldestLabel : sortNewestLabel}
              title={newestFirst ? sortOldestLabel : sortNewestLabel}
              onClick={() => setNewestFirst((value) => !value)}
            >
              <ArrowDownUp className="h-4 w-4" />
            </Button>
          </div>
        </SheetHeader>

        <ScrollArea className="flex-grow">
          <div className="space-y-2 px-6 py-4">
            {sortedRows.length === 0 ? (
              <p className="text-muted-foreground text-sm">{empty}</p>
            ) : (
              sortedRows.map((row) => {
                const editing = editingId === row.id;
                return (
                  <div
                    key={row.id}
                    data-testid="experience-row"
                    data-direction={row.direction}
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-md border p-2 text-sm',
                      // Мягкие поверхности статусов: начисление и списание
                      // различаются фоном, но смысл остаётся и в знаке суммы.
                      row.direction === 'award' &&
                        'border-success/25 bg-success-soft/50',
                      row.direction === 'spend' &&
                        'border-destructive/20 bg-destructive-soft/40',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      {editing ? (
                        <Input
                          value={draft}
                          autoFocus
                          aria-label={editLabel}
                          className="h-8 text-sm"
                          onChange={(event) => setDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              commitEditing(row);
                            } else if (event.key === 'Escape') {
                              event.preventDefault();
                              cancelEditing();
                            }
                          }}
                        />
                      ) : (
                        <p className="truncate font-medium">{row.label}</p>
                      )}
                      <p className="text-muted-foreground text-xs">
                        {row.kind ? `${row.kind} · ` : ''}
                        {formatEntryDate(row.createdAt, language)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          'font-semibold',
                          row.direction === 'award' &&
                            'text-success-soft-foreground',
                          row.direction === 'spend' &&
                            'text-destructive-soft-foreground',
                          !row.direction && 'text-primary-soft-foreground',
                        )}
                      >
                        {formatSignedCost(row)}
                      </span>
                      {!readOnly && !editing && row.editable && onUpdate && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={editLabel}
                          onClick={() => startEditing(row)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                      )}
                      {!readOnly && editing && (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={saveLabel}
                            onClick={() => commitEditing(row)}
                          >
                            <Check className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={cancelLabel}
                            onClick={cancelEditing}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                      {!readOnly && !editing && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={deleteLabel}
                          onClick={() => onDelete(row.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
