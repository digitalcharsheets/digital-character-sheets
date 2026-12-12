'use client';

import { useEffect, useRef, useState } from 'react';

import { Folder, MonitorPlay, Pencil, Shapes } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';
import { groupScenesByFolder } from '@/lib/parties/scene-groups';
import type { SceneRecord, SceneSummaryView } from '@/lib/parties/scene-types';
import { toDisplaySceneView } from '@/lib/parties/scene-view';
import type { DisplaySceneView } from '@/lib/parties/types';
import { cn } from '@/lib/utils';

import { SCENE_PALETTE } from './scene-palette';
import { SceneSvg } from './scene-svg';

/**
 * Что нужно витрине от сводки сцены. Мастер присылает `SceneSummaryView`,
 * игрок — `PlayerSceneSummaryView`: здесь только общие поля, иначе витрина
 * знала бы о разнице ролей больше, чем ей нужно.
 */
type GallerySceneView = Pick<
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
 * ─── LANDMARK: SCENES GALLERY ──────────────────────────────────────────────
 * Витрина сцен вместо узкой колонки списка: карточка на сцену, превью тем же
 * SVG-рендером, что и редактор, папки/счётчики/«на экране». В режиме
 * просмотра карточка открывает read-only просмотр, в режиме редактирования —
 * редактор. Превью запрашивается лениво, когда карточка появляется в кадре:
 * у стола до 50 сцен, и грузить их все сразу незачем. `audience` меняет только
 * источник превью: у игрока нет доступа к GM-эндпоинту сцены.
 */
export function ScenesGallery({
  partyId,
  scenes,
  activeSceneId,
  editMode,
  readOnly,
  audience = 'gm',
  onOpen,
  onEdit,
}: {
  partyId: string;
  scenes: GallerySceneView[];
  activeSceneId: string | null;
  editMode: boolean;
  readOnly: boolean;
  /** Чьи превью грузить: у игрока отдельный allowlist-эндпоинт. */
  audience?: 'gm' | 'player';
  onOpen: (id: string) => void;
  onEdit?: (id: string) => void;
}) {
  const { t } = useTranslation();
  const groups = groupScenesByFolder(scenes);

  if (scenes.length === 0) {
    return (
      <div
        className="border-border flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center"
        data-testid="scenes-gallery-empty"
      >
        <Shapes className="text-muted-foreground h-8 w-8" aria-hidden />
        <p className="font-medium">{t('scenes.empty')}</p>
        <p className="text-muted-foreground text-sm">{t('scenes.emptyHint')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="scenes-gallery">
      {groups.map((group) => (
        <section key={group.folder ?? '__none'} className="space-y-2">
          {group.folder && (
            <h3 className="text-muted-foreground flex items-center gap-1.5 text-xs font-semibold tracking-wide uppercase">
              <Folder className="h-3.5 w-3.5" aria-hidden />
              {group.folder}
            </h3>
          )}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {group.scenes.map((scene) => (
              <SceneCard
                key={scene.id}
                partyId={partyId}
                scene={scene}
                active={scene.id === activeSceneId}
                editMode={editMode}
                readOnly={readOnly}
                audience={audience}
                onOpen={() =>
                  editMode && onEdit ? onEdit(scene.id) : onOpen(scene.id)
                }
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function SceneCard({
  partyId,
  scene,
  active,
  editMode,
  readOnly,
  audience,
  onOpen,
}: {
  partyId: string;
  scene: GallerySceneView;
  active: boolean;
  editMode: boolean;
  readOnly: boolean;
  audience: 'gm' | 'player';
  onOpen: () => void;
}) {
  const { t } = useTranslation();

  return (
    <article
      className={cn(
        'group border-border bg-card overflow-hidden rounded-xl border transition-shadow',
        'hover:border-foreground/20 hover:shadow-md',
        active && 'ring-primary/50 ring-2',
      )}
      data-testid="scene-gallery-card"
      data-scene-id={scene.id}
    >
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
            name={scene.name}
            audience={audience}
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
          {active && (
            <Badge
              className="absolute top-2 left-2 gap-1 bg-white/95 text-[11px] shadow-sm hover:bg-white"
              style={{ color: SCENE_PALETTE.npc }}
              variant="secondary"
            >
              <MonitorPlay className="h-3 w-3" aria-hidden />
              {t('scenes.onScreen')}
            </Badge>
          )}
          {editMode && !readOnly && (
            <span className="absolute top-2 right-2 grid h-8 w-8 place-items-center rounded-full bg-black/55 text-white shadow-sm">
              <Pencil className="h-4 w-4" aria-hidden />
            </span>
          )}
        </div>
      </button>

      <div className="space-y-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold">{scene.name}</h3>
            <p className="text-muted-foreground mt-0.5 text-[11px]">
              {t('scenes.cardMeta', {
                primitives: scene.primitiveCount,
                tokens: scene.tokenCount,
              })}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant={editMode && !readOnly ? 'default' : 'outline'}
            className="shrink-0 text-xs"
            onClick={onOpen}
          >
            {editMode && !readOnly
              ? t('scenes.openEditor')
              : t('scenes.openScene')}
          </Button>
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

function SceneThumbnail({
  partyId,
  sceneId,
  name: _name,
  audience,
}: {
  partyId: string;
  sceneId: string;
  name: string;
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
      <SceneSvg scene={preview} />
    </div>
  );
}
