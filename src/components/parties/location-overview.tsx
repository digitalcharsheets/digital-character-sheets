'use client';

import { useMemo, useState } from 'react';

import { ChevronLeft, Pencil, Plus } from 'lucide-react';

import type { SceneListData } from '@/components/scene/scene-client';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import type {
  PartyChapterRecord,
  PartyLocationRecord,
} from '@/lib/parties/shared';
import { SCENE_LIMITS } from '@/lib/scene';
import { cn } from '@/lib/utils';

import { AddSceneDialog } from './add-scene-dialog';
import { ConfirmDialog } from './confirm-dialog';
import type { LayoutNotice } from './layout-client';
import { LayoutErrorAlert } from './layout-dialog-parts';
import { backgroundLabel, gridCellLabel } from './layout-labels';
import { LocationDialog } from './location-dialog';
import { locationCanvasSize, LocationMap } from './location-map';
import { LocationSceneRow } from './location-scene-row';
import { PlaceSceneDialog } from './place-scene-dialog';
import type { SceneLibraryController } from './use-scene-library';

/**
 * ─── LANDMARK: LOCATION OVERVIEW ──────────────────────────────────────────
 * Обзор локации для мастера: мозаика сцен на общей сетке, список сцен с
 * позициями и действиями, «Показать» на ТВ и режим расстановки. Клик по
 * плитке в обычном режиме делает сцену активной (тот же `active-scene`,
 * что и у карточек), а в расстановке плитки перетаскиваются и двигаются
 * стрелками. Активная сцена подсвечена и на карте, и в списке; ТВ при этом
 * по-прежнему показывает только её.
 *
 * Ширина: на десктопе и планшете карта и боковая панель стоят рядом, на
 * телефоне — колонкой и только для чтения.
 */
