'use client';

import { useState } from 'react';

import type { SceneListData } from '@/components/scene/scene-client';
import { useTranslation } from '@/context/language-context';
import type {
  PartyChapterRecord,
  PartyLocationRecord,
} from '@/lib/parties/shared';
import { SCENE_LIMITS } from '@/lib/scene';

import { ConfirmDialog } from './confirm-dialog';
import type { LayoutTarget } from './layout-client';
import { LocationDialog } from './location-dialog';
import { NameDialog } from './name-dialog';
import { PlaceSceneDialog } from './place-scene-dialog';
import type { SceneLibraryController } from './use-scene-library';

type ChapterDialogState =
  { mode: 'create' } | { mode: 'rename'; chapter: PartyChapterRecord } | null;

type LocationDialogState =
  | { mode: 'create'; chapterId: string }
  | { mode: 'edit'; location: PartyLocationRecord }
  | null;

/**
 * ─── LANDMARK: SCENE LIBRARY DIALOGS ──────────────────────────────────────
 * Главы, локации и перенос сцены — общие диалоги старой карточной
 * библиотеки и дерева мастерской. Наружу отдаются только открывающие
 * действия и готовая разметка диалогов, чтобы дерево не повторяло
 * оркестрацию ошибок и подтверждений.
 */
export function useSceneLibraryDialogs({
  partyId,
  list,
  library,
}: {
  partyId: string;
  list: SceneListData;
  library: SceneLibraryController;
}) {
  const { t } = useTranslation();
  const [chapterDialog, setChapterDialog] = useState<ChapterDialogState>(null);
  const [locationDialog, setLocationDialog] =
    useState<LocationDialogState>(null);
  const [deleteChapterId, setDeleteChapterId] = useState<string | null>(null);
  const [deleteLocationId, setDeleteLocationId] = useState<string | null>(null);
  const [moveSceneId, setMoveSceneId] = useState<string | null>(null);

  const {
    chapters,
    activeChapter,
    activeChapterId,
    createChapter,
    renameChapter,
    deleteChapter,
    createLocation,
    updateLocation,
    deleteLocation,
    addSceneToLocation,
    moveSceneBetweenLocations,
    matchSceneToLocation,
    placeScene,
  } = library;

  const openCreateChapter = () => setChapterDialog({ mode: 'create' });
  const openRenameChapter = (chapter: PartyChapterRecord) =>
    setChapterDialog({ mode: 'rename', chapter });
  const openDeleteChapter = (chapter: PartyChapterRecord) =>
    setDeleteChapterId(chapter.id);
  const openCreateLocation = (chapterId?: string | null) => {
    const target = chapterId ?? activeChapterId;
    if (!target) return;
    setLocationDialog({ mode: 'create', chapterId: target });
  };
  const openEditLocation = (location: PartyLocationRecord) =>
    setLocationDialog({ mode: 'edit', location });
  const openDeleteLocation = (location: PartyLocationRecord) =>
    setDeleteLocationId(location.id);
  const openMoveScene = (sceneId: string) => setMoveSceneId(sceneId);

  const renameTarget =
    chapterDialog?.mode === 'rename' ? chapterDialog.chapter : null;
  const editLocation =
    locationDialog?.mode === 'edit' ? locationDialog.location : null;
  const dialogChapterId =
    locationDialog?.mode === 'create'
      ? locationDialog.chapterId
      : editLocation?.chapterId;
  const dialogChapter = dialogChapterId
    ? (chapters.find((chapter) => chapter.id === dialogChapterId) ??
      activeChapter)
    : activeChapter;
  const locationDialogKey = locationDialog
    ? locationDialog.mode === 'create'
      ? `create:${locationDialog.chapterId}`
      : `edit:${locationDialog.location.id}`
    : '';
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
  const moveScene = moveSceneId
    ? (list.scenes.find((scene) => scene.id === moveSceneId) ?? null)
    : null;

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

  const dialogs = (
    <>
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
          key={locationDialogKey}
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
    </>
  );

  return {
    openCreateChapter,
    openRenameChapter,
    openDeleteChapter,
    openCreateLocation,
    openEditLocation,
    openDeleteLocation,
    openMoveScene,
    dialogs,
  };
}
