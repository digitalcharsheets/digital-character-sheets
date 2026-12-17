'use client';

import * as React from 'react';

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical } from 'lucide-react';

import { TableRow } from '@/components/ui/table';
import { useCharacterContext } from '@/context/character-context';
import { useTranslation } from '@/context/language-context';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: SORTABLE SHEET ROWS ────────────────────────────────────────
 * Перестановка строк внутри листа (навыки, таланты, инвентарь, журнал).
 *
 * Почему не компонент на каждый список: таблицы и списки редакций свёрстаны
 * по-разному (`tr`, `li`, секция аккордеона), а сенсоры, клавиатура и анонсы
 * одинаковы. Поэтому здесь только обвязка dnd-kit, а разметку строки даёт
 * сама секция через render-prop с готовой ручкой.
 *
 * Ручка, как у карточек персонажей: тянем за неё, а не за строку, иначе
 * выделение текста и клики по полям превращаются в drag. Ручка появляется
 * только в режиме правки листа: в просмотре строки статичны, иначе на
 * телефоне левша задевает ручку краем ладони и случайно переставляет строки.
 * Модальные редакторы (журнал заданий) живут вне общего `editMode` и
 * оборачивают список в хостовый `SortableDragScope`, чтобы сохранить свою
 * перестановку: плагинам этот override недоступен.
 */

type SortableAttributes = ReturnType<typeof useSortable>['attributes'];
type SortableListeners = ReturnType<typeof useSortable>['listeners'];
type ActivatorRef = ReturnType<typeof useSortable>['setActivatorNodeRef'];
type Transform = ReturnType<typeof useSortable>['transform'];
type Transition = ReturnType<typeof useSortable>['transition'];

/**
 * Хостовый override для модальных редакторов вроде журнала заданий: они
 * живут вне общего `editMode`, но остаются редакторами и сохраняют ручки.
 * Через `@/games/plugin-host` не экспортируется — плагинам недоступен.
 */
const SortableDragScopeContext = React.createContext(false);

export function SortableDragScope({ children }: { children: React.ReactNode }) {
  return (
    <SortableDragScopeContext.Provider value={true}>
      {children}
    </SortableDragScopeContext.Provider>
  );
}

function rowStyle(
  transform: Transform,
  transition: Transition,
  isDragging: boolean,
): React.CSSProperties {
  return {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : undefined,
    zIndex: isDragging ? 5 : undefined,
    position: isDragging ? 'relative' : undefined,
  };
}

/** Кнопка-ручка: единственный activator, за который начинается перетаскивание. */
function DragHandle({
  label,
  attributes,
  listeners,
  setActivatorNodeRef,
}: {
  label: string;
  attributes: SortableAttributes;
  listeners: SortableListeners;
  setActivatorNodeRef: ActivatorRef;
}) {
  const { t } = useTranslation();
  // Имя строки само по себе не говорит, что кнопка перетаскивает: у пустого
  // состояния подпись была просто «Name» — как у соседнего текстового поля.
  const handleLabel = t('common.reorderNamed', { name: label });
  return (
    <button
      ref={setActivatorNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      aria-label={handleLabel}
      title={handleLabel}
      data-testid="reorder-handle"
      // `touch-none` обязателен: иначе на телефоне drag начинается вместе со
      // скроллом страницы. На телефоне цель не меньше 32 px (§9 AGENTS).
      // Ручка всегда видна в своей узкой ячейке, но без рамки: обводка
      // читалась как лишняя «коробочка» вокруг точек. Фон появляется только
      // на наведении/фокусе.
      className="text-muted-foreground/70 hover:bg-muted hover:text-foreground focus-visible:ring-ring flex h-6 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none active:cursor-grabbing max-sm:h-8 max-sm:w-8"
    >
      <GripVertical aria-hidden className="h-4 w-4" />
    </button>
  );
}

export interface SortableRowsProps {
  /** Порядок строк в списке: индексы в `onReorder` считаются по нему. */
  ids: readonly string[];
  /** Подписи для анонсов скринридера (id → имя строки). */
  labelById: Readonly<Record<string, string | undefined>>;
  onReorder: (from: number, to: number) => void;
  /**
   * id пустых мест-«контейнеров» внутри того же списка. У пустой группы нет
   * ни одной строки, поэтому бросить в неё некуда: dnd-kit ищет цель только
   * среди зарегистрированных droppable. Такая зона регистрируется отдельно и
   * приносит свой id в `onDropOnZone` вместо индекса строки.
   */
  dropZoneIds?: readonly string[];
  onDropOnZone?: (activeId: string, zoneId: string) => void;
  children: React.ReactNode;
  /**
   * Раскладка списка: `vertical` — одна колонка, `grid` — несколько колонок.
   * Нужна потому, что dnd-kit считает пересечения по-разному: вертикальная
   * стратегия на сетке даёт «прыжки» и неверные цели.
   */
  layout?: 'vertical' | 'grid';
}

/**
 * Общая обвязка списка: сенсоры, клавиатура и анонсы. Порог 8 px не даёт
 * случайному клику превратиться в перестановку.
 */
export function SortableRows({
  ids,
  labelById,
  onReorder,
  dropZoneIds,
  onDropOnZone,
  children,
  layout = 'vertical',
}: SortableRowsProps) {
  const { t } = useTranslation();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      t('common.reorderPicked', {
        name: labelById[String(active.id)] ?? '',
      }),
    onDragOver: ({ over }) =>
      t('common.reorderOver', { name: labelById[String(over?.id)] ?? '' }),
    onDragEnd: () => t('common.reorderDropped'),
    onDragCancel: () => t('common.reorderCancelled'),
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const overId = String(over.id);
    if (dropZoneIds?.includes(overId)) {
      onDropOnZone?.(String(active.id), overId);
      return;
    }
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(overId);
    if (from < 0 || to < 0) return;
    onReorder(from, to);
  };

  const items = React.useMemo(() => [...ids], [ids]);

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable: t('common.reorderHint'),
        },
      }}
    >
      <SortableContext
        items={items}
        strategy={
          layout === 'grid' ? rectSortingStrategy : verticalListSortingStrategy
        }
      >
        {children}
      </SortableContext>
    </DndContext>
  );
}

