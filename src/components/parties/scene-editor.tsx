'use client';

import { createPortal } from 'react-dom';

import { SceneCanvas } from '@/components/scene/scene-canvas';
import { clearSceneDraft } from '@/components/scene/scene-draft-storage';
import { SCENE_VIEW_DEFAULT } from '@/components/scene/scene-editor-types';
import { SceneToolbar } from '@/components/scene/scene-toolbar';
import { SceneViewer } from '@/components/scene/scene-viewer';
import { useSceneEditorController } from '@/components/scene/use-scene-editor';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  canBoolean,
  primitiveIdsOf,
  SCENE_LIMITS,
  scenePointCount,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

import { DisplayLinkBox } from './display-link-box';
import { SceneConflictDialog } from './scene-conflict-dialog';
import { SceneCreateDialog } from './scene-create-dialog';
import { SceneInspector } from './scene-inspector';
import { ScenesGallery } from './scenes-gallery';

const PANEL_TABS = [
  ['properties', 'scenes.panelProperties'],
  ['scene', 'scenes.panelScene'],
  ['initiative', 'scenes.panelInitiative'],
] as const;

/**
 * ─── LANDMARK: SCENE EDITOR ───────────────────────────────────────────────
 * Вкладка «Сцены» стола мастера: витрина локаций, полноэкранный просмотр и
 * редактор с канвасом и инспектором. Состояние и обработчики — в
 * `use-scene-editor` (контроллер), список и ростер — в `use-scene-data`,
 * горячие клавиши — в `use-scene-shortcuts`, панели — в `components/scene`.
 * Здесь остаётся только разметка: витрина, оверлей редактора и диалоги.
 */
