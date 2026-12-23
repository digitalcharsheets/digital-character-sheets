'use client';

import { useState } from 'react';

import {
  closestCenter,
  DndContext,
  DragOverlay,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Shapes } from 'lucide-react';

import { CreateCardTile } from '@/components/create-card-tile';
import { useTranslation } from '@/context/language-context';
import { SCENE_LIMITS } from '@/lib/scene';

import { buildReorderAnnouncements } from './reorder-announcements';
import { SceneCard, type GallerySceneView } from './scene-card';
import { useReorderSensors } from './use-reorder-sensors';

// Колонок столько, сколько помещается при минимальной ширине карточки 16rem,
// как у compact-карточек на дашборде: фиксированная лестница на 1440 давала
// две огромные карточки вместо четырёх обычных, а плитка создания уезжала
// под сгиб.
const CARD_GRID =
  'grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(16rem,1fr))]';

/**
 * ─── LANDMARK: SCENES GALLERY ──────────────────────────────────────────────
 * Плоская витрина сцен: карточка на сцену, превью тем же SVG-рендером, что и
 * редактор, счётчики и «на экране». У мастера карточка несёт быстрые действия
 * (карандаш и кружок активации), а перетаскивание за ручку меняет порядок.
 * Группировка по главам/локациям живёт в библиотеке мастера; игрок видит
 * плоский список видимых сцен, поэтому папок здесь нет. Превью запрашивается
 * лениво, когда карточка появляется в кадре: у стола до 200 сцен, и грузить
 * их все сразу незачем. `audience` меняет только источник превью: у игрока
 * нет доступа к GM-эндпоинту сцены.
 */
