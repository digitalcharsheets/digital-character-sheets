'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
import {
  canBoolean,
  mergePrimitives,
  subtractPrimitives,
} from '@/lib/parties/scene-boolean';
import {
  duplicatePrimitives,
  duplicateTokens,
  insertPrimitives,
  removePrimitive,
  removeToken,
  reorderPrimitives,
  scenePointCount,
  sceneWithinLimits,
} from '@/lib/parties/scene-edit';
import { SCENE_LIMITS } from '@/lib/parties/scene-limits';
import { sceneIfMatch } from '@/lib/parties/scene-save-body';
import {
  primitiveIdsOf,
  tokenIdsOf,
  translateSelectionInGrid,
} from '@/lib/parties/scene-selection';
import type {
  ScenePrimitive,
  ScenePrimitiveRole,
  SceneRecord,
  SceneSummaryView,
} from '@/lib/parties/scene-types';
import type { RosterEntryView } from '@/lib/parties/types';
import { cn } from '@/lib/utils';

import { DisplayLinkBox } from './display-link-box';
import { SceneCanvas } from './scene-canvas';
import { SceneConflictDialog } from './scene-conflict-dialog';
import { clearSceneDraft, takeSceneDraft } from './scene-draft-storage';
import {
  SCENE_VIEW_DEFAULT,
  SCENE_ZOOM_MAX,
  SCENE_ZOOM_MIN,
  type SceneSelection,
  type SceneTool,
  type SceneView,
} from './scene-editor-types';
import { SceneInspector } from './scene-inspector';
import { SceneList } from './scene-list';
import { SceneToolbar } from './scene-toolbar';
import { SceneViewer } from './scene-viewer';
import { ScenesGallery } from './scenes-gallery';
import { useSceneSave } from './use-scene-save';

/**
 * ─── LANDMARK: SCENE EDITOR ───────────────────────────────────────────────
 * Вкладка «Сцены» стола мастера: список локаций, канвас и инспектор.
 * Редактор держит черновик сцены и стек undo/redo. Сохранение — в
 * `use-scene-save`: ручное (`Ctrl+S`/кнопка), страховочный автосейв раз в
 * минуту, очередь PATCH с `rev` из последнего ответа сервера. `409` не
 * глотается: диалог даёт выбрать серверную версию или свою.
 *
 * Мобильная версия только читает (D7): инструменты и инспектор скрыты,
 * остаются список и карта. Архивный стол — тоже только чтение.
 */

interface SceneListData {
  scenes: SceneSummaryView[];
  activeSceneId: string | null;
  scenesRev: number;
}

