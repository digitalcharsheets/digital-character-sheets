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

import {
  GALLERY_ACTION_BUTTON,
  GALLERY_DRAG_HANDLE,
  GalleryCard,
} from './gallery-card';
import { cardGeometryLabel } from './layout-labels';
import { LocationMap } from './location-map';
import { fitCanvasRect } from './location-map-geometry';
import { PlayerLocationMapPreview } from './player-location-preview';

/**
 * ─── LANDMARK: LOCATION CARD ──────────────────────────────────────────────
 * Один шаблон карточки локации для мастера и игрока: превью 16:10, название,
 * две мета-строки и кнопка «Открыть»; у мастера поверх превью — правка и
 * меню (порядок/удаление), у игрока их нет. Разный доступ и функционал
 * выражаются пропсами, а не второй вёрсткой: мастер получает `LocationMap`
 * с токенами и переходами, игрок — `PlayerLocationMapPreview` из
 * allowlist-эндпоинта (композит без токенов/порталов, пустая локация — с
 * тем же пустым состоянием). Клик по карте открывает полноэкранный просмотр,
 * «Открыть» — обзор (у мастера) или просмотр (у игрока).
 *
 * Каркас — общий `GalleryCard`, поэтому превью, градиент, drag-хендл,
 * раскладка действий и мета-строки совпадают с карточкой одиночной сцены.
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
  /** Показывать действия мастера (GM на десктопе и планшете). */
  canManage?: boolean;
  dragHandle?: ReactNode;
  /** Клик по картинке: полноэкранный read-only просмотр локации. */
  onPreview: () => void;
  /** Кнопка «Открыть»: обзор/редактор (GM) или просмотр (игрок). */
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
  // У игрока нет GM-действий: даже если пропсы переданы, правка и меню не рисуются.
  const showActions = canManage && !playerView;
  const showEdit = showActions && Boolean(onEdit);
  const showMenu = showActions && Boolean(onMoveUp || onMoveDown || onDelete);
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

  const actions =
    showEdit || showMenu ? (
      <>
        {showEdit ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-md"
            className={GALLERY_ACTION_BUTTON}
            onClick={onEdit}
            aria-label={t('scenes.editLocationNamed', { name: location.name })}
            title={t('scenes.editLocationNamed', { name: location.name })}
            data-testid="location-edit"
          >
            <Pencil className="h-4 w-4" aria-hidden />
          </Button>
        ) : null}
        {showMenu ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-md"
                className={GALLERY_ACTION_BUTTON}
                aria-label={t('scenes.locationActions')}
                title={t('scenes.locationActions')}
                data-testid="location-menu"
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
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
        ) : null}
      </>
    ) : undefined;

  const preview = (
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
  );

  return (
    <GalleryCard
      data-testid={playerView ? 'player-location-card' : 'location-card'}
      data-location-id={location.id}
      data-audience={audience}
      preview={preview}
      previewBackground={previewBackground}
      previewLabel={t('scenes.previewLocationNamed', {
        name: location.name,
      })}
      previewTestId={
        playerView ? 'player-location-preview' : 'location-preview'
      }
      onPreview={onPreview}
      dragHandle={dragHandle}
      actions={actions}
      title={location.name}
      counts={t('scenes.locationSceneCount', { scenes: sceneCount })}
      geometry={cardGeometryLabel(
        {
          cols,
          rows,
          grid: location.grid,
          background: location.background,
        },
        t,
      )}
      metaTestId="location-meta"
      openLabel={t('scenes.open')}
      openAriaLabel={t('scenes.openLocationNamed', { name: location.name })}
      openTestId={playerView ? 'player-location-open' : 'location-open-button'}
      onOpen={onOpen}
    />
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
            className={GALLERY_DRAG_HANDLE}
          >
            <GripVertical className="h-4 w-4" aria-hidden />
          </Button>
        }
      />
    </div>
  );
}
