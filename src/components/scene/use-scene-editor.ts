'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { clearSceneDraft } from '@/components/scene/scene-draft-storage';
import {
  type ScenePanelTab,
  type SceneSelection,
  type SceneTool,
} from '@/components/scene/scene-editor-types';
import { pruneSelectionToScene } from '@/components/scene/scene-selection-prune';
import { useSceneClipboard } from '@/components/scene/use-scene-clipboard';
import { useSceneSelectionActions } from '@/components/scene/use-scene-selection-actions';
import {
  useSceneSession,
  type SceneSession,
} from '@/components/scene/use-scene-session';
import { useSceneToolOptions } from '@/components/scene/use-scene-tool-options';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
import {
  duplicatePrimitives,
  duplicateTokens,
  primitiveIdsOf,
  removePrimitive,
  removeTokens,
  reorderPrimitives,
  sceneWithinLimits,
  tokenIdsOf,
  type ScenePrimitiveRole,
  type SceneRecord,
} from '@/lib/scene';

import { deleteSceneRequest } from './scene-client';
import { useSceneShortcuts } from './use-scene-shortcuts';

/**
 * ─── LANDMARK: SCENE EDITOR CONTROLLER ───────────────────────────────────
 * Состояние и обработчики вкладки «Сцены»: сцена и сохрание, история
 * undo/redo, выделение и инструменты, горячие клавиши (в
 * `use-scene-shortcuts`), действия карточки. Список и ростер — в
 * `use-scene-data`; JSX и панели остаются у компонента `SceneEditor`.
 */
