'use client';

import { useState, type ReactNode } from 'react';

import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Folder, GripVertical, Shapes } from 'lucide-react';

import { CreateCardTile } from '@/components/create-card-tile';
import { useTranslation } from '@/context/language-context';
import { groupScenesByFolder } from '@/lib/parties/scene-groups';
import { SCENE_LIMITS } from '@/lib/parties/scene-limits';
import { cn } from '@/lib/utils';

import { SceneCard, type GallerySceneView } from './scene-card';

type SceneFolderName = string | undefined;

// Колонок столько, сколько помещается при минимальной ширине карточки 16rem,
// как у compact-карточек на дашборде: фиксированная лестница на 1440 давала
// две огромные карточки вместо четырёх обычных, а плитка создания уезжала
// под сгиб.
const CARD_GRID =
  'grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(16rem,1fr))]';

function normalizeFolder(folder: string | undefined): SceneFolderName {
  return folder?.trim() || undefined;
}

/**
 * При перетаскивании карточки над папкой под курсором оказываются и карточка,
 * и секция-контейнер. Сначала отдаём приоритет карточке: иначе сцена
 * «прыгала» бы в конец папки вместо позиции под курсором. Пустая папка
 * остаётся доступной целью, потому что карточек в ней нет.
 */
const sceneAwareCollision: CollisionDetection = (args) => {
  const pointerHits = pointerWithin(args);
  const pool = pointerHits.length > 0 ? pointerHits : closestCenter(args);
  const sceneHit = pool.find((hit) => {
    const container = args.droppableContainers.find(
      (item) => item.id === hit.id,
    );
    return container?.data.current?.type === 'scene';
  });
  return sceneHit ? [sceneHit] : pool.slice(0, 1);
};

