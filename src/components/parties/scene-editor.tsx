'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'next/navigation';

import { ChevronLeft } from 'lucide-react';

import { SceneCanvas } from '@/components/scene/scene-canvas';
import { clearSceneDraft } from '@/components/scene/scene-draft-storage';
import { SceneMemberColorsProvider } from '@/components/scene/scene-member-colors';
import { SceneToolbar } from '@/components/scene/scene-toolbar';
import { SceneViewer } from '@/components/scene/scene-viewer';
import { useOcclusionMode } from '@/components/scene/use-occlusion-mode';
import { useSceneEditorController } from '@/components/scene/use-scene-editor';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  canBoolean,
  DEFAULT_GRID,
  primitiveIdsOf,
  SCENE_LIMITS,
  scenePointCount,
  type SceneGridPreset,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

import { DisplayLinkBox } from './display-link-box';
import {
  createSceneForLayoutRequest,
  defaultLocationSceneGrid,
  freePlacementFor,
  layoutErrorNotice,
} from './layout-client';
import { LocationOverview } from './location-overview';
import { LocationViewer } from './location-viewer';
import { SceneConflictDialog } from './scene-conflict-dialog';
import { SceneCreateDialog } from './scene-create-dialog';
import { SceneInspector } from './scene-inspector';
import { ScenesLibrary } from './scenes-library';
import { useSceneLibrary } from './use-scene-library';
import { useSceneLibraryUrl } from './use-scene-library-url';

const PANEL_TABS = [
  ['properties', 'scenes.panelProperties'],
  ['scene', 'scenes.panelScene'],
  ['initiative', 'scenes.panelInitiative'],
] as const;

