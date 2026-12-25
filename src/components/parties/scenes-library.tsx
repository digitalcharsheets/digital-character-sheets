'use client';

import { useEffect, useMemo, useState } from 'react';

import { closestCenter, DndContext, type DragEndEvent } from '@dnd-kit/core';
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
} from '@dnd-kit/sortable';
import { Map as MapIcon } from 'lucide-react';

import { CreateCardTile } from '@/components/create-card-tile';
import type { SceneListData } from '@/components/scene/scene-client';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useTranslation } from '@/context/language-context';
import type {
  PartyChapterRecord,
  PartyLocationRecord,
} from '@/lib/parties/shared';
import { SCENE_LIMITS } from '@/lib/scene';

import { ChapterList } from './chapter-list';
import { ConfirmDialog } from './confirm-dialog';
import { GALLERY_GRID, GalleryEmpty } from './gallery-card';
import type { LayoutNotice, LayoutTarget } from './layout-client';
import { LayoutErrorAlert } from './layout-dialog-parts';
import { LocationCard, SortableLocationCard } from './location-card';
import { LocationDialog } from './location-dialog';
import { NameDialog } from './name-dialog';
import { PlaceSceneDialog } from './place-scene-dialog';
import { buildReorderAnnouncements } from './reorder-announcements';
import { ScenesGallery } from './scenes-gallery';
import { useReorderSensors } from './use-reorder-sensors';
import type { SceneLibraryController } from './use-scene-library';

type ChapterDialogState =
  { mode: 'create' } | { mode: 'rename'; chapter: PartyChapterRecord } | null;

type LocationDialogState =
  { mode: 'create' } | { mode: 'edit'; location: PartyLocationRecord } | null;

/**
 * ─── LANDMARK: SCENES LIBRARY ─────────────────────────────────────────────
 * Библиотека сцен мастера: главы в левой панели, внутри выбранной главы —
 * локации с мозаикой превью и одиночные сцены, ниже — «Без главы» для
 * сцен без родителя. Порядок глав и локаций меняется перетаскиванием и
 * кнопками «выше/ниже» в меню; порядок одиночных сцен — перетаскиванием
 * карточек (клавиатурный сенсор dnd-kit работает и там, и там).
 *
 * Сервер хранит ручной порядок глав/локаций и глобальный `sceneOrder`,
 * поэтому перестановка раздела раскладывается по местам, которые его
 * элементы занимали в общем порядке. Удаление главы доступно только пустой;
 * удаление локации оставляет сцены одиночными в её главе.
 */
