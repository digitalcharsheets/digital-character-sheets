'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { takeSceneDraft } from '@/components/scene/scene-draft-storage';
import {
  SCENE_VIEW_DEFAULT,
  SCENE_ZOOM_MAX,
  SCENE_ZOOM_MIN,
  type SceneSelection,
  type SceneTool,
  type SceneView,
} from '@/components/scene/scene-editor-types';
import { useSceneSave } from '@/components/scene/use-scene-save';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
import {
  duplicatePrimitives,
  duplicateTokens,
  insertPrimitives,
  mergePrimitives,
  primitiveIdsOf,
  removePrimitive,
  removeToken,
  reorderPrimitives,
  sceneIfMatch,
  sceneWithinLimits,
  subtractPrimitives,
  tokenIdsOf,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
} from '@/lib/scene';

import { useSceneData } from './use-scene-data';
import { useSceneShortcuts } from './use-scene-shortcuts';

/**
 * ─── LANDMARK: SCENE EDITOR CONTROLLER ───────────────────────────────────
 * Состояние и обработчики вкладки «Сцены»: сцена и сохрание, история
 * undo/redo, выделение и инструменты, горячие клавиши (в
 * `use-scene-shortcuts`), действия карточки. Список, папки и ростер — в
 * `use-scene-data`; JSX и панели остаются у компонента `SceneEditor`.
 */
