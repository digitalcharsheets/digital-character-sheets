'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { clearSceneDraft } from '@/components/scene/scene-draft-storage';
import {
  restoreSceneDraft,
  sceneDraftToastKey,
} from '@/components/scene/scene-draft-upgrade';
import {
  SCENE_VIEW_DEFAULT,
  type SceneSelection,
  type SceneTool,
  type SceneView,
} from '@/components/scene/scene-editor-types';
import { applySavedSceneToList } from '@/components/scene/scene-list-update';
import {
  sceneSaveErrorKey,
  type SceneSaveErrorInfo,
} from '@/components/scene/scene-save-errors';
import { pruneSelectionToScene } from '@/components/scene/scene-selection-prune';
import { useSceneCamera } from '@/components/scene/use-scene-camera';
import { useSceneSave } from '@/components/scene/use-scene-save';
import { useSceneSelectionActions } from '@/components/scene/use-scene-selection-actions';
import { useSceneToolOptions } from '@/components/scene/use-scene-tool-options';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
import {
  duplicatePrimitives,
  duplicateTokens,
  insertPrimitives,
  primitiveIdsOf,
  primitiveMoveBounds,
  removePrimitive,
  removeTokens,
  reorderPrimitives,
  SCENE_SNAP,
  sceneWithinLimits,
  tokenIdsOf,
  translatePrimitive,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
} from '@/lib/scene';

