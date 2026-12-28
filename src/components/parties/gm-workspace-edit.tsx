'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  fetchSceneRecord,
  type SceneListData,
} from '@/components/scene/scene-client';
import { SceneMemberColorsProvider } from '@/components/scene/scene-member-colors';
import { SceneViewer } from '@/components/scene/scene-viewer';
import { useOcclusionMode } from '@/components/scene/use-occlusion-mode';
import { useSceneEditorControllerWithSession } from '@/components/scene/use-scene-editor';
import type { SceneSession } from '@/components/scene/use-scene-session';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';
import { useBackNavigation } from '@/hooks/use-smart-back';
import { useToast } from '@/hooks/use-toast';
import { tablePath } from '@/lib/routes';
import { sceneSaveBody, type SceneRecord } from '@/lib/scene';
import { cn } from '@/lib/utils';

import { replaceGmQuery } from './gm-query';
import { GmRunHeader } from './gm-run-header';
import { GmRunScenes } from './gm-run-scenes';
import { sceneContext } from './gm-run-screen';
import { useGmWorkspaceTreeActions } from './gm-workspace-tree-actions';
import { LocationOverview } from './location-overview';
import { LocationViewer } from './location-viewer';
import { SceneCreateDialog } from './scene-create-dialog';
import { SceneEditorPane } from './scene-editor-pane';
import { useSceneLibrary } from './use-scene-library';
import { useSceneSceneActions } from './use-scene-scene-actions';
import { useTvViewOverride, type TvViewSetting } from './use-tv-view';

const EMPTY_SCENE_LIST: SceneListData = {
  scenes: [],
  chapters: [],
  locations: [],
  activeSceneId: null,
  scenesRev: 0,
};

/**
 * ─── LANDMARK: WORKSPACE EDIT MODE ────────────────────────────────────────
 * Редактирование внутри мастерской: тот же сеанс и дерево, что у ведения,
 * но без портала и собственной полноэкранной шапки. Тулбар, канвас,
 * инспектор и диалоги берутся из контроллера редактора; общая шапка
 * переключает режим только после flushSave.
 */