export function useSceneEditorController({
  partyId,
  archived,
  initialSceneId = null,
}: {
  partyId: string;
  archived: boolean;
  /** Сцена из URL мастерской; в старой вкладке обычно null. */
  initialSceneId?: string | null;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { isSmallScreen } = useViewportFlags();
  const readOnly = archived || isSmallScreen;
  const handleActiveError = useCallback(() => {
    toast({ variant: 'destructive', title: t('scenes.saveError') });
  }, [t, toast]);
  const session = useSceneSession({
    partyId,
    mode: 'edit',
    readOnly,
    initialSceneId,
    onActiveError: handleActiveError,
  });
  return useSceneEditorControllerWithSession(session, { partyId, archived });
}

/**
 * Редактор на уже созданном сеансе — для мастерской, где сеанс общий с
 * ведением. Автономный `useSceneEditorController` создаёт сеанс сам.
 */
export function useSceneEditorControllerWithSession(
  session: SceneSession,
  {
    partyId,
    archived,
  }: {
    partyId: string;
    archived: boolean;
  },
) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { isSmallScreen, isTabletScreen } = useViewportFlags();
  const readOnly = archived || isSmallScreen;
  // Витрина сцен — единственный режим вкладки: полноэкранный редактор
  // открывается карточкой и закрывается сохранением черновика. `viewerId`
  // отличает read-only просмотр от редактора.
  const [editorOpen, setEditorOpen] = useState(false);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<ScenePanelTab>('properties');
  const focusBeforeEditor = useRef<HTMLElement | null>(null);
  const focusSceneIdRef = useRef<string | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const [selection, setSelection] = useState<SceneSelection>(null);
  const [undo, setUndo] = useState<SceneRecord[]>([]);
  const [redo, setRedo] = useState<SceneRecord[]>([]);
  /**
   * Стеки для обработчиков и побочных эффектов. Мутации меняют их синхронно
   * вместе с state: побочные эффекты (push в undo, markDirty) нельзя держать
   * внутри setState-апдейтеров — в StrictMode/concurrent апдейтер выполняется
   * дважды и плодит дубли.
   */
  const undoRef = useRef<SceneRecord[]>([]);
  const redoRef = useRef<SceneRecord[]>([]);

  const applyStacks = useCallback(
    (nextUndo: SceneRecord[], nextRedo: SceneRecord[]) => {
      undoRef.current = nextUndo;
      redoRef.current = nextRedo;
      setUndo(nextUndo);
      setRedo(nextRedo);
    },
    [],
  );
  const clearForSceneSwitch = useCallback(() => {
    applyStacks([], []);
    setSelection(null);
  }, [applyStacks]);
  const { setSceneSwitch, ...rest } = session;
  const {
    list,
    setList,
    listError,
    applyList,
    loadList,
    reorderScenes,
    roster,
    memberColors,
    sceneId: selectedId,
    setSceneId: setSelectedId,
    scene,
    sceneRef,
    sceneLoading,
    loadScene,
    showActive,
    views,
    view,
    applyView,
    forgetView,
    zoomBy,
    zoomTo,
    resetView,
    saveController,
    markDirty,
    saveNow,
    flushSave,
    stashDraft,
    conflictRemote,
    setConflictRemote,
    applyScene,
  } = rest;
  const resetSceneSave = saveController.reset;

  useEffect(() => {
    setSceneSwitch(clearForSceneSwitch);
    return () => setSceneSwitch(undefined);
  }, [clearForSceneSwitch, setSceneSwitch]);

  const [tool, setTool] = useState<SceneTool>('select');
  const [activeRole, setActiveRole] = useState<ScenePrimitiveRole>('floor');
  const toolOptions = useSceneToolOptions();

  const openPanel = useCallback(
    (tab: ScenePanelTab, focusSelector?: string) => {
      setPanelTab(tab);
      if (isTabletScreen) setPanelOpen(true);
      window.setTimeout(() => {
        const root = overlayRef.current;
        if (!root) return;
        const target = focusSelector
          ? root.querySelector<HTMLElement>(focusSelector)
          : root.querySelector<HTMLElement>(
              '[data-testid="scene-properties-panel"] [role="tab"][aria-selected="true"]',
            );
        target?.focus();
      }, 0);
    },
    [isTabletScreen],
  );

  // Сцена другой карточки не должна мелькать под открывающимся просмотром
  // или редактором: до ответа GET показываем загрузку, а не чужой документ.
  const clearSceneForSwitch = useCallback(
    (id: string) => {
      if (sceneRef.current && sceneRef.current.id !== id) {
        // Черновик старой сцены — в sessionStorage до загрузки новой: если
        // GET упадёт, правки не пропадут при возврате.
        stashDraft();
        applyScene(null);
        applyStacks([], []);
        setSelection(null);
      }
    },
    [applyScene, applyStacks, stashDraft],
  );

  const openViewer = useCallback(
    (id: string) => {
      clearSceneForSwitch(id);
      setSelectedId(id);
      setViewerId(id);
      // Повторный клик по той же карточке после ошибки загрузки не меняет
      // selectedId, поэтому эффект ниже не перезапустится: грузим явно.
      if (selectedId === id && sceneRef.current?.id !== id) void loadScene(id);
    },
    [clearSceneForSwitch, loadScene, selectedId, setSelectedId],
  );

  const openEditor = useCallback(
    (id: string) => {
      focusBeforeEditor.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      focusSceneIdRef.current = id;
      clearSceneForSwitch(id);
      setSelectedId(id);
      setEditorOpen(true);
      if (selectedId === id && sceneRef.current?.id !== id) void loadScene(id);
    },
    [clearSceneForSwitch, loadScene, selectedId, setSelectedId],
  );

  const backToGallery = useCallback(async (): Promise<void> => {
    // Во время saving `dirty` уже false, но PATCH ещё в полёте: «Готово»/Esc
    // обязаны дождаться его (и досылки правок, пришедших в полёте), иначе
    // галерея получит старую rev, а ошибка сохранения потеряется.
    if (!(await flushSave())) return;
    // Сохранение сцены двигает `scenesRev`, а библиотека и обзор шлют его в
    // `If-Match` следующей мутации раскладки. Перечитываем список до
    // возврата, иначе первое же перетаскивание получило бы `rev_mismatch`.
    await loadList();
    setEditorOpen(false);
    window.setTimeout(() => {
      // Библиотека/обзор размонтируются на время редактора, поэтому прежний
      // DOM-узел уже мёртв: возвращаем фокус на ту же сцену в новой разметке.
      // В библиотеке это карточка, в обзоре локации — кнопка правки строки.
      const sceneId = focusSceneIdRef.current;
      const card =
        sceneId === null
          ? null
          : document.querySelector<HTMLElement>(
              `[data-scene-id="${sceneId}"] [data-testid="scene-gallery-open"], [data-testid="location-scene-row"][data-scene-id="${sceneId}"] [data-testid="location-scene-edit"]`,
            );
      (card ?? focusBeforeEditor.current)?.focus();
    }, 0);
  }, [flushSave, loadList]);

  // Полноэкранный редактор: блокируем прокрутку страницы и закрываем по Esc
  // с тем же сохранением, что и кнопка «Готово».
  useEffect(() => {
    if (!editorOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.closest('input, textarea, select') || target.isContentEditable)
      ) {
        return;
      }
      // Открытый диалог (конфликт/несохранённый черновик) обрабатывает Esc сам;
      // так же поступают inline-редакторы подписи, мини-панель фигуры и полигон.
      if (
        document.querySelector(
          '[role="alertdialog"], [data-shape-editor], [data-label-editor], [data-polygon-active="true"], [data-scene-context-menu]',
        )
      ) {
        return;
      }
      if (isTabletScreen && panelOpen) {
        event.preventDefault();
        setPanelOpen(false);
        return;
      }
      if (tool === 'hand') {
        event.preventDefault();
        setTool('select');
        return;
      }
      void backToGallery();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [backToGallery, editorOpen, isTabletScreen, panelOpen, tool]);

  // Фокус не уходит из полноэкранного редактора в интерфейс под ним.
  useEffect(() => {
    if (!editorOpen) return;
    const root = overlayRef.current;
    if (!root) return;
    const focusables = () =>
      Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
    const first = root.querySelector<HTMLElement>(
      '[data-testid="scene-editor-back"]',
    );
    first?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) return;
      const current = document.activeElement;
      const index = items.indexOf(current as HTMLElement);
      if (event.shiftKey && (index <= 0 || current === root)) {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (!event.shiftKey && index === items.length - 1) {
        event.preventDefault();
        items[0].focus();
      }
    };
    root.addEventListener('keydown', onKeyDown);
    return () => root.removeEventListener('keydown', onKeyDown);
  }, [editorOpen]);

  const mutate = useCallback(
    (next: SceneRecord) => {
      if (readOnly) return;
      const current = sceneRef.current;
      // No-op (например, сдвиг у края или повторная группировка) не должен
      // помечать сцену грязной и добавлять пустой шаг undo.
      if (!current || next === current) return;
      markDirty(next);
      applyScene(next);
      applyStacks([...undoRef.current.slice(-99), current], []);
    },
    [applyScene, applyStacks, markDirty, readOnly],
  );

  const selectionActions = useSceneSelectionActions({
    scene,
    selection,
    setSelection,
    mutate,
    knifeMode: toolOptions.knifeMode,
    knifeWindowSize: toolOptions.knifeWindowSize,
  });

  const undoEdit = useCallback(() => {
    const current = sceneRef.current;
    const previous = undoRef.current[undoRef.current.length - 1];
    if (!current || !previous) return;
    markDirty(previous);
    applyScene(previous);
    setSelection((current) => pruneSelectionToScene(previous, current));
    applyStacks(undoRef.current.slice(0, -1), [
      ...redoRef.current.slice(-99),
      current,
    ]);
  }, [applyScene, applyStacks, markDirty]);

  const redoEdit = useCallback(() => {
    const current = sceneRef.current;
    const next = redoRef.current[redoRef.current.length - 1];
    if (!current || !next) return;
    markDirty(next);
    applyScene(next);
    setSelection((current) => pruneSelectionToScene(next, current));
    applyStacks(
      [...undoRef.current.slice(-99), current],
      redoRef.current.slice(0, -1),
    );
  }, [applyScene, applyStacks, markDirty]);

  const deleteSelection = useCallback(() => {
    if (!scene || !selection) return;
    const primitiveIds = primitiveIdsOf(selection);
    const tokenIds = tokenIdsOf(selection);
    if (primitiveIds.length === 1 && tokenIds.length === 0) {
      mutate(removePrimitive(scene, primitiveIds[0]));
    } else if (primitiveIds.length === 0 && tokenIds.length > 0) {
      // Удаление токена чистит и его строки/текущий ход в инициативе: иначе
      // следующее сохранение отклоняется как ссылка на неизвестный токен.
      mutate(removeTokens(scene, tokenIds));
    } else {
      const primitives = new Set(primitiveIds);
      const withoutTokens = removeTokens(scene, tokenIds);
      mutate({
        ...withoutTokens,
        primitives: withoutTokens.primitives.filter(
          (primitive) => !primitives.has(primitive.id),
        ),
      });
    }
    setSelection(null);
  }, [mutate, scene, selection]);

  const applySelectionRole = useCallback(
    (role: ScenePrimitiveRole) => {
      const current = sceneRef.current;
      if (!current) return;
      const ids = new Set(primitiveIdsOf(selection));
      if (ids.size === 0) return;
      mutate({
        ...current,
        primitives: current.primitives.map((primitive) =>
          // У подписи нет роли поверхности: иначе `'role' in primitive`
          // становилось бы истинным и пунктир/его шаг писались бы в label.
          ids.has(primitive.id) && primitive.kind !== 'label'
            ? { ...primitive, role }
            : primitive,
        ),
      });
    },
    [mutate, selection],
  );

  const moveSelectionLayer = useCallback(
    (direction: 'forward' | 'backward') => {
      if (!scene) return;
      const ids = primitiveIdsOf(selection);
      if (ids.length === 0) return;
      mutate(reorderPrimitives(scene, ids, direction));
    },
    [mutate, scene, selection],
  );

  // Буфер обмена (системный JSON + in-memory запас) и «свой стол» — в
  // отдельном хуке: контроллер только пробрасывает сцену/выделение/mutate.
  const { copySelection, pasteClipboard } = useSceneClipboard({
    partyId,
    sceneRef,
    selection,
    readOnly,
    mutate,
    setSelection,
  });

  const duplicateSelection = useCallback(() => {
    if (!scene || !selection) return;
    const tokenIds = tokenIdsOf(selection);
    const primitiveIds = primitiveIdsOf(selection);
    let next = scene;
    const tokens = tokenIds.length > 0 ? duplicateTokens(next, tokenIds) : null;
    if (tokens) next = tokens.scene;
    const primitives =
      primitiveIds.length > 0 ? duplicatePrimitives(next, primitiveIds) : null;
    if (primitives) next = primitives.scene;
    if (!tokens && !primitives) return;
    if (!sceneWithinLimits(next)) {
      toast({ variant: 'destructive', title: t('scenes.actionLimit') });
      return;
    }
    mutate(next);
    if (tokens && primitives) {
      setSelection({
        kind: 'mixed',
        primitiveIds: primitives.ids,
        tokenIds: tokens.ids,
      });
    } else if (tokens) {
      setSelection(
        tokens.ids.length === 1
          ? { kind: 'token', id: tokens.ids[0] }
          : { kind: 'mixed', primitiveIds: [], tokenIds: tokens.ids },
      );
    } else if (primitives) {
      setSelection({ kind: 'primitive', ids: primitives.ids });
    }
  }, [mutate, scene, selection, t, toast]);

  useSceneShortcuts({
    // Горячие клавиши живут только в открытом полноэкранном редакторе: в
    // галерее и поверх read-only просмотрщика они меняли бы сцену скрытно.
    readOnly: readOnly || !editorOpen,
    saveNow,
    undoEdit,
    redoEdit,
    mutate,
    deleteSelection,
    copySelection,
    pasteClipboard,
    duplicateSelection,
    selectAll: selectionActions.selectAll,
    groupSelection: selectionActions.groupSelection,
    ungroupSelection: selectionActions.ungroupSelection,
    setTool,
    tool,
    scene,
    selection,
    setSelection,
    // На планшете открытая панель свойств — верхний слой: Esc сначала
    // закрывает её, затем «руку», затем редактор.
    panelOpen: isTabletScreen && panelOpen,
  });

  const deleteScene = async (id: string) => {
    try {
      await deleteSceneRequest(partyId, id);
      clearSceneDraft(partyId, id);
      forgetView(id);
      if (viewerId === id) setViewerId(null);
      if (sceneRef.current?.id === id) {
        applyScene(null);
        resetSceneSave(null);
        applyStacks([], []);
        setSelection(null);
        setEditorOpen(false);
      }
      setSelectedId((current) => (current === id ? null : current));
      await loadList();
    } catch {
      toast({ variant: 'destructive', title: t('scenes.saveError') });
    }
  };

  const active = scene ? list?.activeSceneId === scene.id : false;
  const overLimits = scene ? !sceneWithinLimits(scene) : false;

  return {
    t,
    toast,
    readOnly,
    isSmallScreen,
    isTabletScreen,
    list,
    setList,
    listError,
    selectedId,
    setSelectedId,
    roster,
    memberColors,
    applyList,
    loadList,
    reorderScenes,
    scene,
    sceneLoading,
    editorOpen,
    setEditorOpen,
    viewerId,
    setViewerId,
    createOpen,
    setCreateOpen,
    panelOpen,
    setPanelOpen,
    panelTab,
    setPanelTab,
    focusBeforeEditor,
    focusSceneIdRef,
    overlayRef,
    tool,
    setTool,
    activeRole,
    setActiveRole,
    ...toolOptions,
    views,
    selection,
    setSelection,
    conflictRemote,
    setConflictRemote,
    undo,
    redo,
    saveController,
    markDirty,
    resetSceneSave,
    saveNow,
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
    ...selectionActions,
    deleteScene,
    showActive,
    active,
    overLimits,
    view,
    applyView,
    zoomBy,
    zoomTo,
    resetView,
  };
}

export type SceneEditorController = ReturnType<typeof useSceneEditorController>;