export function ScenesGallery({
  partyId,
  scenes,
  activeSceneId,
  readOnly,
  audience = 'gm',
  onOpen,
  onEdit,
  onActivate,
  onDelete,
  onMove,
  totalScenes,
  onCreate,
  onReorder,
}: {
  partyId: string;
  scenes: GallerySceneView[];
  activeSceneId: string | null;
  readOnly: boolean;
  /** Чьи превью грузить: у игрока отдельный allowlist-эндпоинт. */
  audience?: 'gm' | 'player';
  onOpen: (id: string) => void;
  onEdit?: (id: string) => void;
  /** Клик по кружку активации: `nextActive` — включить или снять с эфира. */
  onActivate?: (id: string, nextActive: boolean) => void;
  onDelete?: (id: string) => void;
  /** Открыть выбор главы/локации для переноса сцены. */
  onMove?: (id: string) => void;
  /** Всего сцен на столе: лимит считается по столу, а не по разделу. */
  totalScenes?: number;
  /** Открыть диалог создания сцены. */
  onCreate?: () => void;
  /** Новый порядок id после перетаскивания. */
  onReorder?: (ids: string[]) => void;
}) {
  const { t } = useTranslation();
  const [activeId, setActiveId] = useState<string | null>(null);
  const canDrag = !readOnly && Boolean(onReorder);
  const canManage =
    !readOnly &&
    Boolean(onCreate || onEdit || onActivate || onMove || onDelete);
  const atLimit = (totalScenes ?? scenes.length) >= SCENE_LIMITS.scenesPerParty;
  const orderedIds = scenes.map((scene) => scene.id);
  const nameById = new Map(scenes.map((scene) => [scene.id, scene.name]));
  const activeScene =
    activeId === null
      ? null
      : (scenes.find((scene) => scene.id === activeId) ?? null);

  const sensors = useReorderSensors();
  const announcements = buildReorderAnnouncements(t, nameById);

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveId(null);
    if (!over || !onReorder) return;
    const from = orderedIds.indexOf(String(active.id));
    const to = orderedIds.indexOf(String(over.id));
    if (from >= 0 && to >= 0 && from !== to) {
      onReorder(arrayMove(orderedIds, from, to));
    }
  };

  const createTile = onCreate ? (
    <CreateCardTile
      label={t('scenes.new')}
      description={t('scenes.createTileDesc')}
      testId="scene-create-tile"
      onClick={onCreate}
      disabled={atLimit}
      title={
        atLimit
          ? t('scenes.limitReached', { limit: SCENE_LIMITS.scenesPerParty })
          : undefined
      }
    />
  ) : null;

  if (scenes.length === 0) {
    return (
      <div data-testid="scenes-gallery">
        <div className={CARD_GRID}>
          <div
            className="border-border flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center"
            data-testid="scenes-gallery-empty"
          >
            <Shapes className="text-muted-foreground h-8 w-8" aria-hidden />
            <p className="font-medium">{t('scenes.empty')}</p>
            <p className="text-muted-foreground text-sm">
              {t('scenes.emptyHint')}
            </p>
          </div>
          {canManage ? createTile : null}
        </div>
      </div>
    );
  }

  const content = (
    <div data-testid="scenes-gallery">
      <SortableContext items={orderedIds} strategy={rectSortingStrategy}>
        <div className={CARD_GRID}>
          {scenes.map((scene) => (
            <SortableScene
              key={scene.id}
              partyId={partyId}
              scene={scene}
              active={scene.id === activeSceneId}
              readOnly={readOnly}
              canManage={canManage}
              canDrag={canDrag}
              audience={audience}
              onOpen={() => onOpen(scene.id)}
              onEdit={onEdit ? () => onEdit(scene.id) : undefined}
              onActivate={
                onActivate
                  ? () => onActivate(scene.id, scene.id !== activeSceneId)
                  : undefined
              }
              onMove={onMove ? () => onMove(scene.id) : undefined}
              onDelete={onDelete ? () => onDelete(scene.id) : undefined}
            />
          ))}
          {canManage ? createTile : null}
        </div>
      </SortableContext>
    </div>
  );

  if (!canDrag) return content;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={({ active }: DragStartEvent) =>
        setActiveId(String(active.id))
      }
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveId(null)}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: t('common.reorderHint') },
      }}
    >
      {content}
      <DragOverlay>
        {activeScene ? (
          <div className="border-border bg-card flex max-w-64 items-center gap-2 rounded-lg border p-2 shadow-xl">
            <GripVertical
              className="text-muted-foreground h-4 w-4 shrink-0"
              aria-hidden
            />
            <span className="truncate text-sm font-semibold">
              {activeScene.name}
            </span>
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function SortableScene({
  partyId,
  scene,
  active,
  readOnly,
  canManage,
  canDrag,
  audience,
  onOpen,
  onEdit,
  onActivate,
  onMove,
  onDelete,
}: {
  partyId: string;
  scene: GallerySceneView;
  active: boolean;
  readOnly: boolean;
  canManage: boolean;
  canDrag: boolean;
  audience: 'gm' | 'player';
  onOpen: () => void;
  onEdit?: () => void;
  onActivate?: () => void;
  onMove?: () => void;
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: scene.id });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: isDragging ? undefined : CSS.Transform.toString(transform),
        transition,
        zIndex: isDragging ? 20 : undefined,
        opacity: isDragging ? 0.35 : undefined,
      }}
      className="relative min-w-0"
    >
      <SceneCard
        partyId={partyId}
        scene={scene}
        active={active}
        readOnly={readOnly}
        audience={audience}
        onOpen={onOpen}
        onEdit={canManage ? onEdit : undefined}
        onActivate={canManage ? onActivate : undefined}
        onMove={canManage ? onMove : undefined}
        onDelete={canManage ? onDelete : undefined}
        dragHandle={
          canDrag ? (
            <button
              ref={setActivatorNodeRef}
              type="button"
              {...attributes}
              {...listeners}
              aria-label={t('common.reorderNamed', { name: scene.name })}
              title={t('common.reorder')}
              data-testid="scene-drag-handle"
              // `touch-none` обязателен: иначе на телефоне драг начинается
              // вместе со скроллом страницы.
              className="text-muted-foreground/80 focus-visible:ring-ring flex h-8 w-8 cursor-grab touch-none items-center justify-center rounded-md bg-black/55 text-white shadow-sm transition-opacity hover:bg-black/70 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset active:cursor-grabbing max-sm:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
            >
              <GripVertical aria-hidden className="h-4 w-4" />
            </button>
          ) : undefined
        }
      />
    </div>
  );
}