export function useSceneEditorController({
  partyId,
  archived,
}: {
  partyId: string;
  archived: boolean;
}) {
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
  const [createFolder, setCreateFolder] = useState<string | undefined>(
    undefined,
  );
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<
    'properties' | 'scene' | 'initiative'
  >('properties');
  const focusBeforeEditor = useRef<HTMLElement | null>(null);
  const focusSceneIdRef = useRef<string | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const {
    list,
    setList,
    listError,
    setListError,
    selectedId,
    setSelectedId,
    roster,
    setRoster,
    memberColors,
    applyList,
    loadList,
    persistSceneOrder,
    reorderScenes,
    moveSceneToFolder,
  } = useSceneData(partyId);

  const [scene, setScene] = useState<SceneRecord | null>(null);
  const [sceneLoading, setSceneLoading] = useState(false);
  const [tool, setTool] = useState<SceneTool>('select');
  const [activeRole, setActiveRole] = useState<ScenePrimitiveRole>('floor');
  const [views, setViews] = useState<Record<string, SceneView>>({});
  const [selection, setSelection] = useState<SceneSelection>(null);
  const clipboardRef = useRef<ScenePrimitive[]>([]);
  const [conflictRemote, setConflictRemote] = useState<SceneRecord | null>(
    null,
  );
  const [undo, setUndo] = useState<SceneRecord[]>([]);
  const [redo, setRedo] = useState<SceneRecord[]>([]);

  const handleSaved = useCallback((saved: SceneRecord) => {
    setConflictRemote(null);
    setScene((current) =>
      current && current.id === saved.id
        ? { ...current, rev: saved.rev, updatedAt: saved.updatedAt }
        : current,
    );
    setList((current) =>
      current
        ? {
            ...current,
            scenes: current.scenes.map((item) =>
              item.id === saved.id
                ? {
                    ...item,
                    name: saved.name,
                    grid: saved.grid,
                    background: saved.background,
                    rev: saved.rev,
                    updatedAt: saved.updatedAt,
                    primitiveCount: saved.primitives.length,
                    tokenCount: saved.tokens.length,
                    visibleTokenCount: saved.tokens.filter(
                      (token) => token.visible,
                    ).length,
                    visibleToPlayers: saved.visibleToPlayers,
                    ...(saved.folder === undefined
                      ? { folder: undefined }
                      : { folder: saved.folder }),
                  }
                : item,
            ),
          }
        : current,
    );
  }, []);

  const handleConflict = useCallback((remote: SceneRecord) => {
    setConflictRemote(remote);
  }, []);

  const handleSaveError = useCallback(() => {
    toast({ variant: 'destructive', title: t('scenes.saveError') });
  }, [t, toast]);

  const saveController = useSceneSave({
    partyId,
    scene,
    readOnly,
    onSaved: handleSaved,
    onConflict: handleConflict,
    onError: handleSaveError,
  });
  // Стабильные методы контроллера: сам объект статуса пересоздаётся при
  // каждом изменении, поэтому им нельзя быть зависимостью загрузки сцены —
  // иначе `loadScene` в эффекте зацикливал бы GET.
  const { markDirty, reset: resetSceneSave, saveNow } = saveController;

  const openViewer = useCallback((id: string) => {
    setSelectedId(id);
    setViewerId(id);
  }, []);

  const openEditor = useCallback((id: string) => {
    focusBeforeEditor.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    focusSceneIdRef.current = id;
    setSelectedId(id);
    setEditorOpen(true);
  }, []);

  const backToGallery = useCallback(async (): Promise<void> => {
    if (!readOnly && saveController.dirty) {
      const saved = await saveController.saveNow();
      if (!saved) return;
    }
    setEditorOpen(false);
    window.setTimeout(() => {
      // Галерея размонтируется на время редактора, поэтому прежний DOM-узел
      // уже мёртв: возвращаем фокус на карточку той же сцены в новой разметке.
      const sceneId = focusSceneIdRef.current;
      const card =
        sceneId === null
          ? null
          : document.querySelector<HTMLElement>(
              `[data-scene-id="${sceneId}"] [data-testid="scene-gallery-open"]`,
            );
      (card ?? focusBeforeEditor.current)?.focus();
    }, 0);
  }, [readOnly, saveController]);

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
          '[role="alertdialog"], [data-shape-editor], [data-label-editor], [data-polygon-active="true"]',
        )
      ) {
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
  }, [backToGallery, editorOpen, tool]);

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

  const loadScene = useCallback(
    async (sceneId: string) => {
      setSceneLoading(true);
      try {
        const response = await fetch(
          `/api/parties/${partyId}/scenes/${sceneId}`,
          { cache: 'no-store' },
        );
        if (response.status === 404) {
          await loadList();
          setScene(null);
          return;
        }
        if (!response.ok) throw new Error(`scene ${response.status}`);
        const body = (await response.json()) as { scene?: SceneRecord };
        if (!body.scene) throw new Error('scene is empty');
        setScene(body.scene);
        resetSceneSave(body.scene);
        // Черновик, отданный sessionStorage при размонтировании редактора
        // (переход на другую вкладку стола), возвращаем только если он
        // относится к той же версии сцены, что уже на сервере.
        const restored = takeSceneDraft(partyId, sceneId);
        if (
          restored &&
          restored.id === body.scene.id &&
          restored.rev === body.scene.rev
        ) {
          setScene(restored);
          markDirty(restored);
          toast({ title: t('scenes.draftRestored') });
        }
        setConflictRemote(null);
        setUndo([]);
        setRedo([]);
        setSelection(null);
      } catch {
        toast({ variant: 'destructive', title: t('scenes.loadError') });
      } finally {
        setSceneLoading(false);
      }
    },
    [loadList, markDirty, partyId, resetSceneSave, t, toast],
  );

  useEffect(() => {
    const kickoff = window.setTimeout(() => {
      if (!selectedId) {
        setScene(null);
        return;
      }
      void loadScene(selectedId);
    }, 0);
    return () => window.clearTimeout(kickoff);
  }, [loadScene, selectedId]);

  const mutate = useCallback(
    (next: SceneRecord) => {
      if (readOnly) return;
      markDirty(next);
      setScene((current) => {
        if (!current) return current;
        setUndo((stack) => [...stack.slice(-99), current]);
        setRedo([]);
        return next;
      });
    },
    [markDirty, readOnly],
  );

  const undoEdit = useCallback(() => {
    setUndo((stack) => {
      const previous = stack[stack.length - 1];
      if (!previous) return stack;
      markDirty(previous);
      setScene((current) => {
        if (current) setRedo((redoStack) => [...redoStack, current]);
        return previous;
      });
      return stack.slice(0, -1);
    });
  }, [markDirty]);

  const redoEdit = useCallback(() => {
    setRedo((stack) => {
      const next = stack[stack.length - 1];
      if (!next) return stack;
      markDirty(next);
      setScene((current) => {
        if (current) setUndo((undoStack) => [...undoStack.slice(-99), current]);
        return next;
      });
      return stack.slice(0, -1);
    });
  }, [markDirty]);

  const deleteSelection = useCallback(() => {
    if (!scene || !selection) return;
    const primitiveIds = primitiveIdsOf(selection);
    const tokenIds = tokenIdsOf(selection);
    if (primitiveIds.length === 1 && tokenIds.length === 0) {
      mutate(removePrimitive(scene, primitiveIds[0]));
    } else if (tokenIds.length === 1 && primitiveIds.length === 0) {
      mutate(removeToken(scene, tokenIds[0]));
    } else {
      const primitives = new Set(primitiveIds);
      const tokens = new Set(tokenIds);
      mutate({
        ...scene,
        primitives: scene.primitives.filter(
          (primitive) => !primitives.has(primitive.id),
        ),
        tokens: scene.tokens.filter((token) => !tokens.has(token.id)),
      });
    }
    setSelection(null);
  }, [mutate, scene, selection]);

  const applySelectionRole = useCallback(
    (role: ScenePrimitiveRole) => {
      if (!scene) return;
      const ids = new Set(primitiveIdsOf(selection));
      if (ids.size === 0) return;
      mutate({
        ...scene,
        primitives: scene.primitives.map((primitive) =>
          ids.has(primitive.id) ? { ...primitive, role } : primitive,
        ),
      });
    },
    [mutate, scene, selection],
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

  const selectedPrimitives = useCallback((): ScenePrimitive[] => {
    if (!scene) return [];
    const ids = new Set(primitiveIdsOf(selection));
    return scene.primitives.filter((primitive) => ids.has(primitive.id));
  }, [scene, selection]);

  const copySelection = useCallback(() => {
    clipboardRef.current = structuredClone(selectedPrimitives());
  }, [selectedPrimitives]);

  const pasteClipboard = useCallback(() => {
    if (!scene || clipboardRef.current.length === 0) return;
    const { scene: next, ids } = insertPrimitives(scene, clipboardRef.current);
    mutate(next);
    setSelection({ kind: 'primitive', ids });
  }, [mutate, scene]);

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
  }, [mutate, scene, selection]);

  const applyBoolean = (kind: 'merge' | 'subtract') => {
    if (!scene) return;
    const ids = primitiveIdsOf(selection);
    if (ids.length < 2) return;
    const result =
      kind === 'merge'
        ? mergePrimitives(scene, ids)
        : subtractPrimitives(scene, ids);
    if (!result) {
      toast({ variant: 'destructive', title: t('scenes.booleanFailed') });
      return;
    }
    const before = new Set(scene.primitives.map((primitive) => primitive.id));
    const created = result.primitives
      .filter((primitive) => !before.has(primitive.id))
      .map((primitive) => primitive.id);
    mutate(result);
    setSelection(
      created.length === 0 ? null : { kind: 'primitive', ids: created },
    );
  };

  useSceneShortcuts({
    readOnly,
    saveNow,
    undoEdit,
    redoEdit,
    mutate,
    deleteSelection,
    copySelection,
    pasteClipboard,
    duplicateSelection,
    setTool,
    tool,
    scene,
    selection,
    setSelection,
  });

  const createScene = async (
    name: string,
    folder?: string,
  ): Promise<boolean> => {
    try {
      const response = await fetch(`/api/parties/${partyId}/scenes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!response.ok) throw new Error(`create scene ${response.status}`);
      const body = (await response.json()) as { scene?: SceneRecord };
      if (!body.scene) throw new Error('create scene: empty response');
      let created = body.scene;
      // Папка не входит в POST (контракт создания) и сохраняется отдельным
      // PATCH. Если он упал, сцена уже создана: не теряем её и открываем
      // редактор, где папку можно выставить ещё раз.
      if (folder) {
        try {
          const moved = await fetch(
            `/api/parties/${partyId}/scenes/${created.id}`,
            {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json',
                'If-Match': sceneIfMatch(created.rev),
              },
              body: JSON.stringify({ folder }),
            },
          );
          if (!moved.ok) throw new Error(`move scene ${moved.status}`);
          const movedBody = (await moved.json()) as { scene?: SceneRecord };
          if (movedBody.scene) created = movedBody.scene;
        } catch {
          toast({ variant: 'destructive', title: t('scenes.saveError') });
        }
      }
      await loadList();
      setSelectedId(created.id);
      setEditorOpen(true);
      return true;
    } catch {
      toast({ variant: 'destructive', title: t('scenes.saveError') });
      await loadList();
      return false;
    }
  };

  const deleteScene = async (id: string) => {
    try {
      const response = await fetch(`/api/parties/${partyId}/scenes/${id}`, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error(`delete scene ${response.status}`);
      if (viewerId === id) setViewerId(null);
      if (scene?.id === id) {
        setScene(null);
        setEditorOpen(false);
      }
      setSelectedId((current) => (current === id ? null : current));
      await loadList();
    } catch {
      toast({ variant: 'destructive', title: t('scenes.saveError') });
    }
  };

  const showActive = async (id: string) => {
    if (list?.activeSceneId === id) return;
    const previous = list?.activeSceneId ?? null;
    // Оптимистично: переключение сцены — быстрый жест во время игры, и ждать
    // ответа сервера, чтобы подсветить кружок, незачем.
    setList((current) =>
      current ? { ...current, activeSceneId: id } : current,
    );
    try {
      const response = await fetch(`/api/parties/${partyId}/active-scene`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sceneId: id }),
      });
      if (!response.ok) throw new Error(`active scene ${response.status}`);
    } catch {
      setList((current) =>
        current ? { ...current, activeSceneId: previous } : current,
      );
      toast({ variant: 'destructive', title: t('scenes.saveError') });
    }
  };

  const active = scene ? list?.activeSceneId === scene.id : false;
  const overLimits = scene ? !sceneWithinLimits(scene) : false;
  const view = scene
    ? (views[scene.id] ?? SCENE_VIEW_DEFAULT)
    : SCENE_VIEW_DEFAULT;

  const applyView = useCallback(
    (next: SceneView) => {
      if (!scene) return;
      setViews((current) => ({ ...current, [scene.id]: next }));
    },
    [scene],
  );

  const zoomBy = (factor: number) => {
    if (!scene) return;
    const zoom = Math.min(
      SCENE_ZOOM_MAX,
      Math.max(SCENE_ZOOM_MIN, view.zoom * factor),
    );
    applyView({ ...view, zoom });
  };

  return {
    t,
    toast,
    readOnly,
    isSmallScreen,
    isTabletScreen,
    list,
    setList,
    listError,
    setListError,
    selectedId,
    setSelectedId,
    roster,
    setRoster,
    memberColors,
    applyList,
    loadList,
    persistSceneOrder,
    reorderScenes,
    moveSceneToFolder,
    scene,
    setScene,
    sceneLoading,
    editorOpen,
    setEditorOpen,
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
    focusBeforeEditor,
    focusSceneIdRef,
    overlayRef,
    tool,
    setTool,
    activeRole,
    setActiveRole,
    views,
    selection,
    setSelection,
    conflictRemote,
    setConflictRemote,
    undo,
    setUndo,
    redo,
    setRedo,
    saveController,
    markDirty,
    resetSceneSave,
    saveNow,
    openViewer,
    openEditor,
    backToGallery,
    loadScene,
    mutate,
    undoEdit,
    redoEdit,
    deleteSelection,
    applySelectionRole,
    moveSelectionLayer,
    selectedPrimitives,
    copySelection,
    pasteClipboard,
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
  };
}
