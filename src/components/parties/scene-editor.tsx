'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';

import { ChevronLeft, Play } from 'lucide-react';

import { SceneMemberColorsProvider } from '@/components/scene/scene-member-colors';
import { SceneViewer } from '@/components/scene/scene-viewer';
import { useOcclusionMode } from '@/components/scene/use-occlusion-mode';
import { useSceneEditorController } from '@/components/scene/use-scene-editor';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

import { sceneRunPath } from './gm-run-routes';
import { LocationOverview } from './location-overview';
import { LocationViewer } from './location-viewer';
import { SceneCreateDialog } from './scene-create-dialog';
import { SceneEditorPane } from './scene-editor-pane';
import { ScenesLibrary } from './scenes-library';
import { useSceneLibrary } from './use-scene-library';
import { useSceneLibraryUrl } from './use-scene-library-url';
import { useSceneSceneActions } from './use-scene-scene-actions';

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
  const controller = useSceneEditorController({ partyId, archived });
  const {
    t,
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
    copySelection,
    pasteClipboard,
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
  } = controller;
  // `resetView` возвращает вписывание (кнопка «Вписать» и контекстное меню),
  // а пресеты масштаба в «Руке» центрируют карту через `zoomTo`.
  // Редактор и просмотрщик читают тот же локальный режим устройства, что ТВ
  // и игрок: отдельной кнопки в редакторе нет, по умолчанию он тактический.
  const { mode: occlusionMode, toggle: toggleOcclusion } = useOcclusionMode();
  const router = useRouter();
  const [runBusy, setRunBusy] = useState(false);
  // «Вести игру» из редактора/просмотра: дожидаемся сохранения (как
  // «Готово»), при ошибке/конфликте остаёмся на месте — навигация не должна
  // уносить несохранённую сцену в ведение.
  const openRun = useCallback(async () => {
    if (readOnly || !scene || runBusy) return;
    setRunBusy(true);
    try {
      if (saveController.dirty || saveController.saving) {
        const saved = await saveController.saveNow();
        if (!saved) return;
      }
      router.push(sceneRunPath(partyId, scene.id));
    } finally {
      setRunBusy(false);
    }
  }, [partyId, readOnly, router, runBusy, saveController, scene]);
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
  // Создание из шаблона и дублирование сцены: POST + PATCH + размещение —
  // в отдельном хуке, чтобы оркестратор не превышал бюджет строк.
  const { createScene, duplicateScene } = useSceneSceneActions({
    partyId,
    readOnly,
    list,
    createContext: library.createContext,
    library,
    openSceneEditor,
    loadList,
  });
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
            <p className="text-muted-foreground text-11px">
              {t('scenes.overlayHint')}
            </p>
          </div>
          {/* В тёмной теме `text-primary` на карточке даёт 2.78:1; мягкий
              primary-foreground читается во всех темах и остаётся акцентом. */}
          <span
            className={cn(
              'text-11px ml-2 hidden rounded-full px-2 py-1 font-semibold sm:inline-flex',
              saveController.saving
                ? 'bg-muted text-muted-foreground'
                : saveController.dirty
                  ? 'bg-secondary text-secondary-foreground'
                  : 'bg-primary/10 text-primary-soft-foreground',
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
            {!readOnly ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={overLimits || saveController.saving || runBusy}
                onClick={() => void openRun()}
                aria-label={t('scenes.runSceneNamed', {
                  name: scene?.name ?? '',
                })}
                title={t('scenes.runSceneNamed', {
                  name: scene?.name ?? '',
                })}
                data-testid="scene-editor-run"
              >
                <Play className="h-4 w-4" aria-hidden />
                <span className="hidden lg:inline">{t('scenes.runScene')}</span>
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

        <SceneEditorPane
          partyId={partyId}
          controller={controller}
          occlusionMode={occlusionMode}
          onDuplicateScene={(id) => void duplicateScene(id)}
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
        <ScenesLibrary
          partyId={partyId}
          list={list}
          readOnly={readOnly}
          library={navigationLibrary}
          onOpenViewer={openSceneViewer}
          onOpenLocationViewer={openLocationViewer}
          onOpenEditor={openSceneEditor}
          onActivateScene={(id, nextActive) =>
            void showActive(nextActive ? id : null)
          }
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
            onToggleOcclusion={readOnly ? undefined : toggleOcclusion}
            onRun={readOnly ? undefined : () => void openRun()}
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