export function GmWorkspaceEdit({
  session,
  partyId,
  initialLocationId,
  initialChapterId,
  initialSceneViewId,
  initialLocationViewId,
  onModeChange,
}: {
  session: SceneSession;
  partyId: string;
  initialLocationId: string | null;
  initialChapterId: string | null;
  initialSceneViewId: string | null;
  initialLocationViewId: string | null;
  onModeChange: (mode: 'run' | 'edit') => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { navigateBackTo } = useBackNavigation();
  const controller = useSceneEditorControllerWithSession(session, {
    partyId,
    archived: false,
  });
  const {
    list,
    setList,
    applyList,
    reorderScenes,
    loadList,
    roster,
    memberColors,
    selectedId,
    setSelectedId,
    scene,
    sceneLoading,
    readOnly,
    isTabletScreen,
    loadScene,
    showActive,
    conflictRemote,
    setConflictRemote,
    saveController,
    saveNow,
    setEditorOpen,
    createOpen,
    setCreateOpen,
    panelOpen,
    setPanelOpen,
    openPanel,
    mutate,
    undoEdit,
    redoEdit,
    undo,
    redo,
    overlayRef,
    selection,
    setSelection,
    tool,
    setTool,
    activeRole,
    setActiveRole,
    labelSize,
    setLabelSize,
    labelOpacity,
    setLabelOpacity,
    tokenKind,
    setTokenKind,
    tokenSize,
    setTokenSize,
    curveClosed,
    setCurveClosed,
    knifeMode,
    setKnifeMode,
    knifeWindowSize,
    setKnifeWindowSize,
    applyKnife,
    applyBoolean,
    canSelectAll,
    canInvertSelection,
    selectAll,
    invertSelection,
    clearSelection,
    groupSelection,
    ungroupSelection,
    canGroup,
    canUngroup,
    deleteSelection,
    applySelectionRole,
    moveSelectionLayer,
    deleteScene,
    duplicateSelection,
    copySelection,
    pasteClipboard,
    view,
    applyView,
    zoomBy,
    zoomTo,
    resetView,
    overLimits,
  } = controller;

  const library = useSceneLibrary({
    partyId,
    readOnly,
    list,
    setList,
    applyList,
    reorderScenes,
  });
  const openEditor = useCallback(
    (sceneId: string) => {
      library.closeLocation();
      setSelectedId(sceneId);
      const summary = list?.scenes.find((item) => item.id === sceneId);
      const location = summary?.locationId
        ? list?.locations.find((item) => item.id === summary.locationId)
        : null;
      replaceGmQuery({
        location: null,
        chapter: location?.chapterId ?? summary?.chapterId ?? null,
      });
    },
    [library, list, setSelectedId],
  );
  const { createScene, duplicateScene } = useSceneSceneActions({
    partyId,
    readOnly,
    list,
    createContext: library.createContext,
    library,
    openSceneEditor: openEditor,
    loadList,
  });
  const { mode: occlusionMode, toggle: toggleOcclusion } = useOcclusionMode();
  const tv = useTvViewOverride(partyId, true);
  const [viewerSceneId, setViewerSceneId] = useState<string | null>(null);
  const [viewerScene, setViewerScene] = useState<SceneRecord | null>(null);
  const [viewerLocationId, setViewerLocationId] = useState<string | null>(null);

  useEffect(() => {
    setEditorOpen(true);
  }, [setEditorOpen]);

  const initialLocationHandledRef = useRef(false);
  useEffect(() => {
    if (initialLocationHandledRef.current || !list) return;
    // После смены режима компонент перемонтируется: URL остаётся источником
    // открытой локации, даже если серверный initialLocationId был null.
    const requested =
      initialLocationId ??
      new URLSearchParams(window.location.search).get('location');
    if (!requested) return;
    if (!list.locations.some((item) => item.id === requested)) return;
    initialLocationHandledRef.current = true;
    library.selectLocation(requested);
  }, [initialLocationId, library, list]);

  const initialChapterHandledRef = useRef(false);
  useEffect(() => {
    if (initialChapterHandledRef.current || !list) return;
    const query = new URLSearchParams(window.location.search);
    // Локация уже задаёт главу через selectLocation; не перебиваем её.
    if (initialLocationId ?? query.get('location')) return;
    const requested = initialChapterId ?? query.get('chapter');
    if (!requested) return;
    if (!list.chapters.some((item) => item.id === requested)) return;
    initialChapterHandledRef.current = true;
    library.setActiveChapterId(requested);
  }, [initialChapterId, initialLocationId, library, list]);

  useEffect(() => {
    if (!viewerSceneId) return;
    if (scene?.id === viewerSceneId) {
      setViewerScene(scene);
      return;
    }
    let cancelled = false;
    void fetchSceneRecord(partyId, viewerSceneId)
      .then((record) => {
        if (!cancelled) setViewerScene(record);
      })
      .catch(() => {
        if (!cancelled) setViewerScene(null);
      });
    return () => {
      cancelled = true;
    };
  }, [partyId, scene, viewerSceneId]);

  const closeSceneViewer = () => {
    setViewerSceneId(null);
    setViewerScene(null);
  };
  const openSceneViewer = (sceneId: string) => {
    setViewerLocationId(null);
    setViewerScene(null);
    setViewerSceneId(sceneId);
  };
  const openLocationViewer = (locationId: string) => {
    closeSceneViewer();
    setViewerLocationId(locationId);
  };

  const initialViewHandledRef = useRef(false);
  useEffect(() => {
    if (initialViewHandledRef.current || !list) return;
    if (initialSceneViewId) {
      initialViewHandledRef.current = true;
      openSceneViewer(initialSceneViewId);
    } else if (initialLocationViewId) {
      initialViewHandledRef.current = true;
      openLocationViewer(initialLocationViewId);
    }
  }, [
    initialLocationViewId,
    initialSceneViewId,
    list,
    openLocationViewer,
    openSceneViewer,
  ]);

  const renameScene = useCallback(
    async (sceneId: string, name: string): Promise<void> => {
      if (scene?.id === sceneId) {
        const saved = await session.flushSave();
        if (!saved) throw new Error('rename save failed');
      }
      const record = await fetchSceneRecord(partyId, sceneId);
      if (!record) throw new Error('scene not found');
      const response = await fetch(
        `/api/parties/${partyId}/scenes/${sceneId}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'If-Match': `"${record.rev}"`,
          },
          body: JSON.stringify(sceneSaveBody({ ...record, name })),
        },
      );
      if (!response.ok) throw new Error(`rename scene ${response.status}`);
      await loadList();
      if (scene?.id === sceneId) await loadScene(sceneId);
    },
    [loadList, loadScene, partyId, scene, session],
  );

  const createSceneInChapter = (chapterId: string) => {
    if (!list) return;
    library.setActiveChapterId(chapterId);
    library.closeLocation();
    setCreateOpen(true);
  };
  const createSceneInLocation = (locationId: string) => {
    const location = list?.locations.find((item) => item.id === locationId);
    if (!location) return;
    library.setActiveChapterId(location.chapterId);
    library.selectLocation(location.id);
    setCreateOpen(true);
  };

  const treeActions = useGmWorkspaceTreeActions({
    partyId,
    list: list ?? EMPTY_SCENE_LIST,
    library,
    readOnly,
    openEditor,
    openSceneViewer,
    openLocationViewer,
    showActive,
    duplicateScene,
    deleteScene,
    renameScene,
    onCreateSceneInChapter: createSceneInChapter,
    onCreateSceneInLocation: createSceneInLocation,
  });

  const handleTvViewChange = (value: TvViewSetting) => {
    const next = value === 'auto' ? null : value;
    void tv.pushTvView(next).then((ok) => {
      toast(
        ok
          ? { title: t('scenes.runTvViewSaved') }
          : { variant: 'destructive', title: t('scenes.runTvViewFailed') },
      );
    });
  };

  const goBack = useCallback(async () => {
    if (!(await session.flushSave())) return;
    navigateBackTo(tablePath(partyId));
  }, [navigateBackTo, partyId, session]);

  const handleDone = async () => {
    if (!scene || !list) return;
    if (!(await session.flushSave())) return;
    // PATCH сцены мог изменить холст локации (ресайз): подтягиваем список,
    // чтобы обзор сразу показал новую сетку, а не ждал F5.
    await session.loadList();
    if (scene.locationId) {
      const location = list.locations.find(
        (item) => item.id === scene.locationId,
      );
      if (location) {
        library.selectLocation(location.id);
        replaceGmQuery({
          location: location.id,
          chapter: location.chapterId ?? null,
        });
        return;
      }
    }
    setSelectedId(null);
    replaceGmQuery({ scene: null, location: null });
  };

  const context = sceneContext(list, scene);
  const currentLocation = library.currentLocation;
  const viewerLocation = viewerLocationId
    ? (list?.locations.find((item) => item.id === viewerLocationId) ?? null)
    : null;
  const createContext = library.createContext;
  const createChapterName =
    createContext.kind === 'none' ? undefined : createContext.chapterName;
  const createLocationName =
    createContext.kind === 'location' ? createContext.locationName : undefined;
  const createCanvas =
    createContext.kind === 'location' && currentLocation
      ? { cols: currentLocation.cols, rows: currentLocation.rows }
      : undefined;

  if (!list) {
    return (
      <div className="flex h-dvh flex-col">
        <div className="flex-1 p-3">
          <Skeleton className="h-full w-full" />
        </div>
      </div>
    );
  }

  const createDialog = readOnly ? null : (
    <SceneCreateDialog
      open={createOpen}
      onOpenChange={setCreateOpen}
      onCreate={createScene}
      partyId={partyId}
      chapterName={createChapterName}
      locationName={createLocationName}
      canvas={createCanvas}
    />
  );

  const active = Boolean(scene && list.activeSceneId === scene.id);
  const openLocation = (locationId: string) => {
    library.selectLocation(locationId);
    const location = list.locations.find((item) => item.id === locationId);
    replaceGmQuery({
      location: locationId,
      chapter: location?.chapterId ?? null,
    });
  };
  const workspaceTreeProps = {
    list,
    currentSceneId: selectedId,
    activeSceneId: list.activeSceneId,
    onOpen: openEditor,
    onViewScene: openSceneViewer,
    onViewLocation: openLocationViewer,
    onOpenNodeMenu: treeActions.openNodeMenu,
    onCreateChapter: treeActions.onCreateChapter,
    onOpenLocation: openLocation,
  };

  return (
    <SceneMemberColorsProvider roster={roster}>
      <div
        ref={overlayRef}
        data-testid="scene-editor-overlay"
        className="h-dvh"
      >
        <div
          data-testid="gm-workspace-edit"
          className="bg-muted/30 flex h-dvh flex-col overflow-hidden"
        >
          <GmRunHeader
            partyId={partyId}
            scene={scene}
            context={context}
            readOnly={readOnly}
            saving={saveController.saving}
            dirty={saveController.dirty}
            saveStatus={saveController.status}
            canUndo={undo.length > 0}
            canRedo={redo.length > 0}
            onUndo={undoEdit}
            onRedo={redoEdit}
            onSaveNow={() => void saveNow()}
            onBack={() => void goBack()}
            onDone={scene && !currentLocation ? handleDone : undefined}
            tvView={tv.tvView ?? 'auto'}
            tvViewBusy={tv.tvViewBusy}
            onTvViewChange={handleTvViewChange}
            occlusionMode={occlusionMode}
            onToggleOcclusion={toggleOcclusion}
            panelOpen={
              isTabletScreen && scene && !currentLocation
                ? panelOpen
                : undefined
            }
            onTogglePanel={
              isTabletScreen && scene && !currentLocation
                ? () => setPanelOpen((current) => !current)
                : undefined
            }
            panelLabel={t('scenes.panelProperties')}
            panelPanelTestId="scene-editor-properties-toggle"
            panelControlsId="scene-properties-panel"
            activeSceneId={session.activeSceneId}
            onToggleActive={
              scene
                ? () => void showActive(active ? null : scene.id)
                : undefined
            }
            mode="edit"
            onModeChange={onModeChange}
          />

          {!currentLocation && scene && list.activeSceneId === scene.id ? (
            <p
              data-testid="gm-workspace-live-warning"
              className="bg-warning-soft/60 text-warning-soft-foreground border-border flex-none border-b px-3 py-1 text-xs"
            >
              {t('scenes.workspaceLiveEditWarning')}
            </p>
          ) : null}

          {isTabletScreen ? (
            <GmRunScenes variant="strip" {...workspaceTreeProps} />
          ) : null}

          <div className="flex min-h-0 flex-1">
            {!isTabletScreen ? (
              <GmRunScenes variant="sidebar" {...workspaceTreeProps} />
            ) : null}

            <main className="bg-muted/30 flex min-h-0 min-w-0 flex-1 flex-col">
              {currentLocation ? (
                <div className="min-h-0 flex-1 overflow-y-auto p-3">
                  <LocationOverview
                    partyId={partyId}
                    list={list}
                    location={currentLocation}
                    chapter={library.activeChapter}
                    readOnly={readOnly}
                    library={library}
                    embedded
                    onBack={() => {
                      library.closeLocation();
                      replaceGmQuery({ location: null });
                    }}
                    onOpenEditor={openEditor}
                    onShowActive={(id) => void showActive(id)}
                    onCreateScene={() => setCreateOpen(true)}
                  />
                </div>
              ) : scene ? (
                <SceneEditorPane
                  partyId={partyId}
                  controller={controller}
                  occlusionMode={occlusionMode}
                  onDuplicateScene={(id) => void duplicateScene(id)}
                  hideHistory
                />
              ) : (
                <div
                  data-testid="gm-workspace-no-scene"
                  className="text-muted-foreground flex min-h-0 flex-1 items-center justify-center p-6 text-sm"
                >
                  {t('scenes.workspaceNoScene')}
                </div>
              )}
            </main>
          </div>

          {createDialog}
          {treeActions.menu}
          {treeActions.dialogs}
          {viewerLocation ? (
            <LocationViewer
              partyId={partyId}
              location={viewerLocation}
              scenes={list.scenes}
              activeSceneId={list.activeSceneId}
              onOpenScene={(sceneId) => {
                setViewerLocationId(null);
                openSceneViewer(sceneId);
              }}
              onOpenOverview={() => {
                const id = viewerLocation.id;
                setViewerLocationId(null);
                library.selectLocation(id);
                replaceGmQuery({ location: id });
              }}
              onClose={() => setViewerLocationId(null)}
            />
          ) : null}
          {viewerSceneId && viewerScene ? (
            <SceneViewer
              scene={viewerScene}
              memberColors={memberColors}
              occlusionMode={occlusionMode}
              onClose={closeSceneViewer}
              onToggleOcclusion={toggleOcclusion}
              onEdit={() => {
                const id = viewerScene.id;
                closeSceneViewer();
                openEditor(id);
              }}
              onRun={() => {
                closeSceneViewer();
                void onModeChange('run');
              }}
            />
          ) : null}
        </div>
      </div>
    </SceneMemberColorsProvider>
  );
}