/**
 * Пустое место группы как цель броска.
 *
 * Пока в группе нет ни одной строки, dnd-kit не видит в ней droppable, и
 * перетащить туда карточку нельзя. Зона объявляет контейнер явно; подсветка
 * `isOver` подсказывает, что сюда можно отпустить. Разметку содержимого
 * (рамка, текст пустого состояния) задаёт секция.
 */
export function SortableDropZone({
  id,
  className,
  children,
}: {
  id: string;
  className?: string;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });

  return (
    <div
      ref={setNodeRef}
      data-testid="drop-zone"
      data-drop-zone-id={id}
      className={cn(
        'text-muted-foreground rounded-lg border border-dashed p-3 text-center text-xs italic transition-colors',
        isOver && 'border-primary bg-primary/5 text-foreground',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Строка таблицы: `<tr>` с обработчиками drag и ручкой в render-prop. */
export function SortableRow({
  id,
  label,
  className,
  children,
}: {
  id: string;
  label: string;
  className?: string;
  children: (handle: React.ReactNode) => React.ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });
  const { readOnly, editMode } = useCharacterContext();
  const dragScope = React.useContext(SortableDragScopeContext);
  // В гостевой ссылке порядок менять некому; в просмотре — не хотим
  // случайных перестановок, поэтому ручки нет вовсе.
  const showHandle = !readOnly && (editMode || dragScope);

  return (
    <TableRow
      ref={setNodeRef}
      style={rowStyle(transform, transition, isDragging)}
      data-sortable-id={id}
      className={cn('group', className)}
    >
      {children(
        showHandle ? (
          <DragHandle
            label={label}
            attributes={attributes}
            listeners={listeners}
            setActivatorNodeRef={setActivatorNodeRef}
          />
        ) : null,
      )}
    </TableRow>
  );
}

/** Элемент списка или блок: `li`/`div` с ручкой в render-prop. */
export function SortableItem({
  id,
  label,
  as = 'div',
  className,
  children,
}: {
  id: string;
  label: string;
  as?: 'div' | 'li';
  className?: string;
  children: (handle: React.ReactNode) => React.ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });
  const { readOnly, editMode } = useCharacterContext();
  const dragScope = React.useContext(SortableDragScopeContext);
  const showHandle = !readOnly && (editMode || dragScope);

  return React.createElement(
    as,
    {
      ref: setNodeRef,
      style: rowStyle(transform, transition, isDragging),
      'data-sortable-id': id,
      className: cn('group', className),
    },
    children(
      showHandle ? (
        <DragHandle
          label={label}
          attributes={attributes}
          listeners={listeners}
          setActivatorNodeRef={setActivatorNodeRef}
        />
      ) : null,
    ),
  );
}
