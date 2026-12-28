'use client';

import { useState } from 'react';

import { SceneCanvas } from '@/components/scene/scene-canvas';
import { clearSceneDraft } from '@/components/scene/scene-draft-storage';
import { SceneExportDialog } from '@/components/scene/scene-export-dialog';
import { SceneSaveTemplateDialog } from '@/components/scene/scene-save-template-dialog';
import { SceneToolbar } from '@/components/scene/scene-toolbar';
import type { OcclusionMode } from '@/components/scene/use-occlusion-mode';
import type { SceneEditorController } from '@/components/scene/use-scene-editor';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';
import {
  canBoolean,
  primitiveIdsOf,
  SCENE_LIMITS,
  scenePointCount,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

import { SceneConflictDialog } from './scene-conflict-dialog';
import { SceneInspector } from './scene-inspector';

const PANEL_TABS = [
  ['properties', 'scenes.panelProperties'],
  ['layers', 'scenes.panelLayers'],
  ['scene', 'scenes.panelScene'],
  ['initiative', 'scenes.panelInitiative'],
] as const;

/**
 * ─── LANDMARK: SCENE EDITOR PANE ──────────────────────────────────────────
 * Тулбар, канвас, инспектор и диалоги редактора без полноэкранной шапки и
 * портала: их используют вкладка «Сцены» (внутри overlay) и мастерская.
 * Общая часть вынесена сюда, чтобы режимы не расходились и не дублировали
 * разметку панелей.
 */
export function SceneEditorPane({
  partyId,
  controller,
  occlusionMode,
  onDuplicateScene,
  hideHistory = false,
}: {
  partyId: string;
  controller: SceneEditorController;
  occlusionMode: OcclusionMode;
  onDuplicateScene: (sceneId: string) => void;
  hideHistory?: boolean;
}) {
  const { t } = useTranslation();
  const [exportOpen, setExportOpen] = useState(false);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const {
    readOnly,
    isTabletScreen,
    list,
    roster,
    memberColors,
    scene,
    sceneLoading,
    panelOpen,
    panelTab,
    setPanelTab,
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
    selection,
    setSelection,
    canSelectAll,
    canInvertSelection,
    selectAll,
    invertSelection,
    clearSelection,
    canGroup,
    canUngroup,
    groupSelection,
    ungroupSelection,
    applyKnife,
    conflictRemote,
    setConflictRemote,
    undo,
    redo,
    saveController,
    openPanel,
    loadScene,
    mutate,
    undoEdit,
    redoEdit,
    deleteSelection,
    applySelectionRole,
    moveSelectionLayer,
    copySelection,
    pasteClipboard,
    duplicateSelection,
    deleteScene,
    showActive,
    active,
    overLimits,
    view,
    applyView,
    zoomBy,
    zoomTo,
    resetView,
    applyBoolean,
  } = controller;

  const locationOfScene = scene?.locationId
    ? (list?.locations.find((item) => item.id === scene.locationId) ?? null)
    : null;
  const portalTargets = scene?.locationId
    ? (list?.scenes ?? [])
        .filter(
          (item) =>
            item.locationId === scene.locationId && item.id !== scene.id,
        )
        .map((item) => ({ id: item.id, name: item.name }))
    : [];
  const portalTargetNames = Object.fromEntries(
    (list?.scenes ?? []).map((item) => [item.id, item.name]),
  );

  return (
    <>
      <div className="flex min-h-0 flex-1">
        <main className="bg-muted/30 flex min-w-0 flex-1 flex-col gap-2 p-3">
          <SceneToolbar
            tool={tool}
            role={activeRole}
            selection={selection}
            scene={scene}
            canSelectAll={canSelectAll}
            canInvertSelection={canInvertSelection}
            onToolChange={setTool}
            onRoleChange={setActiveRole}
            onSelectAll={selectAll}
            onInvertSelection={invertSelection}
            onClearSelection={clearSelection}
            onDeleteSelection={deleteSelection}
            canGroup={canGroup}
            canUngroup={canUngroup}
            onGroupSelection={groupSelection}
            onUngroupSelection={ungroupSelection}
            canUndo={undo.length > 0}
            canRedo={redo.length > 0}
            onUndo={undoEdit}
            onRedo={redoEdit}
            hideHistory={hideHistory}
            zoom={view.zoom}
            onZoomIn={() => zoomBy(1.25)}
            onZoomOut={() => zoomBy(1 / 1.25)}
            onZoomFit={resetView}
            onZoomTo={zoomTo}
            knifeMode={knifeMode}
            onKnifeModeChange={setKnifeMode}
            knifeWindowSize={knifeWindowSize}
            onKnifeWindowSizeChange={setKnifeWindowSize}
            labelSize={labelSize}
            onLabelSizeChange={setLabelSize}
            labelOpacity={labelOpacity}
            onLabelOpacityChange={setLabelOpacity}
            tokenKind={tokenKind}
            onTokenKindChange={setTokenKind}
            tokenSize={tokenSize}
            onTokenSizeChange={setTokenSize}
            curveClosed={curveClosed}
            onCurveClosedChange={setCurveClosed}
            readOnly={readOnly}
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
                labelSize={labelSize}
                labelOpacity={labelOpacity}
                tokenKind={tokenKind}
                tokenSize={tokenSize}
                curveClosed={curveClosed}
                onChange={mutate}
                onSelect={setSelection}
                onViewChange={applyView}
                memberColors={memberColors}
                occlusionMode={occlusionMode}
                onKnife={applyKnife}
                onDuplicateSelection={duplicateSelection}
                onDeleteSelection={deleteSelection}
                onGroupSelection={groupSelection}
                onUngroupSelection={ungroupSelection}
                onMoveSelectionLayer={moveSelectionLayer}
                onApplySelectionRole={applySelectionRole}
                onOpenPanel={openPanel}
                onClearSelection={clearSelection}
                onFitView={resetView}
                portalTargetNames={portalTargetNames}
              />
            )}
          </div>
          <div
            className="text-muted-foreground text-11px flex flex-wrap items-center justify-between gap-2 px-1"
            data-testid="scene-status-bar"
          >
            <span>
              {/* На планшете Ctrl+S недоступен: подсказка о сохранении
                    остаётся только там, где есть клавиатура (кнопка Save в
                    шапке есть на всех полосах). */}
              {isTabletScreen ? null : <>{t('scenes.saveShortcut')} · </>}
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

        {/* На планшете панель свойств — вторая колонка, а не оверлей поверх
              канваса: в потоке main сам резервирует 340 px, тулбар с
              Knife/Label/Token и зумом остаётся целиком доступен, а
              затемняющий скрим не нужен. */}
        <aside
          className={cn(
            'border-border bg-background flex flex-none flex-col border-l',
            isTabletScreen ? 'w-[340px]' : 'w-[360px]',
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
                locationName={
                  scene.locationId ? (locationOfScene?.name ?? '') : undefined
                }
                portalTargets={portalTargets}
                onSave={() => void saveController.saveNow()}
                onSceneChange={mutate}
                onDeleteSelection={deleteSelection}
                onBoolean={applyBoolean}
                canBoolean={canBoolean(scene, primitiveIdsOf(selection))}
                onDuplicate={duplicateSelection}
                onApplyRole={applySelectionRole}
                onMoveLayer={moveSelectionLayer}
                onGroupSelection={groupSelection}
                onUngroupSelection={ungroupSelection}
                onSelectionChange={setSelection}
                onCopySelection={copySelection}
                onPasteSelection={() => void pasteClipboard()}
                onExport={() => setExportOpen(true)}
                onDuplicateScene={() => void onDuplicateScene(scene.id)}
                onSaveTemplate={() => setSaveTemplateOpen(true)}
                onToggleActive={() => void showActive(active ? null : scene.id)}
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
      {scene ? (
        <>
          <SceneExportDialog
            open={exportOpen}
            onOpenChange={setExportOpen}
            scene={scene}
            roster={roster}
            memberColors={memberColors}
          />
          <SceneSaveTemplateDialog
            open={saveTemplateOpen}
            onOpenChange={setSaveTemplateOpen}
            scene={scene}
            partyId={partyId}
          />
        </>
      ) : null}
    </>
  );
}