export function SceneEditor({
  partyId,
  archived,
}: {
  partyId: string;
  archived: boolean;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { isSmallScreen, isTabletScreen } = useViewportFlags();
  // На телефоне редактор только читает (D7): инструменты и инспектор скрыты.
  const readOnly = archived || isSmallScreen;
  // Витрина сцен — режим по умолчанию; редактирование включается осознанно и
  // не запоминается между визитами. `editorOpen` отличает галерею от самого
  // редактора внутри режима редактирования.
  const [editMode, setEditMode] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<
    'properties' | 'scene' | 'initiative'
  >('properties');
  const focusBeforeEditor = useRef<HTMLElement | null>(null);
  const focusSceneIdRef = useRef<string | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const [list, setList] = useState<SceneListData | null>(null);
  const [listError, setListError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [scene, setScene] = useState<SceneRecord | null>(null);
  const [sceneLoading, setSceneLoading] = useState(false);
  const [tool, setTool] = useState<SceneTool>('select');
  const [activeRole, setActiveRole] = useState<ScenePrimitiveRole>('floor');
  // Масштаб запоминается на сцену в пределах сессии редактора (не в JSON):
  // при переключении локаций каждая возвращается к своему виду.
  const [views, setViews] = useState<Record<string, SceneView>>({});
  const [selection, setSelection] = useState<SceneSelection>(null);
  const clipboardRef = useRef<ScenePrimitive[]>([]);
  const [conflictRemote, setConflictRemote] = useState<SceneRecord | null>(
    null,
  );
  // Сцена, на которую просят перейти, пока в текущей есть несохранённые правки.
  const [pendingSceneId, setPendingSceneId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [roster, setRoster] = useState<RosterEntryView[]>([]);
  const memberColors = useMemo(
    () =>
      Object.fromEntries(
        roster.map((entry) => [entry.memberId, entry.memberColor]),
      ),
    [roster],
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
    setEditMode(true);
    setEditorOpen(true);
  }, []);

  const enterEditMode = useCallback(() => {
    setEditMode(true);
    setEditorOpen(false);
  }, []);

  const leaveEditMode = useCallback(async (): Promise<void> => {
    if (!readOnly && saveController.dirty) {
      const saved = await saveController.saveNow();
      if (!saved) return;
    }
    setEditMode(false);
    setEditorOpen(false);
    setViewerId(null);
  }, [readOnly, saveController]);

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

  // Переключение сцены с несохранёнными правками: сначала спрашиваем, потом
  // грузим другую сцену (loadScene сбросил бы черновик молча).
  const handleSelectScene = useCallback(
    (id: string) => {
      if (id === selectedId) return;
      if (!readOnly && saveController.dirty) {
        setPendingSceneId(id);
        return;
      }
      setSelectedId(id);
    },
    [readOnly, saveController.dirty, selectedId],
  );

  const leaveWithoutSaving = useCallback(() => {
    if (scene) clearSceneDraft(partyId, scene.id);
    const target = pendingSceneId;
    setPendingSceneId(null);
    if (target) setSelectedId(target);
  }, [partyId, pendingSceneId, scene]);

  const saveAndLeave = useCallback(async () => {
    const saved = await saveController.saveNow();
    if (!saved) return; // тост/диалог конфликта уже показаны, остаёмся на сцене
    const target = pendingSceneId;
    setPendingSceneId(null);
    if (target) setSelectedId(target);
  }, [pendingSceneId, saveController]);

  const applyList = useCallback(
    (next: SceneListData) => {
      setList(next);
      setSelectedId((current) => {
        if (current && next.scenes.some((item) => item.id === current)) {
          return current;
        }
        let remembered: string | null = null;
        try {
          remembered = window.localStorage.getItem(`dcs:last-scene:${partyId}`);
        } catch {
          remembered = null;
        }
        if (remembered && next.scenes.some((item) => item.id === remembered)) {
          return remembered;
        }
        return next.scenes[0]?.id ?? null;
      });
    },
    [partyId],
  );

  // Мастер возвращается к последней сцене, с которой работал, а не к первой.
  useEffect(() => {
    if (!selectedId) return;
    try {
      window.localStorage.setItem(`dcs:last-scene:${partyId}`, selectedId);
    } catch {
      // Приватный режим без localStorage: просто остаёмся на активной сцене.
    }
  }, [partyId, selectedId]);

  const loadList = useCallback(async () => {
    try {
      const response = await fetch(`/api/parties/${partyId}/scenes`, {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`scenes list ${response.status}`);
      const body = (await response.json()) as SceneListData;
      applyList({
        scenes: body.scenes,
        activeSceneId: body.activeSceneId,
        scenesRev: body.scenesRev,
      });
      setListError(false);
    } catch {
      setListError(true);
    }
  }, [applyList, partyId]);

  const persistSceneOrder = useCallback(
    async (ids: string[]) => {
      const response = await fetch(`/api/parties/${partyId}/scenes/order`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      if (!response.ok) throw new Error(`scenes order ${response.status}`);
    },
    [partyId],
  );

  const reorderScenes = useCallback(
    async (ids: string[]) => {
      if (!list) return;
      const byId = new Map(list.scenes.map((item) => [item.id, item]));
      const scenes = ids
        .map((id) => byId.get(id))
        .filter((item): item is SceneSummaryView => item !== undefined);
      setList({ ...list, scenes });
      try {
        await persistSceneOrder(ids);
      } catch {
        toast({ variant: 'destructive', title: t('scenes.saveError') });
        await loadList();
      }
    },
    [list, loadList, persistSceneOrder, t, toast],
  );

  const moveSceneToFolder = useCallback(
    async (id: string, folder: string | undefined, beforeId?: string) => {
      if (!list) return;
      const source = list.scenes.find((scene) => scene.id === id);
      if (!source) return;
      const ids = list.scenes
        .map((scene) => scene.id)
        .filter((sceneId) => sceneId !== id);
      const targetIndex = beforeId ? ids.indexOf(beforeId) : -1;
      if (targetIndex >= 0) ids.splice(targetIndex, 0, id);
      else ids.push(id);
      const byId = new Map(list.scenes.map((scene) => [scene.id, scene]));
      const optimistic = ids
        .map((sceneId) => {
          const item = byId.get(sceneId);
          if (!item) return undefined;
          return sceneId === id ? { ...item, folder } : item;
        })
        .filter((item): item is SceneSummaryView => item !== undefined);
      setList({ ...list, scenes: optimistic });
      let nextRev = source.rev;
      try {
        if ((source.folder?.trim() || undefined) !== folder) {
          const response = await fetch(`/api/parties/${partyId}/scenes/${id}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              'If-Match': sceneIfMatch(source.rev),
            },
            body: JSON.stringify({ folder: folder ?? null }),
          });
          if (!response.ok) throw new Error(`scene move ${response.status}`);
          const saved = (await response.json()) as {
            scene?: { rev?: number };
          };
          if (typeof saved.scene?.rev === 'number') {
            nextRev = saved.scene.rev;
          }
        }
        await persistSceneOrder(ids);
        setList((current) =>
          current
            ? {
                ...current,
                scenes: current.scenes.map((item) =>
                  item.id === id ? { ...item, rev: nextRev } : item,
                ),
              }
            : current,
        );
      } catch {
        toast({ variant: 'destructive', title: t('scenes.saveError') });
        await loadList();
      }
    },
    [list, loadList, partyId, persistSceneOrder, t, toast],
  );

  useEffect(() => {
    const kickoff = window.setTimeout(() => void loadList(), 0);
    return () => window.clearTimeout(kickoff);
  }, [loadList]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`/api/parties/${partyId}/characters`, {
          cache: 'no-store',
        });
        if (!response.ok) return;
        const body = (await response.json()) as {
          characters?: RosterEntryView[];
        };
        if (!cancelled && body.characters) setRoster(body.characters);
      } catch {
        // Ростер — подсказка для привязки токенов: без него редактор работает.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [partyId]);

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

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (readOnly) return;
      const target = event.target as HTMLElement | null;
      const editing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (editing) return;
      // Внутренние окна и незавершённые инструменты имеют приоритет над
      // снятием выделения: иначе Esc закроет не то состояние.
      if (
        document.querySelector(
          '[role="alertdialog"], [data-shape-editor], [data-label-editor], [data-polygon-active="true"]',
        )
      ) {
        return;
      }
      const modifier = event.metaKey || event.ctrlKey;
      // Сочетания — по `event.code`, а не `event.key`: в русской раскладке
      // физическая S даёт «ы», и Ctrl+S/Ctrl+Z переставали работать.
      if (modifier && event.code === 'KeyS') {
        event.preventDefault();
        void saveNow();
        return;
      }
      if (modifier && event.code === 'KeyZ') {
        event.preventDefault();
        if (event.shiftKey) redoEdit();
        else undoEdit();
        return;
      }
      if (modifier && event.code === 'KeyY') {
        event.preventDefault();
        redoEdit();
        return;
      }
      if (
        selection &&
        scene &&
        (event.key === 'ArrowLeft' ||
          event.key === 'ArrowRight' ||
          event.key === 'ArrowUp' ||
          event.key === 'ArrowDown')
      ) {
        event.preventDefault();
        const step = event.shiftKey ? 2.5 : 0.5;
        const dx =
          event.key === 'ArrowLeft'
            ? -step
            : event.key === 'ArrowRight'
              ? step
              : 0;
        const dy =
          event.key === 'ArrowUp'
            ? -step
            : event.key === 'ArrowDown'
              ? step
              : 0;
        mutate(translateSelectionInGrid(scene, selection, dx, dy));
        return;
      }
      if (event.key === 'Escape') {
        // Если отменять нечего, не перехватываем Esc: его обработает
        // глобальный выход из полноэкранного редактора.
        if (!selection && tool !== 'hand') return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (tool === 'hand') setTool('select');
        else setSelection(null);
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (!selection || !scene) return;
        event.preventDefault();
        deleteSelection();
      }
      if (modifier && event.code === 'KeyC') {
        event.preventDefault();
        copySelection();
      }
      if (modifier && event.code === 'KeyV') {
        event.preventDefault();
        pasteClipboard();
      }
      if (modifier && event.code === 'KeyD') {
        event.preventDefault();
        duplicateSelection();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    copySelection,
    deleteSelection,
    duplicateSelection,
    mutate,
    pasteClipboard,
    readOnly,
    redoEdit,
    saveNow,
    scene,
    selection,
    setTool,
    tool,
    undoEdit,
  ]);

  const createScene = async (name: string) => {
    // Создание сразу переключает редактор на новую сцену: сохраняем текущий
    // черновик, иначе он потеряется без вопроса.
    if (!readOnly && saveController.dirty) {
      const saved = await saveController.saveNow();
      if (!saved) return;
    }
    setCreating(true);
    try {
      const response = await fetch(`/api/parties/${partyId}/scenes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!response.ok) throw new Error(`create scene ${response.status}`);
      const body = (await response.json()) as { scene?: SceneRecord };
      await loadList();
      if (body.scene) {
        setSelectedId(body.scene.id);
        setEditorOpen(true);
      }
    } catch {
      toast({ variant: 'destructive', title: t('scenes.saveError') });
    } finally {
      setCreating(false);
    }
  };

  const deleteScene = async () => {
    if (!scene) return;
    try {
      const response = await fetch(
        `/api/parties/${partyId}/scenes/${scene.id}`,
        { method: 'DELETE' },
      );
      if (!response.ok) throw new Error(`delete scene ${response.status}`);
      setSelectedId(null);
      await loadList();
    } catch {
      toast({ variant: 'destructive', title: t('scenes.saveError') });
    }
  };

  const showActive = async () => {
    if (!scene) return;
    try {
      const response = await fetch(`/api/parties/${partyId}/active-scene`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sceneId: scene.id }),
      });
      if (!response.ok) throw new Error(`active scene ${response.status}`);
      setList((current) =>
        current ? { ...current, activeSceneId: scene.id } : current,
      );
    } catch {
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

  const modeSwitch = readOnly ? null : (
    <label className="flex items-center gap-2 text-xs">
      <span className="text-muted-foreground">
        {editMode ? t('scenes.exitEditMode') : t('scenes.enterEditMode')}
      </span>
      <Switch
        checked={editMode}
        onCheckedChange={(checked) => {
          if (checked) enterEditMode();
          else void leaveEditMode();
        }}
        data-testid="scenes-edit-mode"
      />
    </label>
  );

  if (!editMode || readOnly) {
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
              {t('scenes.galleryHint')}
            </p>
          </div>
          {modeSwitch}
        </div>
        <ScenesGallery
          partyId={partyId}
          scenes={list?.scenes ?? []}
          activeSceneId={list?.activeSceneId ?? null}
          editMode={false}
          readOnly={readOnly}
          onOpen={openViewer}
        />
        {viewerId !== null && scene?.id === viewerId ? (
          <SceneViewer
            scene={scene}
            memberColors={memberColors}
            onClose={() => setViewerId(null)}
          />
        ) : null}
      </div>
    );
  }

  if (!editorOpen) {
    return (
      <div data-testid="scene-editor" className="space-y-3">
        <DisplayLinkBox partyId={partyId} audience="gm" readOnly={readOnly} />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">{t('scenes.title')}</h2>
            <p className="text-muted-foreground text-xs">
              {t('scenes.galleryHint')}
            </p>
          </div>
          {modeSwitch}
        </div>
        <div className="desk:grid-cols-12 grid gap-3 md:grid-cols-2">
          <div className="desk:col-span-3 min-w-0">
            <SceneList
              scenes={list?.scenes ?? []}
              activeSceneId={list?.activeSceneId ?? null}
              selectedId={selectedId}
              readOnly={readOnly}
              creating={creating}
              onSelect={handleSelectScene}
              onCreate={(name) => void createScene(name)}
              onReorder={(ids) => void reorderScenes(ids)}
              onMoveScene={(id, folder, beforeId) =>
                void moveSceneToFolder(id, folder, beforeId)
              }
            />
          </div>
          <div className="desk:col-span-9 min-w-0">
            <ScenesGallery
              partyId={partyId}
              scenes={list?.scenes ?? []}
              activeSceneId={list?.activeSceneId ?? null}
              editMode
              readOnly={readOnly}
              onOpen={openViewer}
              onEdit={openEditor}
            />
          </div>
        </div>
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
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('scenes.undo')}
            disabled={undo.length === 0}
            onClick={undoEdit}
          >
            ↶
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('scenes.redo')}
            disabled={redo.length === 0}
            onClick={redoEdit}
          >
            ↷
          </Button>
          {isTabletScreen ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPanelOpen((current) => !current)}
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
              />
            )}
          </div>
          <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 px-1 text-[11px]">
            <span>
              {t('scenes.saveShortcut')} ·{' '}
              {t('scenes.canvasHint', {
                size: scene?.grid.size ?? 5,
                unit: scene?.grid.unit ?? 'ft',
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
          data-testid="scene-properties-panel"
        >
          <div className="border-border flex gap-1 border-b p-2" role="tablist">
            {(
              [
                ['properties', 'scenes.panelProperties'],
                ['scene', 'scenes.panelScene'],
                ['initiative', 'scenes.panelInitiative'],
              ] as const
            ).map(([value, label]) => (
              <Button
                key={value}
                type="button"
                role="tab"
                aria-selected={panelTab === value}
                variant={panelTab === value ? 'secondary' : 'ghost'}
                size="sm"
                className="flex-1 text-xs"
                onClick={() => setPanelTab(value)}
              >
                {t(label)}
              </Button>
            ))}
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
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
                onShowActive={() => void showActive()}
                onDeleteScene={() => void deleteScene()}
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

      <AlertDialog
        open={pendingSceneId !== null}
        onOpenChange={(open) => {
          if (!open) setPendingSceneId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('scenes.unsavedSwitchTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('scenes.unsavedSwitchDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPendingSceneId(null)}>
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogCancel onClick={leaveWithoutSaving}>
              {t('scenes.switchWithoutSave')}
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => void saveAndLeave()}>
              {t('scenes.saveAndSwitch')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>,
    document.body,
  );
}