export function SceneEditor({
  partyId,
  archived,
}: {
  partyId: string;
  archived: boolean;
}) {
  const {
    t,
    readOnly,
    isTabletScreen,
    list,
    listError,
    roster,
    memberColors,
    loadList,
    reorderScenes,
    moveSceneToFolder,
    scene,
    sceneLoading,
    editorOpen,
    viewerId,
    setViewerId,
    createOpen,
    setCreateOpen,
    createFolder,
    setCreateFolder,
    panelOpen,
    setPanelOpen,
    panelTab,
    setPanelTab,
    overlayRef,
    tool,
    setTool,
    activeRole,
    setActiveRole,
    selection,
    setSelection,
    conflictRemote,
    setConflictRemote,
    undo,
    redo,
    saveController,
    openViewer,
    openEditor,
    openPanel,
    backToGallery,
    loadScene,
    mutate,
    undoEdit,
    redoEdit,
    deleteSelection,
    applySelectionRole,
    moveSelectionLayer,
    duplicateSelection,
    applyBoolean,
    createScene,
    deleteScene,
    showActive,
    active,
    overLimits,
    view,
    applyView,
    zoomBy,
  } = useSceneEditorController({ partyId, archived });

  if (list === null && !listError) {
    return (
      <div className="space-y-3" data-testid="scene-editor-loading">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  if (listError) {
    return (
      <Alert variant="destructive">
        <AlertDescription className="flex items-center gap-3">
          {t('scenes.loadError')}
          <Button size="sm" variant="outline" onClick={() => void loadList()}>
            {t('scenes.retry')}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const folders = Array.from(
    new Set(
      (list?.scenes ?? [])
        .map((item) => item.folder?.trim())
        .filter((item): item is string => Boolean(item)),
    ),
  ).sort((left, right) => left.localeCompare(right));
  const totalScenes = list?.scenes.length ?? 0;

  if (!editorOpen) {
    return (
      <div data-testid="scene-editor" className="space-y-3">
        {readOnly ? (
          <Alert>
            <AlertDescription>
              {archived ? t('scenes.archived') : t('scenes.mobileReadOnly')}
            </AlertDescription>
          </Alert>
        ) : null}
        <DisplayLinkBox partyId={partyId} audience="gm" readOnly={readOnly} />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">{t('scenes.title')}</h2>
            <p className="text-muted-foreground text-xs">
              {readOnly
                ? t('scenes.galleryHintViewOnly')
                : t('scenes.galleryHint')}
            </p>
          </div>
          <span
            className="text-muted-foreground text-xs tabular-nums"
            title={t('scenes.limitHint', {
              limit: SCENE_LIMITS.scenesPerParty,
            })}
          >
            {totalScenes} / {SCENE_LIMITS.scenesPerParty}
          </span>
        </div>
        <ScenesGallery
          partyId={partyId}
          scenes={list?.scenes ?? []}
          activeSceneId={list?.activeSceneId ?? null}
          readOnly={readOnly}
          onOpen={openViewer}
          onEdit={readOnly ? undefined : openEditor}
          onActivate={readOnly ? undefined : (id) => void showActive(id)}
          onDelete={readOnly ? undefined : (id) => void deleteScene(id)}
          onCreate={
            readOnly
              ? undefined
              : (folder) => {
                  setCreateFolder(folder);
                  setCreateOpen(true);
                }
          }
          onReorder={readOnly ? undefined : (ids) => void reorderScenes(ids)}
          onMoveScene={
            readOnly
              ? undefined
              : (id, folder, beforeId) =>
                  void moveSceneToFolder(id, folder, beforeId)
          }
        />
        {viewerId !== null && scene?.id === viewerId ? (
          <SceneViewer
            scene={scene}
            memberColors={memberColors}
            onClose={() => setViewerId(null)}
            onEdit={
              readOnly
                ? undefined
                : () => {
                    const id = scene.id;
                    setViewerId(null);
                    openEditor(id);
                  }
            }
          />
        ) : null}
        {readOnly ? null : (
          <SceneCreateDialog
            open={createOpen}
            onOpenChange={(open) => {
              setCreateOpen(open);
              if (!open) setCreateFolder(undefined);
            }}
            folders={folders}
            initialFolder={createFolder}
            onCreate={createScene}
          />
        )}
      </div>
    );
  }

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={overlayRef}
      data-testid="scene-editor-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t('scenes.title')}
      className={cn(
        'bg-background fixed inset-0 z-50 flex flex-col',
        isTabletScreen && '[&_button]:min-h-10 [&_button]:min-w-10',
      )}
    >
      <header className="border-border flex h-14 flex-none items-center gap-2 border-b px-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => void backToGallery()}
          data-testid="scene-editor-back"
        >
          ← {t('scenes.backToScenes')}
        </Button>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">
            {scene?.name ?? t('scenes.loading')}
          </p>
          <p className="text-muted-foreground text-[11px]">
            {t('scenes.overlayHint')}
          </p>
        </div>
        <span
          className={cn(
            'ml-2 hidden rounded-full px-2 py-1 text-[11px] font-semibold sm:inline-flex',
            saveController.saving
              ? 'bg-muted text-muted-foreground'
              : saveController.dirty
                ? 'bg-secondary text-secondary-foreground'
                : 'bg-primary/10 text-primary',
          )}
          data-testid="scene-save-state"
        >
          {saveController.saving
            ? t('scenes.saving')
            : saveController.status === 'error'
              ? t('scenes.saveFailed')
              : saveController.dirty
                ? t('scenes.dirty')
                : t('scenes.saved')}
        </span>
        <div className="ml-auto" />
        <div className="flex items-center gap-1">
          {isTabletScreen ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPanelOpen((current) => !current)}
              aria-expanded={panelOpen}
              aria-controls="scene-properties-panel"
              data-testid="scene-editor-properties-toggle"
            >
              {t('scenes.panelProperties')}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={overLimits || saveController.saving}
            onClick={() => void saveController.saveNow()}
          >
            {t('scenes.saveNow')}
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void backToGallery()}
            data-testid="scene-editor-done"
          >
            {t('scenes.closeEditor')}
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <main className="bg-muted/30 flex min-w-0 flex-1 flex-col gap-2 p-3">
          <SceneToolbar
            tool={tool}
            role={activeRole}
            onToolChange={setTool}
            onRoleChange={setActiveRole}
            canUndo={undo.length > 0}
            canRedo={redo.length > 0}
            onUndo={undoEdit}
            onRedo={redoEdit}
            zoom={view.zoom}
            onZoomIn={() => zoomBy(1.25)}
            onZoomOut={() => zoomBy(1 / 1.25)}
            onZoomFit={() => applyView(SCENE_VIEW_DEFAULT)}
          />
          <div className="border-border bg-card relative min-h-0 flex-1 overflow-hidden rounded-lg border p-2">
            {sceneLoading || !scene ? (
              <div className="flex h-full items-center justify-center">
                <Skeleton className="h-full w-full" />
              </div>
            ) : (
              <SceneCanvas
                scene={scene}
                tool={tool}
                role={activeRole}
                selection={selection}
                view={view}
                onChange={mutate}
                onSelect={setSelection}
                onViewChange={applyView}
                memberColors={memberColors}
                onDuplicateSelection={duplicateSelection}
                onDeleteSelection={deleteSelection}
                onMoveSelectionLayer={moveSelectionLayer}
                onApplySelectionRole={applySelectionRole}
                onOpenPanel={openPanel}
                onClearSelection={() => setSelection(null)}
                onFitView={() => applyView(SCENE_VIEW_DEFAULT)}
              />
            )}
          </div>
          <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 px-1 text-[11px]">
            <span>
              {t('scenes.saveShortcut')} ·{' '}
              {t('scenes.canvasHint', {
                size: scene?.grid.size ?? 5,
                unit:
                  scene?.grid.unit === 'm'
                    ? t('scenes.unitM')
                    : t('scenes.unitFt'),
              })}
            </span>
            <span className="tabular-nums">
              {scene
                ? `${scene.grid.cols}×${scene.grid.rows} · ${t(
                    'scenes.limits',
                    {
                      primitives: scene.primitives.length,
                      maxPrimitives: SCENE_LIMITS.primitivesPerScene,
                      tokens: scene.tokens.length,
                      maxTokens: SCENE_LIMITS.tokensPerScene,
                      points: scenePointCount(scene),
                      maxPoints: SCENE_LIMITS.totalPointsPerScene,
                    },
                  )}`
                : null}
            </span>
          </div>
          {overLimits ? (
            <p className="text-warning px-1 text-xs">
              {t('scenes.overLimits')}
            </p>
          ) : null}
        </main>

        {isTabletScreen && panelOpen ? (
          <Button
            type="button"
            variant="ghost"
            aria-label={t('common.close')}
            className="absolute inset-0 top-14 z-10 rounded-none bg-black/30 hover:bg-black/30"
            onClick={() => setPanelOpen(false)}
          />
        ) : null}
        <aside
          className={cn(
            'border-border bg-background flex w-[360px] flex-none flex-col border-l',
            isTabletScreen &&
              'fixed top-14 right-0 bottom-0 z-20 w-[340px] shadow-2xl',
            isTabletScreen && !panelOpen && 'hidden',
          )}
          id="scene-properties-panel"
          data-testid="scene-properties-panel"
        >
          <div
            className="border-border flex gap-1 border-b p-2"
            role="tablist"
            aria-label={t('scenes.panelTabs')}
          >
            {PANEL_TABS.map(([value, label], index) => (
              <Button
                key={value}
                id={`scene-panel-tab-${value}`}
                type="button"
                role="tab"
                aria-selected={panelTab === value}
                aria-controls={`scene-panel-${value}`}
                tabIndex={panelTab === value ? 0 : -1}
                variant={panelTab === value ? 'secondary' : 'ghost'}
                size="sm"
                className="flex-1 text-xs"
                onClick={() => setPanelTab(value)}
                onKeyDown={(event) => {
                  let nextIndex = index;
                  if (event.key === 'ArrowRight') {
                    nextIndex = (index + 1) % PANEL_TABS.length;
                  } else if (event.key === 'ArrowLeft') {
                    nextIndex =
                      (index - 1 + PANEL_TABS.length) % PANEL_TABS.length;
                  } else if (event.key === 'Home') {
                    nextIndex = 0;
                  } else if (event.key === 'End') {
                    nextIndex = PANEL_TABS.length - 1;
                  } else {
                    return;
                  }
                  event.preventDefault();
                  const nextValue = PANEL_TABS[nextIndex][0];
                  setPanelTab(nextValue);
                  document
                    .getElementById(`scene-panel-tab-${nextValue}`)
                    ?.focus();
                }}
              >
                {t(label)}
              </Button>
            ))}
          </div>
          <div
            id={`scene-panel-${panelTab}`}
            role="tabpanel"
            aria-labelledby={`scene-panel-tab-${panelTab}`}
            className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3"
          >
            {panelTab === 'scene' ? (
              <DisplayLinkBox
                partyId={partyId}
                audience="gm"
                readOnly={readOnly}
              />
            ) : null}
            {scene ? (
              <SceneInspector
                partyId={partyId}
                tab={panelTab}
                scene={scene}
                selection={selection}
                readOnly={readOnly}
                active={active}
                roster={roster}
                dirty={saveController.dirty}
                onSave={() => void saveController.saveNow()}
                onSceneChange={mutate}
                onDeleteSelection={deleteSelection}
                onBoolean={applyBoolean}
                canBoolean={canBoolean(scene, primitiveIdsOf(selection))}
                onDuplicate={duplicateSelection}
                onApplyRole={applySelectionRole}
                onMoveLayer={moveSelectionLayer}
                onShowActive={() => void showActive(scene.id)}
                onDeleteScene={() => void deleteScene(scene.id)}
              />
            ) : null}
          </div>
        </aside>
      </div>

      <SceneConflictDialog
        remote={conflictRemote}
        open={conflictRemote !== null}
        onReload={() => {
          setConflictRemote(null);
          if (scene) {
            clearSceneDraft(partyId, scene.id);
            void loadScene(scene.id);
          }
        }}
        onKeepMine={() => {
          if (conflictRemote) saveController.forceSave(conflictRemote.rev);
          setConflictRemote(null);
        }}
        onCancel={() => setConflictRemote(null)}
      />
    </div>,
    document.body,
  );
}