export function ScenesLibrary({
  partyId,
  list,
  readOnly,
  library,
  onOpenViewer,
  onOpenLocationViewer,
  onOpenEditor,
  onActivateScene,
  onDeleteScene,
  onCreateScene,
  focusLocationId,
  onFocusHandled,
}: {
  partyId: string;
  list: SceneListData;
  readOnly: boolean;
  library: SceneLibraryController;
  onOpenViewer: (sceneId: string) => void;
  /** Клик по картинке локации: полноэкранный read-only просмотр. */
  onOpenLocationViewer: (locationId: string) => void;
  onOpenEditor: (sceneId: string) => void;
  /** Кружок на карточке: включить сцену в эфир или снять её. */
  onActivateScene: (sceneId: string, nextActive: boolean) => void;
  onDeleteScene: (sceneId: string) => void;
  /** Открыть диалог создания сцены в выбранной главе (или без главы). */
  onCreateScene: () => void;
  /** Карточка локации, к которой вернуть фокус после обзора. */
  focusLocationId?: string | null;
  onFocusHandled?: () => void;
}) {
  const { t } = useTranslation();
  const sensors = useReorderSensors();
  const {
    chapters,
    activeChapterId,
    activeChapter,
    setActiveChapterId,
    createChapter,
    renameChapter,
    deleteChapter,
    reorderChapters,
    moveChapter,
    createLocation,
    updateLocation,
    deleteLocation,
    reorderLocations,
    moveLocation,
    addSceneToLocation,
    moveSceneBetweenLocations,
    matchSceneToLocation,
    placeScene,
    reorderSceneSubset,
    reportError,
  } = library;

  const [notice, setNotice] = useState<LayoutNotice | null>(null);
  const [chapterDialog, setChapterDialog] = useState<ChapterDialogState>(null);
  const [locationDialog, setLocationDialog] =
    useState<LocationDialogState>(null);
  const [deleteChapterId, setDeleteChapterId] = useState<string | null>(null);
  const [deleteLocationId, setDeleteLocationId] = useState<string | null>(null);
  const [moveSceneId, setMoveSceneId] = useState<string | null>(null);

  useEffect(() => {
    if (!focusLocationId) return;
    const card = document.querySelector<HTMLElement>(
      `[data-testid="location-card"][data-location-id="${focusLocationId}"] [data-testid="location-open-button"]`,
    );
    if (card) {
      card.focus();
      onFocusHandled?.();
    }
  }, [focusLocationId, onFocusHandled]);

  const chapterLocations = useMemo(
    () =>
      activeChapterId
        ? list.locations.filter(
            (location) => location.chapterId === activeChapterId,
          )
        : [],
    [activeChapterId, list.locations],
  );
  const standaloneScenes = useMemo(
    () =>
      activeChapterId
        ? list.scenes.filter(
            (scene) => scene.chapterId === activeChapterId && !scene.locationId,
          )
        : [],
    [activeChapterId, list.scenes],
  );
  const unparentedScenes = useMemo(
    () => list.scenes.filter((scene) => !scene.chapterId && !scene.locationId),
    [list.scenes],
  );
  const activeScene = list.scenes.find(
    (scene) => scene.id === list.activeSceneId,
  );
  const atChapterLimit = chapters.length >= SCENE_LIMITS.chaptersPerParty;
  const atLocationLimit =
    list.locations.length >= SCENE_LIMITS.locationsPerParty;
  const moveScene = moveSceneId
    ? (list.scenes.find((scene) => scene.id === moveSceneId) ?? null)
    : null;

  const runAction = async (task: () => Promise<unknown>) => {
    setNotice(null);
    try {
      await task();
    } catch (error) {
      setNotice(reportError(error));
    }
  };

  const locationIds = chapterLocations.map((location) => location.id);
  const locationAnnouncements = buildReorderAnnouncements(
    t,
    new Map(chapterLocations.map((location) => [location.id, location.name])),
  );

  const onLocationDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id || !activeChapterId) return;
    const from = locationIds.indexOf(String(active.id));
    const to = locationIds.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    void runAction(() =>
      reorderLocations(activeChapterId, arrayMove(locationIds, from, to)),
    );
  };

  const placeFromLibrary = async (target: LayoutTarget) => {
    if (!moveScene) return;
    if (target.kind === 'location') {
      if (moveScene.locationId !== undefined) {
        await moveSceneBetweenLocations(moveScene.id, target.locationId);
      } else {
        await addSceneToLocation(moveScene.id, target.locationId);
      }
      return;
    }
    await placeScene(moveScene.id, target);
  };

  const renameTarget =
    chapterDialog?.mode === 'rename' ? chapterDialog.chapter : null;
  const editLocation =
    locationDialog?.mode === 'edit' ? locationDialog.location : null;
  const dialogChapter = editLocation
    ? (chapters.find((chapter) => chapter.id === editLocation.chapterId) ??
      activeChapter)
    : activeChapter;
  const chapterToDelete = deleteChapterId
    ? (chapters.find((chapter) => chapter.id === deleteChapterId) ?? null)
    : null;
  const locationToDelete = deleteLocationId
    ? (list.locations.find((item) => item.id === deleteLocationId) ?? null)
    : null;
  const locationToDeleteChapter = locationToDelete
    ? (chapters.find((chapter) => chapter.id === locationToDelete.chapterId) ??
      null)
    : null;
  const headerMeta = activeChapterId
    ? chapterLocations.length === 0 && standaloneScenes.length === 0
      ? t('scenes.chapterEmpty')
      : t('scenes.chapterMeta', {
          locations: chapterLocations.length,
          standalone: standaloneScenes.length,
        })
    : null;

  const locationCardProps = (location: PartyLocationRecord, index: number) => ({
    partyId,
    location,
    scenes: list.scenes,
    activeSceneId: list.activeSceneId,
    canManage: !readOnly,
    onPreview: () => onOpenLocationViewer(location.id),
    onOpen: () => library.selectLocation(location.id),
    onEdit: () => setLocationDialog({ mode: 'edit', location }),
    onMoveUp: () =>
      void runAction(() => moveLocation(location.chapterId, location.id, -1)),
    onMoveDown: () =>
      void runAction(() => moveLocation(location.chapterId, location.id, 1)),
    canMoveUp: index > 0,
    canMoveDown: index < chapterLocations.length - 1,
    onDelete: () => setDeleteLocationId(location.id),
  });

  const noChapterGallery = (allowCreate: boolean) => (
    <section className="space-y-2" data-testid="no-chapter-section">
      <div>
        <h3 className="text-sm font-semibold">{t('scenes.noChapter')}</h3>
        <p className="text-muted-foreground text-xs">
          {t('scenes.noChapterHint')}
        </p>
      </div>
      <ScenesGallery
        partyId={partyId}
        scenes={unparentedScenes}
        activeSceneId={list.activeSceneId}
        readOnly={readOnly}
        onOpen={onOpenViewer}
        onEdit={readOnly ? undefined : onOpenEditor}
        onActivate={readOnly ? undefined : onActivateScene}
        onDelete={readOnly ? undefined : onDeleteScene}
        onCreate={!readOnly && allowCreate ? onCreateScene : undefined}
        onMove={readOnly ? undefined : (id) => setMoveSceneId(id)}
        onReorder={
          readOnly
            ? undefined
            : (ids) => {
                void reorderSceneSubset(ids).catch((error) =>
                  setNotice(reportError(error)),
                );
              }
        }
        totalScenes={list.scenes.length}
      />
    </section>
  );

  return (
    <div data-testid="scenes-library" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{t('scenes.title')}</h2>
          <p className="text-muted-foreground text-xs">
            {t('scenes.libraryHint')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Один индикатор «В эфире» на всю библиотеку: он живёт в строке
              счётчика, а не отдельной плашкой, чтобы не дублировать статус
              на каждой карточке. */}
          <span
            className="text-muted-foreground inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs tabular-nums"
            title={t('scenes.limitHint', {
              limit: SCENE_LIMITS.scenesPerParty,
            })}
            data-testid="library-scene-count"
          >
            <span
              data-testid="library-on-tv"
              className="text-foreground inline-flex min-w-0 items-center gap-1.5 font-medium"
            >
              <span
                aria-hidden
                className={
                  activeScene
                    ? 'bg-success h-2 w-2 shrink-0 rounded-full'
                    : 'border-muted-foreground/60 h-2 w-2 shrink-0 rounded-full border'
                }
              />
              <span className="truncate">
                {activeScene
                  ? t('scenes.onAirNamed', { name: activeScene.name })
                  : t('scenes.notOnAir')}
              </span>
            </span>
            <span aria-hidden>·</span>
            <span className="shrink-0">
              {list.scenes.length} / {SCENE_LIMITS.scenesPerParty}
            </span>
          </span>
        </div>
      </div>

      <LayoutErrorAlert
        notice={notice}
        onDismiss={() => setNotice(null)}
        testId="layout-error"
      />

      <div className="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)] lg:grid-cols-[232px_minmax(0,1fr)]">
        <aside className="min-w-0" aria-label={t('scenes.chapters')}>
          <ChapterList
            chapters={chapters}
            locations={list.locations}
            scenes={list.scenes}
            activeChapterId={activeChapterId}
            readOnly={readOnly}
            atLimit={atChapterLimit}
            onSelect={setActiveChapterId}
            onCreate={() => setChapterDialog({ mode: 'create' })}
            onRename={(chapter) =>
              setChapterDialog({ mode: 'rename', chapter })
            }
            onDelete={(chapter) => setDeleteChapterId(chapter.id)}
            onMove={(id, direction) =>
              void runAction(() => moveChapter(id, direction))
            }
            onReorder={(ids) => void runAction(() => reorderChapters(ids))}
          />
        </aside>

        <main className="min-w-0 space-y-5">
          {chapters.length === 0 ? (
            <Alert data-testid="no-chapters">
              <AlertDescription className="space-y-1">
                <p className="font-medium">{t('scenes.noChaptersTitle')}</p>
                <p>{t('scenes.noChaptersDesc')}</p>
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <div className="min-w-0">
                <h3
                  className="truncate text-lg font-semibold"
                  data-testid="chapter-title"
                >
                  {activeChapter?.name}
                </h3>
                <p className="text-muted-foreground text-xs">{headerMeta}</p>
              </div>

              <section className="space-y-2" data-testid="locations-section">
                <h4 className="text-sm font-semibold">
                  {t('scenes.locations')}
                </h4>
                <div className={GALLERY_GRID}>
                  {chapterLocations.length === 0 ? (
                    <GalleryEmpty
                      icon={
                        <MapIcon
                          className="text-muted-foreground h-8 w-8"
                          aria-hidden
                        />
                      }
                      title={t('scenes.locationsEmpty')}
                      hint={t('scenes.locationsEmptyHint')}
                      testId="locations-empty"
                    />
                  ) : null}
                  {readOnly ? (
                    chapterLocations.map((location, index) => (
                      <LocationCard
                        key={location.id}
                        {...locationCardProps(location, index)}
                      />
                    ))
                  ) : (
                    <DndContext
                      sensors={sensors}
                      collisionDetection={closestCenter}
                      onDragEnd={onLocationDragEnd}
                      accessibility={{
                        announcements: locationAnnouncements,
                        screenReaderInstructions: {
                          draggable: t('common.reorderHint'),
                        },
                      }}
                    >
                      <SortableContext
                        items={locationIds}
                        strategy={rectSortingStrategy}
                      >
                        {chapterLocations.map((location, index) => (
                          <SortableLocationCard
                            key={location.id}
                            {...locationCardProps(location, index)}
                            dragLabel={t('common.reorderNamed', {
                              name: location.name,
                            })}
                            dragTitle={t('common.reorder')}
                          />
                        ))}
                      </SortableContext>
                    </DndContext>
                  )}
                  {readOnly ? null : (
                    <CreateCardTile
                      label={t('scenes.newLocation')}
                      description={t('scenes.newLocationDesc')}
                      testId="location-create-tile"
                      onClick={() => setLocationDialog({ mode: 'create' })}
                      disabled={atLocationLimit || !activeChapterId}
                      title={
                        atLocationLimit
                          ? t('scenes.locationsLimit', {
                              limit: SCENE_LIMITS.locationsPerParty,
                            })
                          : !activeChapterId
                            ? t('scenes.newLocationChapterRequired')
                            : undefined
                      }
                    />
                  )}
                </div>
              </section>

              <section className="space-y-2" data-testid="standalone-section">
                <h4 className="text-sm font-semibold">
                  {t('scenes.standaloneScenes')}
                </h4>
                <ScenesGallery
                  partyId={partyId}
                  scenes={standaloneScenes}
                  activeSceneId={list.activeSceneId}
                  readOnly={readOnly}
                  onOpen={onOpenViewer}
                  onEdit={readOnly ? undefined : onOpenEditor}
                  onActivate={readOnly ? undefined : onActivateScene}
                  onDelete={readOnly ? undefined : onDeleteScene}
                  onCreate={
                    readOnly || !activeChapterId ? undefined : onCreateScene
                  }
                  onMove={readOnly ? undefined : (id) => setMoveSceneId(id)}
                  onReorder={
                    readOnly
                      ? undefined
                      : (ids) => {
                          void reorderSceneSubset(ids).catch((error) =>
                            setNotice(reportError(error)),
                          );
                        }
                  }
                  totalScenes={list.scenes.length}
                />
              </section>
            </>
          )}

          {chapters.length === 0 || unparentedScenes.length > 0
            ? noChapterGallery(chapters.length === 0)
            : null}
        </main>
      </div>

      <NameDialog
        open={chapterDialog !== null}
        onOpenChange={(next) => {
          if (!next) setChapterDialog(null);
        }}
        title={
          renameTarget ? t('scenes.renameChapter') : t('scenes.newChapterTitle')
        }
        description={renameTarget ? undefined : t('scenes.newChapterDesc')}
        label={t('scenes.chapterName')}
        placeholder={t('scenes.chapterNamePlaceholder')}
        initialValue={renameTarget?.name ?? ''}
        submitLabel={
          renameTarget ? t('common.save') : t('scenes.createChapter')
        }
        maxLength={SCENE_LIMITS.chapterNameChars}
        onSubmit={async (name) => {
          if (renameTarget) await renameChapter(renameTarget.id, name);
          else await createChapter(name);
        }}
      />

      {locationDialog && dialogChapter ? (
        <LocationDialog
          key={`${locationDialog.mode}:${editLocation?.id ?? 'new'}`}
          open
          onOpenChange={(next) => {
            if (!next) setLocationDialog(null);
          }}
          mode={locationDialog.mode}
          chapterId={dialogChapter.id}
          chapterName={dialogChapter.name}
          location={editLocation ?? undefined}
          scenesCount={editLocation?.scenes.length ?? 0}
          scenes={list.scenes}
          onCreate={async (input) => {
            await createLocation(input);
          }}
          onUpdate={async (id, patch) => {
            await updateLocation(id, patch);
          }}
          onDelete={() => {
            const target = editLocation;
            setLocationDialog(null);
            if (target) setDeleteLocationId(target.id);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={chapterToDelete !== null}
        onOpenChange={(next) => {
          if (!next) setDeleteChapterId(null);
        }}
        title={t('scenes.deleteChapterTitle', {
          name: chapterToDelete?.name ?? '',
        })}
        description={t('scenes.deleteChapterDesc')}
        confirmLabel={t('common.delete')}
        testId="delete-chapter-dialog"
        onConfirm={async () => {
          if (!chapterToDelete) return;
          await deleteChapter(chapterToDelete.id);
        }}
      />

      <ConfirmDialog
        open={locationToDelete !== null}
        onOpenChange={(next) => {
          if (!next) setDeleteLocationId(null);
        }}
        title={t('scenes.deleteLocationTitle', {
          name: locationToDelete?.name ?? '',
        })}
        description={
          locationToDelete && locationToDelete.scenes.length > 0
            ? t('scenes.deleteLocationDesc', {
                count: locationToDelete.scenes.length,
                chapter: locationToDeleteChapter?.name ?? '',
              })
            : t('scenes.deleteLocationEmptyDesc')
        }
        confirmLabel={t('common.delete')}
        testId="delete-location-dialog"
        onConfirm={async () => {
          if (!locationToDelete) return;
          await deleteLocation(locationToDelete.id);
        }}
      />

      <PlaceSceneDialog
        open={moveScene !== null}
        onOpenChange={(next) => {
          if (!next) setMoveSceneId(null);
        }}
        scene={moveScene}
        chapters={chapters}
        locations={list.locations}
        scenes={list.scenes}
        onPlace={placeFromLibrary}
        onMatchLocation={async (locationId) => {
          if (!moveScene) return;
          await matchSceneToLocation(moveScene.id, locationId);
        }}
      />
    </div>
  );
}
