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
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { SCENE_LIMITS } from '@/lib/scene';

import {
  GALLERY_DRAG_HANDLE,
  GALLERY_GRID,
  GalleryEmpty,
} from './gallery-card';
import { buildReorderAnnouncements } from './reorder-announcements';
import { SceneCard, type GallerySceneView } from './scene-card';
import { useReorderSensors } from './use-reorder-sensors';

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
        <div className={GALLERY_GRID}>
          <GalleryEmpty
            icon={
              <Shapes className="text-muted-foreground h-8 w-8" aria-hidden />
            }
            title={t('scenes.empty')}
            hint={t('scenes.emptyHint')}
            testId="scenes-gallery-empty"
          />
          {canManage ? createTile : null}
        </div>
      </div>
    );
  }

  const content = (
    <div data-testid="scenes-gallery">
      <SortableContext items={orderedIds} strategy={rectSortingStrategy}>
        <div className={GALLERY_GRID}>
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
            <Button
              ref={setActivatorNodeRef}
              type="button"
              variant="ghost"
              size="icon-md"
              {...attributes}
              {...listeners}
              aria-label={t('common.reorderNamed', { name: scene.name })}
              title={t('common.reorder')}
              data-testid="scene-drag-handle"
              // `touch-none` обязателен: иначе на телефоне драг начинается
              // вместе со скроллом страницы.
              className={GALLERY_DRAG_HANDLE}
            >
              <GripVertical aria-hidden className="h-4 w-4" />
            </Button>
          ) : undefined
        }
      />
    </div>
  );
}