/**
 * ─── LANDMARK: SCENES GALLERY ──────────────────────────────────────────────
 * Витрина сцен — единственный режим вкладки: карточка на сцену, превью тем же
 * SVG-рендером, что и редактор, папки/счётчики/«на экране». У мастера карточка
 * несёт быстрые действия (карандаш и кружок активации), а перетаскивание за
 * ручку меняет порядок и переносит сцену между папками — как карточки столов
 * и персонажей на главной. Превью запрашивается лениво, когда карточка
 * появляется в кадре: у стола до 50 сцен, и грузить их все сразу незачем.
 * `audience` меняет только источник превью: у игрока нет доступа к
 * GM-эндпоинту сцены.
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
  onCreate,
  onReorder,
  onMoveScene,
}: {
  partyId: string;
  scenes: GallerySceneView[];
  activeSceneId: string | null;
  readOnly: boolean;
  /** Чьи превью грузить: у игрока отдельный allowlist-эндпоинт. */
  audience?: 'gm' | 'player';
  onOpen: (id: string) => void;
  onEdit?: (id: string) => void;
  onActivate?: (id: string) => void;
  onDelete?: (id: string) => void;
  /** Открыть диалог создания сцены; папка подставляется из группы плитки. */
  onCreate?: (folder?: string) => void;
  /** Новый порядок id после перетаскивания. */
  onReorder?: (ids: string[]) => void;
  /** Перетащили в другую папку: id, папка (undefined — без папки), перед кем. */
  onMoveScene?: (
    id: string,
    folder: SceneFolderName,
    beforeId?: string,
  ) => void;
}) {
  const { t } = useTranslation();
  const [activeId, setActiveId] = useState<string | null>(null);
  const groups = groupScenesByFolder(scenes);
  const canDrag = !readOnly && Boolean(onReorder || onMoveScene);
  const canManage =
    !readOnly && Boolean(onCreate || onEdit || onActivate || onDelete);
  const atLimit = scenes.length >= SCENE_LIMITS.scenesPerParty;

  // Порядок в витрине — порядок групп, а не сырой порядок файлов: папки
  // показываются подряд, и перестановка должна сохранять именно то, что
  // видит мастер.
  const orderedIds = groups.flatMap((group) =>
    group.scenes.map((scene) => scene.id),
  );
  const nameById = new Map(scenes.map((scene) => [scene.id, scene.name]));
  const folderById = new Map(
    scenes.map((scene) => [scene.id, normalizeFolder(scene.folder)]),
  );
  const activeScene =
    activeId === null
      ? null
      : (scenes.find((scene) => scene.id === activeId) ?? null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      t('common.reorderPicked', {
        name: nameById.get(String(active.id)) ?? '',
      }),
    onDragOver: ({ over }) =>
      t('common.reorderOver', {
        name: nameById.get(String(over?.id)) ?? '',
      }),
    onDragEnd: () => t('common.reorderDropped'),
    onDragCancel: () => t('common.reorderCancelled'),
  };

  const moveToFolderEnd = (id: string, folder: SceneFolderName) => {
    if (!onReorder) return;
    const ids = orderedIds.filter((sceneId) => sceneId !== id);
    let insertAt = ids.length;
    for (let index = ids.length - 1; index >= 0; index -= 1) {
      if (folderById.get(ids[index]) === folder) {
        insertAt = index + 1;
        break;
      }
    }
    ids.splice(insertAt, 0, id);
    onReorder(ids);
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveId(null);
    if (!over) return;
    const draggedId = String(active.id);
    const sourceFolder = folderById.get(draggedId);

    const overScene = scenes.find((scene) => scene.id === over.id);
    if (overScene) {
      const targetFolder = normalizeFolder(overScene.folder);
      if (targetFolder === sourceFolder) {
        const from = orderedIds.indexOf(draggedId);
        const to = orderedIds.indexOf(overScene.id);
        if (from >= 0 && to >= 0) onReorder?.(arrayMove(orderedIds, from, to));
      } else {
        onMoveScene?.(draggedId, targetFolder, overScene.id);
      }
      return;
    }

    const folder = over.data.current?.folder as SceneFolderName;
    if (over.data.current?.type !== 'folder') return;
    if (folder === sourceFolder) {
      moveToFolderEnd(draggedId, folder);
    } else {
      onMoveScene?.(draggedId, folder);
    }
  };

  const renderCreateTile = (folder?: string) =>
    onCreate ? (
      <CreateCardTile
        label={t('scenes.new')}
        description={t('scenes.createTileDesc')}
        testId="scene-create-tile"
        onClick={() => onCreate(folder)}
        disabled={atLimit}
        title={
          atLimit
            ? t('scenes.limitReached', {
                limit: SCENE_LIMITS.scenesPerParty,
              })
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
          {canManage ? renderCreateTile() : null}
        </div>
      </div>
    );
  }

  const content = (
    <div className="space-y-6" data-testid="scenes-gallery">
      {groups.map((group, index) => (
        <SceneFolder
          key={group.folder ?? '__none'}
          folder={group.folder}
          items={group.scenes.map((scene) => scene.id)}
          canDrag={canDrag}
          trailing={
            canManage && index === groups.length - 1
              ? renderCreateTile(group.folder)
              : null
          }
        >
          {group.scenes.map((scene) => (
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
              onActivate={onActivate ? () => onActivate(scene.id) : undefined}
              onDelete={onDelete ? () => onDelete(scene.id) : undefined}
            />
          ))}
        </SceneFolder>
      ))}
    </div>
  );

  if (!canDrag) return content;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={sceneAwareCollision}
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
            {normalizeFolder(activeScene.folder) ? (
              <span className="text-muted-foreground ml-auto truncate text-[11px]">
                {activeScene.folder?.trim()}
              </span>
            ) : null}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function SceneFolder({
  folder,
  items,
  canDrag,
  trailing,
  children,
}: {
  folder: SceneFolderName;
  items: string[];
  canDrag: boolean;
  /** Плитка создания в конце последней папки — как на дашборде. */
  trailing?: ReactNode;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `scene-folder:${folder ?? '__none'}`,
    data: { type: 'folder', folder },
    disabled: !canDrag,
  });

  return (
    <section
      ref={setNodeRef}
      data-testid="scene-folder"
      data-folder={folder ?? ''}
      className={cn(
        'rounded-xl transition-colors',
        isOver && 'bg-primary/5 ring-primary/30 ring-2',
      )}
    >
      {folder ? (
        <h3 className="text-muted-foreground mb-2 flex items-center gap-1.5 px-1 text-xs font-semibold tracking-wide uppercase">
          <Folder className="h-3.5 w-3.5" aria-hidden />
          {folder}
        </h3>
      ) : null}
      <SortableContext items={items} strategy={rectSortingStrategy}>
        <div className={CARD_GRID}>
          {children}
          {trailing}
        </div>
      </SortableContext>
    </section>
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
