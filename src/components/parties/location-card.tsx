'use client';

import type { ReactNode } from 'react';

import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  MonitorPlay,
  MoreHorizontal,
  Pencil,
  Trash2,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTranslation } from '@/context/language-context';
import type { PartyLocationRecord } from '@/lib/parties/shared';
import { SCENE_PALETTE, type SceneSummaryView } from '@/lib/scene';
import { cn } from '@/lib/utils';

import { backgroundLabel, gridCellLabel } from './layout-labels';
import { LocationMap } from './location-map';
import { fitCanvasRect } from './location-map-geometry';

/**
 * ─── LANDMARK: LOCATION CARD ──────────────────────────────────────────────
 * Карточка локации в библиотеке: композитная карта на фиксированном холсте,
 * счётчики, полноэкранный просмотр по клику на карту и переход в обзор
 * отдельной кнопкой. Превью фиксировано 16:10, а холст (48×32 или 72×48, то
 * есть 3:2) вписывается в него по высоте и центрируется: карточки локаций,
 * сцен и создания в одной сетке одной высоты и не «прыгают».
 * Активная сцена локации помечена так же, как на карте: мастер видит, что
 * уйдёт на ТВ, не открывая обзор.
 */
export function LocationCard({
  partyId,
  location,
  scenes,
  activeSceneId,
  canManage,
  dragHandle,
  onPreview,
  onOpen,
  onEdit,
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
  onDelete,
}: {
  partyId: string;
  location: PartyLocationRecord;
  /** Все сцены стола: по ним собирается карта и подпись размеров. */
  scenes: readonly SceneSummaryView[];
  activeSceneId: string | null;
  /** Показывать меню действий (GM на десктопе и планшете). */
  canManage: boolean;
  dragHandle?: ReactNode;
  /** Клик по картинке: полноэкранный read-only просмотр локации. */
  onPreview: () => void;
  /** Кнопка «Открыть локацию»: переход в обзор/редактор. */
  onOpen: () => void;
  onEdit: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const { cols, rows } = location;
  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
  const activeHere =
    activeSceneId === null
      ? null
      : (location.scenes
          .map((placement) => sceneById.get(placement.sceneId))
          .find((scene) => scene?.id === activeSceneId) ?? null);
  // Холст шире 16:10 (нестандартный размер) вписываем по ширине, обычные
  // 48×32 и 72×48 — по высоте; направление выбирается по чистому расчёту fit.
  const fitBox = fitCanvasRect(
    { cols: location.cols, rows: location.rows },
    { width: 16, height: 10 },
  );
  const fillWidth = fitBox.x < 0.001;
  const previewBackground =
    location.background === 'paper'
      ? SCENE_PALETTE.paperBase
      : location.background === 'none'
        ? undefined
        : SCENE_PALETTE.mapBase;

  return (
    <article
      data-testid="location-card"
      data-location-id={location.id}
      className="group border-border bg-card hover:border-foreground/20 flex min-w-0 flex-col overflow-hidden rounded-xl border transition-shadow hover:shadow-md"
    >
      <div
        className="relative aspect-[16/10] w-full overflow-hidden"
        style={{ backgroundColor: previewBackground }}
      >
        <div className="absolute inset-0 flex items-center justify-center">
          <LocationMap
            partyId={partyId}
            location={location}
            scenes={scenes}
            activeSceneId={activeSceneId}
            interactive={false}
            className={cn(
              'border-border/60 max-h-full max-w-full rounded-none',
              fillWidth ? 'h-auto w-full' : 'h-full w-auto',
            )}
          />
        </div>
        {/* Прозрачная кнопка поверх карты: клик открывает полноэкранный
            просмотр локации, а SVG-превью не попадает под `[&_svg]` контрола
            кита. Обзор остаётся за кнопкой «Открыть локацию» ниже. */}
        <Button
          type="button"
          variant="ghost"
          onClick={onPreview}
          aria-label={t('scenes.previewLocationNamed', { name: location.name })}
          data-testid="location-preview"
          data-location-id={location.id}
          className="absolute inset-0 z-10 block! h-full! w-full! rounded-none! bg-transparent! p-0! hover:bg-transparent! focus-visible:ring-2 focus-visible:ring-inset"
        />
        {activeHere ? (
          <Badge
            variant="success"
            data-testid="location-on-tv"
            className="pointer-events-none absolute bottom-2 left-2 z-10 max-w-[calc(100%-1rem)] gap-1 shadow-sm"
          >
            <MonitorPlay className="h-3 w-3 shrink-0" aria-hidden />
            <span className="truncate">
              {t('scenes.onTvScene', { name: activeHere.name })}
            </span>
          </Badge>
        ) : null}

        {dragHandle ? (
          <div className="absolute top-2 left-2 z-20">{dragHandle}</div>
        ) : null}

        {canManage ? (
          <div className="absolute top-2 right-2 z-20">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-md"
                  className="rounded-full bg-black/55 text-white shadow-sm hover:bg-black/70 hover:text-white"
                  aria-label={t('scenes.locationActions')}
                  title={t('scenes.locationActions')}
                  data-testid="location-menu"
                >
                  <MoreHorizontal className="h-4 w-4" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={onEdit} data-testid="location-edit">
                  <Pencil className="h-4 w-4" aria-hidden />
                  {t('scenes.editLocation')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!canMoveUp}
                  onClick={onMoveUp}
                  data-testid="location-move-up"
                >
                  <ArrowUp className="h-4 w-4" aria-hidden />
                  {t('scenes.locationOrderUp')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!canMoveDown}
                  onClick={onMoveDown}
                  data-testid="location-move-down"
                >
                  <ArrowDown className="h-4 w-4" aria-hidden />
                  {t('scenes.locationOrderDown')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={onDelete}
                  data-testid="location-delete"
                  className="text-destructive-soft-foreground"
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                  {t('scenes.deleteLocation')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2 p-3">
        <div className="min-w-0">
          <h4 className="truncate text-sm font-semibold">{location.name}</h4>
          <p
            className="text-muted-foreground mt-0.5 text-[11px]"
            data-testid="location-meta"
          >
            {t('scenes.locationMeta', {
              scenes: location.scenes.length,
              cols,
              rows,
            })}
          </p>
          <p className="text-muted-foreground text-[11px]">
            {gridCellLabel(location.grid, t)} ·{' '}
            {backgroundLabel(location.background, t)}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-auto w-full text-xs"
          onClick={onOpen}
          data-testid="location-open-button"
          data-location-id={location.id}
        >
          {t('scenes.openLocation')}
        </Button>
      </div>
    </article>
  );
}

/** Карточка локации с ручкой перетаскивания (GM): ручка живёт в сетке, как у сцен. */
export function SortableLocationCard({
  location,
  dragLabel,
  dragTitle,
  ...rest
}: Parameters<typeof LocationCard>[0] & {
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
  } = useSortable({ id: location.id });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: isDragging ? undefined : CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.4 : undefined,
        zIndex: isDragging ? 20 : undefined,
      }}
      className="relative min-w-0"
    >
      <LocationCard
        {...rest}
        location={location}
        dragHandle={
          <Button
            ref={setActivatorNodeRef}
            type="button"
            variant="ghost"
            size="icon-md"
            {...attributes}
            {...listeners}
            aria-label={dragLabel}
            title={dragTitle}
            data-testid="location-drag-handle"
            className="text-muted-foreground/80 rounded-full bg-black/55 text-white shadow-sm hover:bg-black/70 hover:text-white focus-visible:opacity-100 focus-visible:ring-inset max-sm:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
          >
            <GripVertical className="h-4 w-4" aria-hidden />
          </Button>
        }
      />
    </div>
  );
}
