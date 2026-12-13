'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

import { Folder, MonitorPlay, Pencil, Trash2 } from 'lucide-react';

import { renderModelFromDisplayView } from '@/components/display/scene-render';
import { SceneSvg } from '@/components/scene/scene-svg';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';
import { toDisplaySceneView } from '@/lib/parties/scene-view';
import type { DisplaySceneView } from '@/lib/parties/types';
import {
  SCENE_PALETTE,
  type SceneRecord,
  type SceneSummaryView,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

/**
 * Что нужно карточке от сводки сцены. Мастер присылает `SceneSummaryView`,
 * игрок — `PlayerSceneSummaryView`: здесь только общие поля, иначе карточка
 * знала бы о разнице ролей больше, чем ей нужно.
 */
export type GallerySceneView = Pick<
  SceneSummaryView,
  | 'id'
  | 'name'
  | 'grid'
  | 'background'
  | 'primitiveCount'
  | 'tokenCount'
  | 'folder'
>;

/**
 * ─── LANDMARK: SCENE CARD ─────────────────────────────────────────────────
 * Карточка витрины сцен: превью, название и счётчики. У мастера поверх
 * превью живут два быстрых действия — карандаш (полноэкранный редактор) и
 * круг активации (сцена на экране ТВ); удаление с подтверждением стоит в
 * нижнем ряду рядом с «Открыть». Игрок видит ту же карточку без действий.
 *
 * Кнопки вынесены из кнопки-превью отдельными элементами: вложенные
 * интерактивные элементы ломают доступность и перехватывают клик.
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
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const canManage = !readOnly && Boolean(onEdit || onActivate || onDelete);

  return (
    <article
      className={cn(
        'group border-border bg-card flex min-w-0 flex-col overflow-hidden rounded-xl border transition-shadow',
        'hover:border-foreground/20 hover:shadow-md',
        active && 'ring-primary/50 ring-2',
      )}
      data-testid="scene-gallery-card"
      data-scene-id={scene.id}
    >
      <div className="relative">
        <button
          type="button"
          onClick={onOpen}
          aria-label={t('scenes.openSceneNamed', { name: scene.name })}
          className="focus-visible:ring-ring block w-full text-left focus-visible:ring-2 focus-visible:outline-none"
          data-testid="scene-gallery-open"
        >
          <div
            className="relative aspect-[3/2] w-full overflow-hidden"
            style={{
              backgroundColor:
                scene.background === 'paper'
                  ? SCENE_PALETTE.paperBase
                  : SCENE_PALETTE.mapBase,
            }}
          >
            <SceneThumbnail
              partyId={partyId}
              sceneId={scene.id}
              audience={audience}
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
            {active ? (
              <Badge
                className="absolute bottom-2 left-2 gap-1 bg-white/95 text-[11px] shadow-sm hover:bg-white"
                style={{ color: SCENE_PALETTE.npc }}
                variant="secondary"
              >
                <MonitorPlay className="h-3 w-3" aria-hidden />
                {t('scenes.onScreen')}
              </Badge>
            ) : null}
          </div>
        </button>

        {dragHandle ? (
          <div className="absolute top-2 left-2 z-10">{dragHandle}</div>
        ) : null}

        {canManage ? (
          <div className="absolute top-2 right-2 z-10 flex items-center gap-1">
            {onEdit ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-md"
                className="rounded-full bg-black/55 text-white shadow-sm hover:bg-black/70 hover:text-white"
                aria-label={t('scenes.editNamed', { name: scene.name })}
                title={t('scenes.openEditor')}
                onClick={onEdit}
                data-testid="scene-gallery-edit"
              >
                <Pencil className="h-4 w-4" aria-hidden />
              </Button>
            ) : null}
            {onActivate ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-md"
                aria-pressed={active}
                aria-label={
                  active
                    ? t('scenes.activeNamed', { name: scene.name })
                    : t('scenes.activateNamed', { name: scene.name })
                }
                title={active ? t('scenes.onScreen') : t('scenes.showOnScreen')}
                disabled={active}
                onClick={onActivate}
                data-testid="scene-gallery-activate"
                data-active={active ? 'true' : undefined}
                className={cn(
                  'rounded-full shadow-sm disabled:opacity-100',
                  active
                    ? 'border-success/50 bg-success-soft hover:bg-success-soft'
                    : 'bg-black/55 text-white hover:bg-black/70 hover:text-white',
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
          </div>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2 p-3">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold">{scene.name}</h3>
          <p className="text-muted-foreground mt-0.5 text-[11px]">
            {t('scenes.cardMeta', {
              primitives: scene.primitiveCount,
              tokens: scene.tokenCount,
            })}
          </p>
        </div>
        <div className="mt-auto flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-w-0 flex-1 text-xs"
            onClick={onOpen}
            data-testid="scene-gallery-open-button"
          >
            {t('scenes.openScene')}
          </Button>
          {!readOnly && onDelete ? (
            <SceneDeleteDialog name={scene.name} onConfirm={onDelete} />
          ) : null}
        </div>
        <div className="text-muted-foreground flex items-center gap-2 text-[11px]">
          {scene.folder?.trim() ? (
            <span className="inline-flex min-w-0 items-center gap-1">
              <Folder className="h-3 w-3 shrink-0" aria-hidden />
              <span className="truncate">{scene.folder.trim()}</span>
            </span>
          ) : null}
          <span className="ml-auto shrink-0">
            {scene.grid.cols}×{scene.grid.rows}
          </span>
        </div>
      </div>
    </article>
  );
}

/** Подтверждение удаления сцены: необратимо вместе с фигурами и токенами. */
function SceneDeleteDialog({
  name,
  onConfirm,
}: {
  name: string;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon-md"
          className="text-destructive-soft-foreground shrink-0"
          aria-label={t('scenes.deleteNamed', { name })}
          title={t('common.delete')}
          data-testid="scene-gallery-delete"
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </Button>
      </AlertDialogTrigger>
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

function SceneThumbnail({
  partyId,
  sceneId,
  audience,
}: {
  partyId: string;
  sceneId: string;
  audience: 'gm' | 'player';
}) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [preview, setPreview] = useState<DisplaySceneView | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (preview || failed) return;
    const target = containerRef.current;
    if (!target) return;
    let cancelled = false;
    const load = async () => {
      try {
        const url =
          audience === 'player'
            ? `/api/parties/${partyId}/scenes/visible/${sceneId}`
            : `/api/parties/${partyId}/scenes/${sceneId}`;
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) throw new Error(`scene ${response.status}`);
        const body = (await response.json()) as {
          scene?: SceneRecord | DisplaySceneView;
        };
        if (!body.scene) throw new Error('scene is empty');
        // Мастер получает запись сцены (у неё есть `v`), игрок — allowlist-вид:
        // для превью нужна только общая display-форма.
        const next =
          'v' in body.scene ? toDisplaySceneView(body.scene) : body.scene;
        if (!cancelled) setPreview(next);
      } catch {
        if (!cancelled) setFailed(true);
      }
    };
    if (typeof IntersectionObserver === 'undefined') {
      void load();
      return () => {
        cancelled = true;
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void load();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(target);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [audience, failed, partyId, preview, sceneId]);

  if (failed) {
    return (
      <div
        ref={containerRef}
        className="text-muted-foreground flex h-full items-center justify-center text-xs"
      >
        {t('scenes.thumbFailed')}
      </div>
    );
  }
  if (!preview) {
    return (
      <div ref={containerRef} className="h-full w-full">
        <Skeleton className="h-full w-full rounded-none" />
      </div>
    );
  }
  return (
    <div ref={containerRef} className="h-full w-full">
      <SceneSvg scene={renderModelFromDisplayView(preview)} />
    </div>
  );
}
