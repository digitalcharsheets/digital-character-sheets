'use client';

import { useState, type ReactNode } from 'react';

import { ArrowRightLeft, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTranslation } from '@/context/language-context';
import { SCENE_PALETTE, type SceneSummaryView } from '@/lib/scene';
import { cn } from '@/lib/utils';

import { GALLERY_ACTION_BUTTON, GalleryCard } from './gallery-card';
import { cardGeometryLabel } from './layout-labels';
import { ScenePreview } from './scene-preview';

/**
 * Что нужно карточке от сводки сцены. Мастер присылает `SceneSummaryView`,
 * игрок — `PlayerSceneSummaryView`: здесь только общие поля, иначе карточка
 * знала бы о разнице ролей больше, чем ей нужно. `rev` есть только у
 * мастера; у игрока ревизии нет, поэтому ключом обновления превью служит
 * `updatedAt` (есть в обеих сводках).
 */
export type GallerySceneView = Pick<
  SceneSummaryView,
  'id' | 'name' | 'grid' | 'background' | 'primitiveCount' | 'updatedAt'
> & {
  /** Только у мастера: игроку токены сцен не показываются и не считаются. */
  tokenCount?: number;
  rev?: number;
};

/**
 * ─── LANDMARK: SCENE CARD ─────────────────────────────────────────────────
 * Карточка витрины сцен: превью, название, две мета-строки и «Открыть».
 * Каркас — общий `GalleryCard`, как у карточки локации. У мастера поверх
 * превью — правка, кружок эфира и меню (перенос/удаление); у игрока их нет.
 * Статус эфира на карточке не пишется текстом: он есть в строке счётчика
 * библиотеки и в состоянии кнопки активации.
 */
export function SceneCard({
  partyId,
  scene,
  active,
  readOnly,
  audience,
  dragHandle,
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
  audience: 'gm' | 'player';
  /** Ручка перетаскивания: её сенсоры и доступность живут в витрине. */
  dragHandle?: ReactNode;
  onOpen: () => void;
  onEdit?: () => void;
  onActivate?: () => void;
  /** Открыть выбор главы/локации для переноса сцены. */
  onMove?: () => void;
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const showEdit = !readOnly && Boolean(onEdit);
  const showActivate = !readOnly && Boolean(onActivate);
  const showMenu = !readOnly && Boolean(onMove || onDelete);

  const actions =
    showEdit || showActivate || showMenu ? (
      <>
        {showEdit ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-md"
            className={GALLERY_ACTION_BUTTON}
            aria-label={t('scenes.editNamed', { name: scene.name })}
            title={t('scenes.editNamed', { name: scene.name })}
            onClick={onEdit}
            data-testid="scene-gallery-edit"
          >
            <Pencil className="h-4 w-4" aria-hidden />
          </Button>
        ) : null}
        {showActivate ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-md"
            aria-pressed={active}
            aria-label={
              active
                ? t('scenes.hideFromAirNamed', { name: scene.name })
                : t('scenes.showOnAirNamed', { name: scene.name })
            }
            title={active ? t('scenes.hideFromAir') : t('scenes.showOnAir')}
            onClick={onActivate}
            data-testid="scene-gallery-activate"
            data-active={active ? 'true' : undefined}
            className={cn(
              GALLERY_ACTION_BUTTON,
              active &&
                'border-success/50 bg-success-soft text-success-soft-foreground hover:bg-success-soft/80',
            )}
          >
            {active ? (
              <span className="relative flex h-2.5 w-2.5" aria-hidden>
                <span className="bg-success absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 motion-reduce:hidden" />
                <span className="bg-success relative inline-flex h-2.5 w-2.5 rounded-full" />
              </span>
            ) : (
              <span
                className="h-2.5 w-2.5 rounded-full border-2 border-current"
                aria-hidden
              />
            )}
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
                aria-label={t('scenes.sceneActions')}
                title={t('scenes.sceneActions')}
                data-testid="scene-gallery-menu"
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {onMove ? (
                <DropdownMenuItem
                  onClick={onMove}
                  data-testid="scene-gallery-move"
                >
                  <ArrowRightLeft className="h-4 w-4" aria-hidden />
                  {t('scenes.moveScene')}
                </DropdownMenuItem>
              ) : null}
              {onDelete ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => setDeleteOpen(true)}
                    data-testid="scene-gallery-delete"
                    className="text-destructive-soft-foreground"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                    {t('scenes.deleteScene')}
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </>
    ) : undefined;

  const counts =
    scene.tokenCount === undefined
      ? t('scenes.cardMetaShapes', {
          primitives: scene.primitiveCount,
        })
      : t('scenes.cardMeta', {
          primitives: scene.primitiveCount,
          tokens: scene.tokenCount,
        });

  return (
    <>
      <GalleryCard
        data-testid="scene-gallery-card"
        data-scene-id={scene.id}
        preview={
          <ScenePreview
            partyId={partyId}
            sceneId={scene.id}
            rev={scene.rev ?? scene.updatedAt}
            audience={audience}
          />
        }
        previewBackground={
          scene.background === 'paper'
            ? SCENE_PALETTE.paperBase
            : SCENE_PALETTE.mapBase
        }
        previewLabel={t('scenes.previewSceneNamed', { name: scene.name })}
        previewTestId="scene-gallery-open"
        onPreview={onOpen}
        dragHandle={dragHandle}
        actions={actions}
        active={active}
        title={scene.name}
        counts={counts}
        geometry={cardGeometryLabel(
          {
            cols: scene.grid.cols,
            rows: scene.grid.rows,
            grid: scene.grid,
            background: scene.background,
          },
          t,
        )}
        openLabel={t('scenes.open')}
        openAriaLabel={t('scenes.openSceneNamed', { name: scene.name })}
        openTestId="scene-gallery-open-button"
        onOpen={onOpen}
      />
      {!readOnly && onDelete ? (
        <SceneDeleteDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          name={scene.name}
          onConfirm={onDelete}
        />
      ) : null}
    </>
  );
}

/** Подтверждение удаления сцены: необратимо вместе с фигурами и токенами. */
function SceneDeleteDialog({
  open,
  onOpenChange,
  name,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('scenes.deleteNamedTitle', { name })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('scenes.deleteDesc')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {t('common.delete')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