/**
 * ─── LANDMARK: SCENE EDITOR ───────────────────────────────────────────────
 * Вкладка «Сцены» стола мастера: библиотека глав/локаций и одиночных сцен,
 * обзор локации, полноэкранный просмотр и редактор с канвасом и инспектором.
 * Состояние редактора и канваса — в `use-scene-editor` (контроллер сцены),
 * библиотека и расстановка — в `use-scene-library` и `use-scene-placement-
 * actions`. Здесь остаётся разметка: библиотека, обзор, оверлей редактора и
 * диалоги, а также создание сцены с наследованием параметров локации.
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
    toast,
    readOnly,
    isTabletScreen,
    list,
    listError,
    roster,
    memberColors,
    loadList,
    applyList,
    setList,
    reorderScenes,
    scene,
    sceneLoading,
    editorOpen,
    viewerId,
    setViewerId,
    createOpen,
    setCreateOpen,
    panelOpen,
    setPanelOpen,
    panelTab,
    setPanelTab,
    overlayRef,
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
    selectAll,
    invertSelection,
    clearSelection,
    resetView,
    applyBoolean,
    deleteScene,
    showActive,
    active,
    overLimits,
    view,
    applyView,
    zoomBy,
    zoomTo,
  } = useSceneEditorController({ partyId, archived });
  // `resetView` возвращает вписывание (кнопка «Вписать» и контекстное меню),
  // а пресеты масштаба в «Руке» центрируют карту через `zoomTo`.
  // Редактор и просмотрщик читают тот же локальный режим устройства, что ТВ
  // и игрок: отдельной кнопки в редакторе нет, по умолчанию он тактический.
  const { mode: occlusionMode } = useOcclusionMode();
  const library = useSceneLibrary({
    partyId,
    readOnly,
    list,
    setList,
    applyList,
    reorderScenes,
  });
  const [focusLocationId, setFocusLocationId] = useState<string | null>(null);
  // Глубокий вход в редактор: `?tab=scenes&scene=<id>` открывает нужную сцену
  // (например, из экрана ведения). Адрес чистим сразу после открытия, чтобы
  // закрытие редактора и F5 не открывали его заново; неизвестный id просто
  // отбрасываем — список уже загружен.
  const searchParams = useSearchParams();
  const requestedSceneId = searchParams.get('scene');
  const handledSceneRef = useRef<string | null>(null);
  useEffect(() => {
    if (!requestedSceneId || list === null) return;
    if (handledSceneRef.current === requestedSceneId) return;
    handledSceneRef.current = requestedSceneId;
    const url = new URL(window.location.href);
    url.searchParams.delete('scene');
    window.history.replaceState(window.history.state, '', url);
    if (list.scenes.some((item) => item.id === requestedSceneId)) {
      openEditor(requestedSceneId);
    }
  }, [list, openEditor, requestedSceneId]);

  // Навигация вкладки (глава/обзор/просмотры) и скролл живут в адресе и
  // истории; хук держит слой просмотров и возвращает обёртки переходов.
  const {
    viewerLocation,
    navigationLibrary,
    openLocationViewer,
    closeLocationViewer,
    openViewerLocationOverview,
    closeLocationOverview,
    openSceneViewer,
    closeSceneViewer,
    openSceneEditor,
    closeViewerForEditor,
  } = useSceneLibraryUrl({
    list,
    library,
    viewerId,
    openViewer,
    setViewerId,
    openEditor,
    editorOpen,
  });
  // Просмотрщик держит на onClose эффект фокуса/overflow: ссылка стабильна.
  const closeViewer = useCallback(() => closeSceneViewer(), [closeSceneViewer]);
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
  if (list === null) {
    return (
      <div className="space-y-3" data-testid="scene-editor-loading">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const createContext = library.createContext;
  const createChapterName =
    createContext.kind === 'none' ? undefined : createContext.chapterName;
  const createLocationName =
    createContext.kind === 'location' ? createContext.locationName : undefined;
  const createLocationForDialog =
    createContext.kind === 'location' ? library.currentLocation : null;
  const createCanvas = createLocationForDialog
    ? { cols: createLocationForDialog.cols, rows: createLocationForDialog.rows }
    : undefined;

  /**
   * Создать сцену в контексте библиотеки/обзора. Размер (`cols`/`rows`) задан
   * пресетом диалога; в локации сцена наследует её размер клетки и фон и сразу
   * встаёт в свободную клетку, в главе — становится одиночной с дефолтной
   * сеткой. Ошибка расстановки после успешного создания не теряет сцену:
   * она открывается в редакторе, а причина показывается тостом.
   */
  const createScene = async (
    name: string,
    preset: SceneGridPreset,
  ): Promise<boolean> => {
    const locationForCreate =
      createContext.kind === 'location' ? library.currentLocation : null;
    if (createContext.kind === 'location') {
      if (!locationForCreate) {
        toast({
          variant: 'destructive',
          title: t('scenes.layoutErrorNotFound'),
        });
        return false;
      }
      if (locationForCreate.scenes.length >= SCENE_LIMITS.scenesPerLocation) {
        toast({
          variant: 'destructive',
          title: t('scenes.locationScenesLimit', {
            limit: SCENE_LIMITS.scenesPerLocation,
          }),
        });
        return false;
      }
      if (
        preset.cols > locationForCreate.cols ||
        preset.rows > locationForCreate.rows
      ) {
        toast({
          variant: 'destructive',
          title: t('scenes.gridPresetNoFit', {
            cols: locationForCreate.cols,
            rows: locationForCreate.rows,
          }),
        });
        return false;
      }
    }
    const locationErrorContext = locationForCreate
      ? {
          canvas: {
            cols: locationForCreate.cols,
            rows: locationForCreate.rows,
          },
          locationName: locationForCreate.name,
        }
      : undefined;
    try {
      const created = await createSceneForLayoutRequest(partyId, {
        name,
        grid: locationForCreate
          ? defaultLocationSceneGrid(locationForCreate, preset)
          : {
              cols: preset.cols,
              rows: preset.rows,
              unit: DEFAULT_GRID.unit,
              size: DEFAULT_GRID.size,
            },
        ...(locationForCreate
          ? { background: locationForCreate.background }
          : {}),
      });
      await library.refresh();
      try {
        if (createContext.kind === 'chapter') {
          const chapterId = createContext.chapterId;
          await library.placeScene(created.id, () => ({
            kind: 'chapter',
            chapterId,
          }));
        } else if (createContext.kind === 'location') {
          const locationId = createContext.locationId;
          await library.placeScene(created.id, (fresh) => {
            const location = fresh.locations.find(
              (item) => item.id === locationId,
            );
            if (!location) return null;
            const spot = freePlacementFor(fresh, locationId, {
              cols: created.grid.cols,
              rows: created.grid.rows,
            });
            return spot
              ? { kind: 'location', locationId, x: spot.x, y: spot.y }
              : null;
          });
        }
      } catch (error) {
        const notice = layoutErrorNotice(
          error,
          undefined,
          locationErrorContext,
        );
        toast({
          variant: 'destructive',
          title: t('scenes.saveError'),
          description: t(notice.key, notice.vars),
        });
      }
      openSceneEditor(created.id);
      return true;
    } catch (error) {
      const notice = layoutErrorNotice(error);
      toast({
        variant: 'destructive',
        title: t('scenes.saveError'),
        description: t(notice.key, notice.vars),
      });
      await loadList();
      return false;
    }
  };

  const createDialog = readOnly ? null : (
    <SceneCreateDialog
      open={createOpen}
      onOpenChange={setCreateOpen}
      onCreate={createScene}
      chapterName={createChapterName}
      locationName={createLocationName}
      canvas={createCanvas}
    />
  );

  // Переходы: маркеры на карте подписываются названием цели (если у портала
  // нет своей подписи), а секция «Переходы» предлагает только сцены той же
  // локации. Карта получает все сцены стола, чтобы не терять подпись даже у
  // цели, которой уже нет в списке.
  const portalTargetNames = Object.fromEntries(
    list.scenes.map((item) => [item.id, item.name]),
  );
  const portalTargets = scene?.locationId
    ? list.scenes
        .filter(
          (item) =>
            item.locationId === scene.locationId && item.id !== scene.id,
        )
        .map((item) => ({ id: item.id, name: item.name }))
    : [];

  if (editorOpen) {
    if (typeof document === 'undefined') return null;
    const locationOfScene = scene?.locationId
      ? (list.locations.find((item) => item.id === scene.locationId) ?? null)
      : null;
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
            className="-ml-2"
            onClick={() => void backToGallery()}
            data-testid="scene-editor-back"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
            {t('scenes.backToScenes')}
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
              selection={selection}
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

  if (library.currentLocation) {
    return (
      <SceneMemberColorsProvider roster={roster}>
        <div data-testid="scene-editor" className="space-y-3">
          {readOnly ? (
            <Alert>
              <AlertDescription>
                {archived ? t('scenes.archived') : t('scenes.mobileReadOnly')}
              </AlertDescription>
            </Alert>
          ) : null}
          <LocationOverview
            partyId={partyId}
            list={list}
            location={library.currentLocation}
            chapter={library.activeChapter}
            readOnly={readOnly}
            library={library}
            onBack={() => {
              setFocusLocationId(library.openLocationId);
              closeLocationOverview();
            }}
            onOpenEditor={openSceneEditor}
            onShowActive={(id) => void showActive(id)}
            onCreateScene={() => setCreateOpen(true)}
          />
          {createDialog}
        </div>
      </SceneMemberColorsProvider>
    );
  }

  return (
    <SceneMemberColorsProvider roster={roster}>
      <div data-testid="scene-editor" className="space-y-3">
        {readOnly ? (
          <Alert>
            <AlertDescription>
              {archived ? t('scenes.archived') : t('scenes.mobileReadOnly')}
            </AlertDescription>
          </Alert>
        ) : null}
        <DisplayLinkBox partyId={partyId} audience="gm" readOnly={readOnly} />
        <ScenesLibrary
          partyId={partyId}
          list={list}
          readOnly={readOnly}
          library={navigationLibrary}
          onOpenViewer={openSceneViewer}
          onOpenLocationViewer={openLocationViewer}
          onOpenEditor={openSceneEditor}
          onActivateScene={(id) => void showActive(id)}
          onDeleteScene={(id) => void deleteScene(id)}
          onCreateScene={() => setCreateOpen(true)}
          focusLocationId={focusLocationId}
          onFocusHandled={() => setFocusLocationId(null)}
        />
        {/* Просмотр локации монтируется раньше SceneViewer: портал сцены
            оказывается в body позже и с тем же z-50, поэтому сцена ложится
            поверх просмотра локации. */}
        {viewerLocation ? (
          <LocationViewer
            partyId={partyId}
            location={viewerLocation}
            scenes={list.scenes}
            activeSceneId={list.activeSceneId}
            onOpenScene={openSceneViewer}
            onOpenOverview={openViewerLocationOverview}
            onClose={closeLocationViewer}
          />
        ) : null}
        {viewerId !== null && scene?.id === viewerId ? (
          <SceneViewer
            scene={scene}
            memberColors={memberColors}
            occlusionMode={occlusionMode}
            onClose={closeViewer}
            onEdit={
              readOnly
                ? undefined
                : () => {
                    closeViewerForEditor();
                    openEditor(scene.id);
                  }
            }
          />
        ) : null}
        {createDialog}
      </div>
    </SceneMemberColorsProvider>
  );
}
