'use client';

import type { ReactNode } from 'react';

import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  MoreHorizontal,
  Pencil,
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
import type { PartyLocationRecord } from '@/lib/parties/shared';
import {
  SCENE_PALETTE,
  type PlayerLocationSummaryView,
  type SceneSummaryView,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

import { backgroundLabel, gridCellLabel } from './layout-labels';
import { LocationMap } from './location-map';
import { fitCanvasRect } from './location-map-geometry';
import { PlayerLocationMapPreview } from './player-location-preview';

/**
 * ─── LANDMARK: LOCATION CARD ──────────────────────────────────────────────
 * Один шаблон карточки локации для мастера и игрока (D96): превью 16:10,
 * название, счётчики и кнопка «Открыть локацию»; у мастера поверх превью —
 * меню действий (правка/порядок/удаление), у игрока его нет. Разный доступ
 * и функционал выражаются пропсами, а не второй вёрсткой: мастер получает
 * `LocationMap` с токенами и переходами, игрок — `PlayerLocationMapPreview`
 * из allowlist-эндпоинта (композит без токенов/порталов, пустая локация — с
 * тем же пустым состоянием). Клик по карте открывает полноэкранный просмотр,
 * «Открыть локацию» — обзор (у мастера) или просмотр (у игрока).
 *
 * Превью фиксировано 16:10, а холст (48×32 или 72×48, то есть 3:2)
 * вписывается в него по высоте и центрируется: карточки локаций, сцен и
 * создания в одной сетке одной высоты и не «прыгают».
 * Активная сцена локации отмечена только на самой карте (кольцо плитки и
 * `aria-current`): отдельного бейджа «В эфире» на карточке нет, статус стола
 * показывает один индикатор в строке счётчика библиотеки.
 */
export type LocationCardAudience = 'gm' | 'player';

/**
 * Что нужно карточке от локации: мастер присылает запись с размещениями
 * сцен, игрок — allowlist-сводку (`sceneCount`, без сцен и токенов).
 */
export type LocationCardLocation =
  PartyLocationRecord | PlayerLocationSummaryView;
export function LocationCard({
  partyId,
  location,
  audience = 'gm',
  scenes = [],
  activeSceneId = null,
  canManage = false,
  dragHandle,
  onPreview,
  onOpen,
  onEdit,
  onMoveUp,
  onMoveDown,
  canMoveUp = false,
  canMoveDown = false,
  onDelete,
}: {
  partyId: string;
  location: LocationCardLocation;
  /** Мастер (`gm`, по умолчанию) или игрок (`player`, read-only шаблон). */
  audience?: LocationCardAudience;
  /** Все сцены стола: по ним собирается карта мастера. */
  scenes?: readonly SceneSummaryView[];
  activeSceneId?: string | null;
  /** Показывать меню действий (GM на десктопе и планшете). */
  canManage?: boolean;
  dragHandle?: ReactNode;
  /** Клик по картинке: полноэкранный read-only просмотр локации. */
  onPreview: () => void;
  /** Кнопка «Открыть локацию»: обзор/редактор (GM) или просмотр (игрок). */
  onOpen: () => void;
  onEdit?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const { cols, rows } = location;
  const playerView = audience === 'player';
  const gmLocation = !playerView && 'scenes' in location ? location : null;
  const sceneCount = playerView
    ? (location as PlayerLocationSummaryView).sceneCount
    : (gmLocation?.scenes.length ?? 0);
  // У игрока нет GM-действий: даже если пропсы переданы, меню не рисуется.
  const showMenu = canManage && !playerView;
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
      data-testid={playerView ? 'player-location-card' : 'location-card'}
      data-location-id={location.id}
      data-audience={audience}
      className="group border-border bg-card hover:border-foreground/20 flex min-w-0 flex-col overflow-hidden rounded-xl border transition-shadow hover:shadow-md"
    >
      <div
        className="relative aspect-[16/10] w-full overflow-hidden"
        style={{ backgroundColor: previewBackground }}
      >
        <div className="absolute inset-0 flex items-center justify-center">
          {playerView ? (
            <PlayerLocationMapPreview
              partyId={partyId}
              location={location as PlayerLocationSummaryView}
            />
          ) : gmLocation ? (
            <LocationMap
              partyId={partyId}
              location={gmLocation}
              scenes={scenes}
              activeSceneId={activeSceneId}
              interactive={false}
              className={cn(
                'border-border/60 max-h-full max-w-full rounded-none',
                fillWidth ? 'h-auto w-full' : 'h-full w-auto',
              )}
            />
          ) : null}
        </div>
        {/* Прозрачная кнопка поверх карты: клик открывает полноэкранный
            просмотр локации, а SVG-превью не попадает под `[&_svg]` контрола
            кита. Обзор остаётся за кнопкой «Открыть локацию» ниже. */}
        <Button
          type="button"
          variant="ghost"
          onClick={onPreview}
          aria-label={t('scenes.previewLocationNamed', { name: location.name })}
          data-testid={
            playerView ? 'player-location-preview' : 'location-preview'
          }
          data-location-id={location.id}
          className="absolute inset-0 z-10 block! h-full! w-full! rounded-none! bg-transparent! p-0! hover:bg-transparent! focus-visible:ring-2 focus-visible:ring-inset"
        />
        {dragHandle ? (
          <div className="absolute top-2 left-2 z-20">{dragHandle}</div>
        ) : null}

        {showMenu ? (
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
                {onEdit ? (
                  <DropdownMenuItem
                    onClick={onEdit}
                    data-testid="location-edit"
                  >
                    <Pencil className="h-4 w-4" aria-hidden />
                    {t('scenes.editLocation')}
                  </DropdownMenuItem>
                ) : null}
                {onMoveUp ? (
                  <DropdownMenuItem
                    disabled={!canMoveUp}
                    onClick={onMoveUp}
                    data-testid="location-move-up"
                  >
                    <ArrowUp className="h-4 w-4" aria-hidden />
                    {t('scenes.locationOrderUp')}
                  </DropdownMenuItem>
                ) : null}
                {onMoveDown ? (
                  <DropdownMenuItem
                    disabled={!canMoveDown}
                    onClick={onMoveDown}
                    data-testid="location-move-down"
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden />
                    {t('scenes.locationOrderDown')}
                  </DropdownMenuItem>
                ) : null}
                {onDelete ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={onDelete}
                      data-testid="location-delete"
                      className="text-destructive-soft-foreground"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                      {t('scenes.deleteLocation')}
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2 p-3">
        <div className="min-w-0">
          <h4 className="truncate text-sm font-semibold">{location.name}</h4>
          <p
            className="text-muted-foreground text-11px mt-0.5"
            data-testid="location-meta"
          >
            {t('scenes.locationMeta', {
              scenes: sceneCount,
              cols,
              rows,
            })}
          </p>
          <p className="text-muted-foreground text-11px">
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
          data-testid={
            playerView ? 'player-location-open' : 'location-open-button'
          }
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