import {
  deleteSceneRequest,
  fetchSceneRecord,
  setActiveSceneRequest,
} from './scene-client';
import { useSceneData } from './use-scene-data';
import { useSceneShortcuts } from './use-scene-shortcuts';
import { useSceneViews } from './use-scene-views';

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
    reorderScenes,
  } = useSceneData(partyId);

  const [scene, setScene] = useState<SceneRecord | null>(null);
  const [sceneLoading, setSceneLoading] = useState(false);
  const [tool, setTool] = useState<SceneTool>('select');
  const [activeRole, setActiveRole] = useState<ScenePrimitiveRole>('floor');
  const toolOptions = useSceneToolOptions();
  const { views, restoreView, saveView, forgetView } = useSceneViews(partyId);
  const [selection, setSelection] = useState<SceneSelection>(null);
  const clipboardRef = useRef<ScenePrimitive[]>([]);
  const [conflictRemote, setConflictRemote] = useState<SceneRecord | null>(
    null,
  );
  const [undo, setUndo] = useState<SceneRecord[]>([]);
  const [redo, setRedo] = useState<SceneRecord[]>([]);
  /**
   * Актуальные сцена и стеки для обработчиков и побочных эффектов. Мутации
   * меняют их синхронно вместе с state: побочные эффекты (push в undo,
   * markDirty, setScene) нельзя держать внутри setState-апдейтеров — в
   * StrictMode/concurrent апдейтер выполняется дважды и плодит дубли.
   */
  const sceneRef = useRef<SceneRecord | null>(null);
  const undoRef = useRef<SceneRecord[]>([]);
  const redoRef = useRef<SceneRecord[]>([]);
  /** Номер последней загрузки сцены: устаревший ответ не перезаписывает новый. */
  const loadRequestRef = useRef(0);

  const applyScene = useCallback((next: SceneRecord | null) => {
    sceneRef.current = next;
    setScene(next);
  }, []);

  const applyStacks = useCallback(
    (nextUndo: SceneRecord[], nextRedo: SceneRecord[]) => {
      undoRef.current = nextUndo;
      redoRef.current = nextRedo;
      setUndo(nextUndo);
      setRedo(nextRedo);
    },
    [],
  );

  const handleSaved = useCallback(
    (saved: SceneRecord, normalized?: boolean) => {
      setConflictRemote(null);
      const current = sceneRef.current;
      if (current && current.id === saved.id) {
        // Если правок в полёте не было, берём ответ сервера целиком: он
        // нормализован (trim текстов и т.п.), иначе клиент и список разошлись бы.
        applyScene(
          normalized
            ? saved
            : { ...current, rev: saved.rev, updatedAt: saved.updatedAt },
        );
      }
      setList((current) =>
        current ? applySavedSceneToList(current, saved) : current,
      );
    },
    [applyScene, setList],
  );

  const handleConflict = useCallback((remote: SceneRecord) => {
    setConflictRemote(remote);
  }, []);

  const handleSaveError = useCallback(
    (info?: SceneSaveErrorInfo) => {
      toast({ variant: 'destructive', title: t(sceneSaveErrorKey(info)) });
    },
    [t, toast],
  );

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
  const {
    markDirty,
    reset: resetSceneSave,
    saveNow,
    dirty: saveDirty,
    saving: saveSaving,
    stashDraft,
  } = saveController;

  const openPanel = useCallback(
    (tab: 'properties' | 'scene' | 'initiative', focusSelector?: string) => {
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

  const loadScene = useCallback(
    async (sceneId: string) => {
      const requestId = loadRequestRef.current + 1;
      loadRequestRef.current = requestId;
      setSceneLoading(true);
      // Переход на другую сцену: старый документ и выделение сбрасываем до
      // ответа, чтобы при ошибке загрузки не остался чужой канвас.
      if (sceneRef.current && sceneRef.current.id !== sceneId) {
        stashDraft();
        applyScene(null);
        applyStacks([], []);
        setSelection(null);
      }
      try {
        const record = await fetchSceneRecord(partyId, sceneId);
        // Пока грузились, выбрали другую сцену/перезагрузили эту: поздний
        // ответ не должен перезаписывать актуальный документ.
        if (loadRequestRef.current !== requestId) return;
        if (!record) {
          await loadList();
          if (loadRequestRef.current !== requestId) return;
          applyScene(null);
          resetSceneSave(null);
          applyStacks([], []);
          setSelection(null);
          return;
        }
        // Камеру восстанавливаем до показа сцены: иначе канвас смонтировался
        // бы с дефолтным видом и мог зафиксировать его до прихода сохранённого.
        restoreView(record.id);
        applyScene(record);
        resetSceneSave(record);
        // Черновик, отданный sessionStorage при размонтировании редактора
        // (переход на другую вкладку стола), поднимаем до текущей схемы и
        // применяем, только если он относится к той же ревизии серверной сцены.
        const draft = restoreSceneDraft(partyId, sceneId, record);
        if (draft.status === 'restored') {
          applyScene(draft.scene);
          markDirty(draft.scene);
        } else if (draft.status === 'outdated') {
          clearSceneDraft(partyId, sceneId);
        }
        const draftToast = sceneDraftToastKey(draft.status);
        if (draftToast) toast({ title: t(draftToast) });
        setConflictRemote(null);
        applyStacks([], []);
        setSelection(null);
      } catch {
        if (loadRequestRef.current !== requestId) return;
        toast({ variant: 'destructive', title: t('scenes.loadError') });
      } finally {
        if (loadRequestRef.current === requestId) setSceneLoading(false);
      }
    },
    [
      applyScene,
      applyStacks,
      loadList,
      markDirty,
      partyId,
      resetSceneSave,
      restoreView,
      stashDraft,
      t,
      toast,
    ],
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
    if (!readOnly && (saveDirty || saveSaving)) {
      const saved = await saveNow();
      if (!saved) return;
    }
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
  }, [loadList, readOnly, saveDirty, saveNow, saveSaving]);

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

  useEffect(() => {
    if (!selectedId) {
      // Незавершённая загрузка больше не актуальна.
      loadRequestRef.current += 1;
      applyScene(null);
      return;
    }
    if (sceneRef.current && sceneRef.current.id !== selectedId) {
      applyScene(null);
      applyStacks([], []);
      setSelection(null);
    }
    const kickoff = window.setTimeout(() => void loadScene(selectedId), 0);
    return () => window.clearTimeout(kickoff);
  }, [applyScene, applyStacks, loadScene, selectedId]);

  const mutate = useCallback(
    (next: SceneRecord) => {
      if (readOnly) return;
      const current = sceneRef.current;
      if (!current) return;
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

  const selectedPrimitives = useCallback((): ScenePrimitive[] => {
    if (!scene) return [];
    const ids = new Set(primitiveIdsOf(selection));
    return scene.primitives.filter((primitive) => ids.has(primitive.id));
  }, [scene, selection]);

  const copySelection = useCallback(() => {
    clipboardRef.current = structuredClone(selectedPrimitives());
  }, [selectedPrimitives]);

  const pasteClipboard = useCallback(() => {
    const current = sceneRef.current;
    const clipboard = clipboardRef.current;
    if (!current || clipboard.length === 0) return;
    // Буфер живёт дольше сцены: копия из большой карты в маленькую не должна
    // создавать примитивы за сеткой (сервер такой PATCH отвергнет). Сдвигаем
    // группу внутрь сетки назначения с шагом 0.5, а не помещающийся контур
    // отклоняем, чтобы не искажать геометрию.
    const bounds = clipboard.map((primitive) => primitiveMoveBounds(primitive));
    const left = Math.min(...bounds.map((item) => item.x));
    const top = Math.min(...bounds.map((item) => item.y));
    const right = Math.max(...bounds.map((item) => item.x + item.w));
    const bottom = Math.max(...bounds.map((item) => item.y + item.h));
    if (right - left > current.grid.cols || bottom - top > current.grid.rows) {
      toast({ variant: 'destructive', title: t('scenes.actionLimit') });
      return;
    }
    let dx = 0;
    let dy = 0;
    if (right > current.grid.cols) {
      dx = Math.floor((current.grid.cols - right) / SCENE_SNAP) * SCENE_SNAP;
    } else if (left < 0) {
      dx = Math.ceil(-left / SCENE_SNAP) * SCENE_SNAP;
    }
    if (bottom > current.grid.rows) {
      dy = Math.floor((current.grid.rows - bottom) / SCENE_SNAP) * SCENE_SNAP;
    } else if (top < 0) {
      dy = Math.ceil(-top / SCENE_SNAP) * SCENE_SNAP;
    }
    const shifted =
      dx === 0 && dy === 0
        ? clipboard
        : clipboard.map((primitive) => translatePrimitive(primitive, dx, dy));
    const { scene: next, ids } = insertPrimitives(current, shifted);
    if (!sceneWithinLimits(next)) {
      toast({ variant: 'destructive', title: t('scenes.actionLimit') });
      return;
    }
    mutate(next);
    setSelection({ kind: 'primitive', ids });
  }, [mutate, t, toast]);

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

  const showActive = async (id: string) => {
    if (list?.activeSceneId === id) return;
    const previous = list?.activeSceneId ?? null;
    // Оптимистично: переключение сцены — быстрый жест во время игры, и ждать
    // ответа сервера, чтобы подсветить кружок, незачем.
    setList((current) =>
      current ? { ...current, activeSceneId: id } : current,
    );
    try {
      const state = await setActiveSceneRequest(partyId, id);
      // `active-scene` двигает `scenesRev`: без свежей ревизии следующая
      // мутация раскладки получила бы `rev_mismatch`.
      setList((current) =>
        current
          ? {
              ...current,
              activeSceneId: state.activeSceneId,
              scenesRev: state.scenesRev,
            }
          : current,
      );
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
      saveView(scene.id, next);
    },
    [saveView, scene],
  );

  // Масштаб/панорама — в отдельном хуке: контроллер держит только `view` и
  // `applyView`, а пресеты «Руки» и «Вписать» не раздувают его бюджет строк.
  const { zoomBy, zoomTo, resetView } = useSceneCamera({ view, applyView });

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
    selectedPrimitives,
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