export function LocationOverview({
  partyId,
  list,
  location,
  chapter,
  readOnly,
  library,
  onBack,
  onOpenEditor,
  onShowActive,
  onCreateScene,
}: {
  partyId: string;
  list: SceneListData;
  location: PartyLocationRecord;
  chapter: PartyChapterRecord | null;
  readOnly: boolean;
  library: SceneLibraryController;
  onBack: () => void;
  onOpenEditor: (sceneId: string) => void;
  onShowActive: (sceneId: string) => void;
  /** Открыть диалог создания сцены; контекст — эта локация. */
  onCreateScene: () => void;
}) {
  const { t } = useTranslation();
  const [layout, setLayout] = useState(false);
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [notice, setNotice] = useState<LayoutNotice | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [moveSceneId, setMoveSceneId] = useState<string | null>(null);

  const sceneById = useMemo(
    () => new Map(list.scenes.map((scene) => [scene.id, scene])),
    [list.scenes],
  );
  const placementById = useMemo(
    () => new Map(location.scenes.map((item) => [item.sceneId, item])),
    [location.scenes],
  );
  const locationScenes = useMemo(
    () => list.scenes.filter((scene) => scene.locationId === location.id),
    [list.scenes, location.id],
  );
  const { cols, rows } = locationCanvasSize(list.scenes, location.scenes);
  const activeScene = list.scenes.find(
    (scene) => scene.id === list.activeSceneId,
  );
  const atLimit = location.scenes.length >= SCENE_LIMITS.scenesPerLocation;
  const chapterName = chapter?.name ?? '';
  const moveScene = moveSceneId ? (sceneById.get(moveSceneId) ?? null) : null;

  const placeAt = async (
    sceneId: string,
    x: number,
    y: number,
  ): Promise<void> => {
    setNotice(null);
    try {
      await library.placeSceneAt(sceneId, location.id, x, y);
    } catch (error) {
      setNotice(library.reportError(error));
      throw error;
    }
  };

  const nudgeScene = (sceneId: string, dx: number, dy: number) => {
    const placement = placementById.get(sceneId);
    if (!placement) return;
    const x = placement.x + dx;
    const y = placement.y + dy;
    if (x < 0 || y < 0) return;
    void placeAt(sceneId, x, y).catch(() => undefined);
  };

  const showScene = (sceneId: string) => {
    setNotice(null);
    onShowActive(sceneId);
  };

  const toggleLayout = () => {
    setLayout((current) => !current);
    setSelectedSceneId(null);
    setNotice(null);
  };

  return (
    <div data-testid="location-overview" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-2"
            onClick={onBack}
            data-testid="location-back"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
            {t('scenes.backToScenes')}
          </Button>
          <h2
            className="truncate text-lg font-semibold"
            data-testid="location-title"
          >
            {location.name}
          </h2>
          <p className="text-muted-foreground text-xs">
            {chapterName ? `${chapterName} · ` : ''}
            {t('scenes.locationMeta', {
              scenes: location.scenes.length,
              cols,
              rows,
            })}{' '}
            · {gridCellLabel(location.grid, t)} ·{' '}
            {backgroundLabel(location.background, t)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="overview-on-tv"
            className="border-border bg-card inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium"
          >
            <span
              aria-hidden
              className={cn(
                'h-2 w-2 shrink-0 rounded-full',
                activeScene ? 'bg-success' : 'bg-muted-foreground/50',
              )}
            />
            <span className="truncate">
              {activeScene
                ? t('scenes.onTvNamed', { name: activeScene.name })
                : t('scenes.notOnTv')}
            </span>
          </span>
          {readOnly ? null : (
            <>
              <Button
                type="button"
                size="sm"
                variant={layout ? 'default' : 'outline'}
                aria-pressed={layout}
                onClick={toggleLayout}
                data-testid="location-edit-layout"
              >
                {layout ? t('scenes.finishLayout') : t('scenes.editLayout')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setEditOpen(true)}
                data-testid="location-edit"
              >
                <Pencil className="h-4 w-4" aria-hidden />
                {t('scenes.editLocation')}
              </Button>
            </>
          )}
          <Button
            type="button"
            size="sm"
            onClick={onBack}
            data-testid="location-done"
          >
            {t('scenes.closeEditor')}
          </Button>
        </div>
      </div>

      <LayoutErrorAlert
        notice={notice}
        onDismiss={() => setNotice(null)}
        testId="layout-error"
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="min-w-0 space-y-2">
          <div className="border-border bg-muted/30 relative rounded-lg border p-2 sm:p-3">
            {layout ? (
              <p
                className="text-muted-foreground mb-2 text-xs"
                data-testid="location-layout-hint"
              >
                {t('scenes.layoutHint')}
              </p>
            ) : null}
            <div className="mx-auto max-h-[70vh] w-full overflow-auto">
              <LocationMap
                partyId={partyId}
                location={location}
                scenes={list.scenes}
                activeSceneId={list.activeSceneId}
                interactive={!readOnly}
                layout={layout}
                selectedSceneId={selectedSceneId}
                onShow={showScene}
                onSelect={setSelectedSceneId}
                onMove={(sceneId, x, y) => {
                  void placeAt(sceneId, x, y).catch(() => undefined);
                }}
                onNudge={nudgeScene}
              />
            </div>
          </div>
        </section>

        <aside className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold">
                {t('scenes.locationScenes')}
              </h3>
              <p className="text-muted-foreground text-xs">
                {t('scenes.locationMeta', {
                  scenes: location.scenes.length,
                  cols,
                  rows,
                })}
              </p>
            </div>
            {readOnly ? null : (
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={atLimit}
                  title={
                    atLimit
                      ? t('scenes.locationScenesLimit', {
                          limit: SCENE_LIMITS.scenesPerLocation,
                        })
                      : undefined
                  }
                  onClick={() => setAddOpen(true)}
                  data-testid="location-add-scene"
                >
                  {t('scenes.addScene')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={atLimit}
                  title={
                    atLimit
                      ? t('scenes.locationScenesLimit', {
                          limit: SCENE_LIMITS.scenesPerLocation,
                        })
                      : undefined
                  }
                  onClick={onCreateScene}
                  data-testid="location-new-scene"
                >
                  <Plus className="h-4 w-4" aria-hidden />
                  {t('scenes.new')}
                </Button>
              </div>
            )}
          </div>
          {atLimit && !readOnly ? (
            <p className="text-warning text-xs" data-testid="location-limit">
              {t('scenes.locationScenesLimit', {
                limit: SCENE_LIMITS.scenesPerLocation,
              })}
            </p>
          ) : null}
          {locationScenes.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {t('scenes.locationEmpty')} {t('scenes.locationEmptyHint')}
            </p>
          ) : (
            <div className="space-y-1.5" data-testid="location-scene-list">
              {locationScenes.map((scene) => {
                const placement = placementById.get(scene.id);
                if (!placement) return null;
                return (
                  <LocationSceneRow
                    key={scene.id}
                    partyId={partyId}
                    scene={scene}
                    x={placement.x}
                    y={placement.y}
                    active={scene.id === list.activeSceneId}
                    layout={layout}
                    canEdit={!readOnly}
                    onShow={() => showScene(scene.id)}
                    onEdit={() => onOpenEditor(scene.id)}
                    onMove={() => setMoveSceneId(scene.id)}
                    onPlace={placeAt}
                    onNotice={(next) => setNotice(next)}
                  />
                );
              })}
            </div>
          )}
          <div className="border-border bg-card rounded-lg border p-3">
            <p className="text-sm font-semibold">
              {t('scenes.tableScreenNoteTitle')}
            </p>
            <p className="text-muted-foreground mt-1 text-xs">
              {t('scenes.tableScreenNote')}
            </p>
          </div>
        </aside>
      </div>

      <AddSceneDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        location={location}
        chapterName={chapterName}
        scenes={list.scenes}
        locations={list.locations}
        onAddStandalone={async (sceneId) => {
          await library.addSceneToLocation(sceneId, location.id);
        }}
        onMoveFromLocation={async (sceneId) => {
          await library.moveSceneBetweenLocations(sceneId, location.id);
        }}
        onMatchLocation={async (sceneId) => {
          await library.matchSceneToLocation(sceneId, location.id);
        }}
      />

      <LocationDialog
        key={location.id}
        open={editOpen}
        onOpenChange={setEditOpen}
        mode="edit"
        chapterId={location.chapterId}
        chapterName={chapterName}
        location={location}
        scenesCount={location.scenes.length}
        onCreate={async () => undefined}
        onUpdate={async (id, patch) => {
          await library.updateLocation(id, patch);
        }}
        onDelete={() => {
          setEditOpen(false);
          setDeleteOpen(true);
        }}
      />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t('scenes.deleteLocationTitle', { name: location.name })}
        description={
          location.scenes.length > 0
            ? t('scenes.deleteLocationDesc', {
                count: location.scenes.length,
                chapter: chapterName,
              })
            : t('scenes.deleteLocationEmptyDesc')
        }
        confirmLabel={t('common.delete')}
        testId="delete-location-dialog"
        onConfirm={async () => {
          await library.deleteLocation(location.id);
        }}
      />

      <PlaceSceneDialog
        open={moveScene !== null}
        onOpenChange={(next) => {
          if (!next) setMoveSceneId(null);
        }}
        scene={moveScene}
        chapters={list.chapters}
        locations={list.locations}
        scenes={list.scenes}
        onPlace={async (target) => {
          if (!moveScene) return;
          if (target.kind === 'location') {
            await library.moveSceneBetweenLocations(
              moveScene.id,
              target.locationId,
            );
            return;
          }
          await library.placeScene(moveScene.id, target);
        }}
      />
    </div>
  );
}
