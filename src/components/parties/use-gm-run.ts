'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import { clampZoom } from '@/components/scene/scene-canvas-math';
import {
  fetchRoster,
  fetchSceneList,
  fetchSceneRecord,
  setActiveSceneRequest,
  type SceneListData,
} from '@/components/scene/scene-client';
import {
  SCENE_VIEW_DEFAULT,
  type SceneSelection,
  type SceneView,
} from '@/components/scene/scene-editor-types';
import { applySavedSceneToList } from '@/components/scene/scene-list-update';
import type { SceneRosterEntry } from '@/components/scene/scene-roster';
import {
  sceneSaveErrorKey,
  type SceneSaveErrorInfo,
} from '@/components/scene/scene-save-errors';
import { useSceneSave } from '@/components/scene/use-scene-save';
import { useTranslation } from '@/context/language-context';
import { useBackNavigation } from '@/hooks/use-smart-back';
import { useToast } from '@/hooks/use-toast';
import { tablePath } from '@/lib/routes';
import {
  addToken,
  makeToken,
  SCENE_LIMITS,
  sceneSaveBody,
  toggleTokenInSelection,
  tokenIdsOf,
  type ScenePortal,
  type SceneRecord,
} from '@/lib/scene';

import { tableSceneEditorPath } from './gm-run-routes';
import {
  findFreeTokenSpot,
  portalProblem,
  portalProblemKey,
} from './gm-run-tokens';

/** Активная сцена стола, а если её нет — первая в списке. */
function initialSceneIdOf(
  next: SceneListData,
  current: string | null,
): string | null {
  if (current && next.scenes.some((item) => item.id === current)) {
    return current;
  }
  const active =
    next.activeSceneId &&
    next.scenes.some((item) => item.id === next.activeSceneId)
      ? next.activeSceneId
      : null;
  return active ?? next.scenes[0]?.id ?? null;
}

/**
 * ─── LANDMARK: GM RUN CONTROLLER ──────────────────────────────────────────
 * Состояние экрана ведения: список сцен и ростер, активная сцена и её
 * документ, живое сохранение (короткий дебаунс, без кнопки Save), undo/redo
 * состояния токенов, выбор, переходы и добавление PC из ростера.
 *
 * Геометрия здесь неприкосновенна: `mutate` оставляет из текущего документа
 * имя, сетку, фон, примитивы, видимость для игроков и переходы, меняя только
 * токены и инициативу. PATCH отправляет тоже только живое состояние
 * (`sceneSaveBody` → tokens/initiative), поэтому даже при расхождении окон
 * ведение не перезапишет авторскую часть сцены.
 *
 * Перед сменой сцены, переходом и уходом со страницы незавершённое
 * автосохранение дожидается и досылается: иначе смена документа сбросила бы
 * контроллер и последние правки боя потерялись бы.
 */
export interface GmRunController {
  list: SceneListData | null;
  listError: boolean;
  /** Повтор после ошибки загрузки списка: выбирает активную/первую сцену. */
  retryList: () => Promise<void>;
  roster: SceneRosterEntry[];
  memberColors: Record<string, string>;
  portalTargetNames: Record<string, string>;
  currentSceneId: string | null;
  activeSceneId: string | null;
  isActive: boolean;
  scene: SceneRecord | null;
  sceneLoading: boolean;
  sceneError: boolean;
  selection: SceneSelection;
  setSelection: (selection: SceneSelection) => void;
  selectToken: (tokenId: string | null, options?: { toggle?: boolean }) => void;
  view: SceneView;
  applyView: (view: SceneView) => void;
  zoomBy: (factor: number) => void;
  resetView: () => void;
  saveStatus: 'clean' | 'dirty' | 'saving' | 'saved' | 'error';
  dirty: boolean;
  saving: boolean;
  saveNow: () => Promise<boolean>;
  conflictRemote: SceneRecord | null;
  reloadFromConflict: () => void;
  keepMineFromConflict: () => void;
  cancelConflict: () => void;
  canUndo: boolean;
  canRedo: boolean;
  undoEdit: () => void;
  redoEdit: () => void;
  mutate: (next: SceneRecord) => void;
  openScene: (sceneId: string) => Promise<void>;
  /** Тумблер эфира для текущей сцены: включить её или снять (ТВ — заглушка). */
  toggleCurrentActive: () => Promise<void>;
  transitionPortal: (portal: ScenePortal) => Promise<void>;
  addPlayerToken: (
    entry: SceneRosterEntry,
  ) => 'added' | 'existing' | 'limit' | 'unavailable';
  retryScene: () => void;
  goToEditor: () => Promise<void>;
  goBack: () => Promise<void>;
}

/** Дебаунс автосохранения ведения: правка уходит почти сразу, но не на кадр. */
const RUN_AUTOSAVE_MS = 900;

export function useGmRun({
  partyId,
  readOnly,
}: {
  partyId: string;
  /** Телефон: экран только для просмотра, запись выключена. */
  readOnly: boolean;
}): GmRunController {
  const { t } = useTranslation();
  const { toast } = useToast();
  const router = useRouter();
  const { navigateBackTo } = useBackNavigation();

  const [list, setList] = useState<SceneListData | null>(null);
  const listRef = useRef<SceneListData | null>(null);
  const [listError, setListError] = useState(false);
  const [roster, setRoster] = useState<SceneRosterEntry[]>([]);
  const [currentSceneId, setCurrentSceneId] = useState<string | null>(null);
  const currentSceneIdRef = useRef<string | null>(null);
  const [scene, setScene] = useState<SceneRecord | null>(null);
  const sceneRef = useRef<SceneRecord | null>(null);
  const [sceneLoading, setSceneLoading] = useState(false);
  const [sceneError, setSceneError] = useState(false);
  const [selection, setSelection] = useState<SceneSelection>(null);
  const [views, setViews] = useState<Record<string, SceneView>>({});
  const [undoStack, setUndoStack] = useState<SceneRecord[]>([]);
  const [redoStack, setRedoStack] = useState<SceneRecord[]>([]);
  const [conflictRemote, setConflictRemote] = useState<SceneRecord | null>(
    null,
  );

  useEffect(() => {
    listRef.current = list;
  }, [list]);
  useEffect(() => {
    currentSceneIdRef.current = currentSceneId;
  }, [currentSceneId]);
  useEffect(() => {
    sceneRef.current = scene;
  }, [scene]);

  const applyList = useCallback((next: SceneListData) => {
    listRef.current = next;
    setList(next);
  }, []);

  const loadList = useCallback(async (): Promise<SceneListData | null> => {
    try {
      const next = await fetchSceneList(partyId);
      applyList(next);
      setListError(false);
      return next;
    } catch {
      setListError(true);
      return null;
    }
  }, [applyList, partyId]);

  // Начальная загрузка: показываем сцену из `?scene=` (кнопки «Вести игру»
  // из просмотра/редактора), иначе активную сцену стола, а если её нет —
  // первую в списке (в эфир её отправит бейдж «ТВ не в эфире» в шапке).
  // Найденную сцену мастеру сразу делаем активной; `?scene=` чистим, чтобы
  // перезагрузка не повторяла активацию. На телефоне (readOnly) сцену
  // открываем, но активную не переключаем: экран там только для чтения.
  useEffect(() => {
    let cancelled = false;
    const kickoff = window.setTimeout(() => {
      void (async () => {
        const next = await loadList();
        if (cancelled || !next) return;
        const requested = new URLSearchParams(window.location.search).get(
          'scene',
        );
        const requestedId =
          requested && next.scenes.some((item) => item.id === requested)
            ? requested
            : null;
        if (requestedId && !readOnly && next.activeSceneId !== requestedId) {
          try {
            const state = await setActiveSceneRequest(partyId, requestedId);
            if (cancelled) return;
            applyList({
              ...next,
              activeSceneId: state.activeSceneId,
              scenesRev: state.scenesRev,
            });
          } catch {
            // Сцену всё равно открываем: мастер увидит её в ведении, а
            // активная на ТВ останется прежней до «Показать на экране».
            toast({
              variant: 'destructive',
              title: t('scenes.runActivateError'),
            });
          }
        }
        if (cancelled) return;
        setCurrentSceneId(
          (current) => requestedId ?? initialSceneIdOf(next, current),
        );
        if (requested !== null) {
          // `?scene=` одноразовый: убираем только его заменой текущей записи,
          // чтобы F5 не повторял активацию, а «назад» не вёл на адрес с
          // параметром. Остальные параметры, hash и history.state (поля Next и
          // индекс истории) сохраняем, иначе ломается возврат по истории.
          const url = new URL(window.location.href);
          url.searchParams.delete('scene');
          window.history.replaceState(
            window.history.state,
            '',
            `${url.pathname}${url.search}${url.hash}`,
          );
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(kickoff);
    };
  }, [applyList, loadList, partyId, readOnly, t, toast]);

  // Ростер — подсказка и источник PC-листов для «Добавить игрока»: без него
  // ведение работает, поэтому ошибка запроса молча оставляет список пустым.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const entries = await fetchRoster(partyId);
        if (!cancelled && entries) setRoster(entries);
      } catch {
        // Ростер недоступен: кнопка добавления покажет пустой список.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [partyId]);

  const memberColors = useMemo(
    () =>
      Object.fromEntries(
        roster.map((entry) => [entry.memberId, entry.memberColor]),
      ),
    [roster],
  );

  const handleSaved = useCallback(
    (saved: SceneRecord) => {
      setConflictRemote(null);
      setScene((current) =>
        current && current.id === saved.id
          ? { ...current, rev: saved.rev, updatedAt: saved.updatedAt }
          : current,
      );
      const current = listRef.current;
      if (!current) return;
      applyList(applySavedSceneToList(current, saved));
    },
    [applyList],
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

  // Только живое состояние: PATCH не несёт геометрию, имя, сетку, фон и
  // переходы, поэтому ведение физически не может их перезаписать.
  const saveRunBody = useCallback((data: SceneRecord) => {
    const body = sceneSaveBody(data);
    return {
      tokens: body.tokens,
      ...(body.initiative === undefined ? {} : { initiative: body.initiative }),
    };
  }, []);

  const saveController = useSceneSave({
    partyId,
    scene,
    readOnly,
    autosaveMs: RUN_AUTOSAVE_MS,
    saveBody: saveRunBody,
    persistDraft: false,
    onSaved: handleSaved,
    onConflict: handleConflict,
    onError: handleSaveError,
  });
  const {
    markDirty,
    reset: resetSceneSave,
    saveNow,
    forceSave,
  } = saveController;

  const statusRef = useRef(saveController.status);
  const dirtyRef = useRef(saveController.dirty);
  useEffect(() => {
    statusRef.current = saveController.status;
    dirtyRef.current = saveController.dirty;
  }, [saveController.dirty, saveController.status]);

  /**
   * Дождаться и дослать живое состояние перед сменой документа. Идущее
   * автосохранение сначала завершается: иначе смена сцены перезапустила бы
   * контроллер на новом документе. `false` — сохранение не удалось (конфликт
   * уже показан диалогом или ошибка тостом): переходить нельзя.
   */
  const flushSave = useCallback(async (): Promise<boolean> => {
    if (readOnly) return true;
    const startedAt = Date.now();
    while (statusRef.current === 'saving' && Date.now() - startedAt < 5000) {
      await new Promise((resolve) => window.setTimeout(resolve, 40));
    }
    if (statusRef.current === 'saving') return false;
    if (
      statusRef.current === 'dirty' ||
      statusRef.current === 'error' ||
      dirtyRef.current
    ) {
      return saveNow();
    }
    return true;
  }, [readOnly, saveNow]);

  const loadScene = useCallback(
    async (sceneId: string) => {
      setSceneLoading(true);
      setSceneError(false);
      setScene(null);
      setSelection(null);
      try {
        const record = await fetchSceneRecord(partyId, sceneId);
        if (!record) {
          // Сцену удалили в другом окне: перечитываем список и уходим на
          // активную/первую сцену, вместо пустого экрана с мёртвым id.
          const next = await loadList();
          toast({ variant: 'destructive', title: t('scenes.runSceneMissing') });
          const fallback =
            next?.scenes.find((item) => item.id === next.activeSceneId)?.id ??
            next?.scenes[0]?.id ??
            null;
          if (fallback && fallback !== sceneId) {
            setCurrentSceneId(fallback);
          } else {
            setSceneError(true);
          }
          return;
        }
        setScene(record);
        resetSceneSave(record);
        setConflictRemote(null);
        setUndoStack([]);
        setRedoStack([]);
      } catch {
        setSceneError(true);
      } finally {
        setSceneLoading(false);
      }
    },
    [loadList, partyId, resetSceneSave, t, toast],
  );

  useEffect(() => {
    if (!currentSceneId) return;
    const kickoff = window.setTimeout(() => {
      void loadScene(currentSceneId);
    }, 0);
    return () => window.clearTimeout(kickoff);
  }, [currentSceneId, loadScene]);

  const mutate = useCallback(
    (next: SceneRecord) => {
      if (readOnly) return;
      const current = sceneRef.current;
      if (!current || current.id !== next.id) return;
      // Страховка от случайной записи авторских полей: ведение меняет только
      // токены и инициативу, остальное остаётся из текущего документа.
      const { initiative: _previousInitiative, ...base } = current;
      const safe: SceneRecord = {
        ...base,
        tokens: next.tokens,
        ...(next.initiative === undefined
          ? {}
          : { initiative: next.initiative }),
      };
      markDirty(safe);
      // Синхронная отметка для `flushSave`: эффект обновит refs после рендера,
      // а уйти по порталу или в редактор можно и в том же тике.
      dirtyRef.current = true;
      setUndoStack((stack) => [...stack.slice(-49), current]);
      setRedoStack([]);
      setScene(safe);
    },
    [markDirty, readOnly],
  );

  const undoEdit = useCallback(() => {
    if (readOnly) return;
    setUndoStack((stack) => {
      const previous = stack[stack.length - 1];
      if (!previous) return stack;
      markDirty(previous);
      dirtyRef.current = true;
      setScene((current) => {
        if (current) setRedoStack((redo) => [...redo, current]);
        return previous;
      });
      setSelection((current) =>
        current &&
        tokenIdsOf(current).every((id) =>
          previous.tokens.some((token) => token.id === id),
        )
          ? current
          : null,
      );
      return stack.slice(0, -1);
    });
  }, [markDirty, readOnly]);

  const redoEdit = useCallback(() => {
    if (readOnly) return;
    setRedoStack((stack) => {
      const next = stack[stack.length - 1];
      if (!next) return stack;
      markDirty(next);
      dirtyRef.current = true;
      setScene((current) => {
        if (current) setUndoStack((undo) => [...undo.slice(-49), current]);
        return next;
      });
      setSelection((current) =>
        current &&
        tokenIdsOf(current).every((id) =>
          next.tokens.some((token) => token.id === id),
        )
          ? current
          : null,
      );
      return stack.slice(0, -1);
    });
  }, [markDirty, readOnly]);

  // Ctrl/Cmd+Z, Shift+Ctrl+Z / Ctrl+Y и Esc (снять выделение). В полях ввода
  // и открытых диалогах не вмешиваемся: там свои отмена и закрытие.
  useEffect(() => {
    if (readOnly) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.closest('input, textarea, select') || target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
        return;
      }
      if (event.key === 'Escape') {
        setSelection(null);
        return;
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redoEdit();
        else undoEdit();
      } else if (key === 'y') {
        event.preventDefault();
        redoEdit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [readOnly, redoEdit, undoEdit]);

  const activateScene = useCallback(
    async (sceneId: string | null): Promise<boolean> => {
      const previous = listRef.current?.activeSceneId ?? null;
      if (previous === sceneId) return true;
      const current = listRef.current;
      if (current) {
        applyList({ ...current, activeSceneId: sceneId });
      }
      try {
        const state = await setActiveSceneRequest(partyId, sceneId);
        const fresh = listRef.current;
        if (fresh) {
          applyList({
            ...fresh,
            activeSceneId: state.activeSceneId,
            scenesRev: state.scenesRev,
          });
        }
        return true;
      } catch {
        const fresh = listRef.current;
        if (fresh) {
          applyList({ ...fresh, activeSceneId: previous });
        }
        toast({ variant: 'destructive', title: t('scenes.runActivateError') });
        return false;
      }
    },
    [applyList, partyId, t, toast],
  );

  const openScene = useCallback(
    async (sceneId: string) => {
      if (readOnly) return;
      const listNow = listRef.current;
      if (!listNow) return;
      if (sceneId === currentSceneIdRef.current) return;
      if (!(await flushSave())) return;
      // Переключение в списке — только предпросмотр у мастера: эфир остаётся
      // на прежней сцене, пока ГМ не отправит текущую кликом по серому бейджу
      // «ТВ не в эфире». Так можно готовить следующую сцену, не показывая её
      // игрокам; переход по порталу и «Вести игру» по-прежнему сразу в эфире.
      setCurrentSceneId(sceneId);
    },
    [flushSave, readOnly],
  );

  const toggleCurrentActive = useCallback(async () => {
    const id = currentSceneIdRef.current;
    if (!id) return;
    // В обе стороны: активная сцена снимается с эфира (ТВ показывает
    // заглушку), неактивная — отправляется в эфир.
    const onAir = listRef.current?.activeSceneId === id;
    await activateScene(onAir ? null : id);
  }, [activateScene]);

  const transitionPortal = useCallback(
    async (portal: ScenePortal) => {
      if (readOnly) return;
      const current = sceneRef.current;
      const listNow = listRef.current;
      if (!current || !listNow) return;
      const problem = portalProblem(current, listNow, portal);
      if (problem) {
        // Битая цель или чужая локация: не переключаем активную сцену и ТВ.
        toast({
          variant: 'destructive',
          title: t(portalProblemKey(problem)),
        });
        return;
      }
      if (portal.targetSceneId === current.id) return;
      if (!(await flushSave())) return;
      const ok = await activateScene(portal.targetSceneId);
      if (!ok) return;
      setCurrentSceneId(portal.targetSceneId);
    },
    [activateScene, flushSave, readOnly, t, toast],
  );

  const addPlayerToken = useCallback(
    (
      entry: SceneRosterEntry,
    ): 'added' | 'existing' | 'limit' | 'unavailable' => {
      const current = sceneRef.current;
      if (!current || readOnly) return 'unavailable';
      const existing = current.tokens.find(
        (token) =>
          token.kind === 'pc' && token.characterId === entry.characterId,
      );
      if (existing) {
        setSelection({ kind: 'token', id: existing.id });
        return 'existing';
      }
      if (current.tokens.length >= SCENE_LIMITS.tokensPerScene) return 'limit';
      const spot = findFreeTokenSpot(current);
      // `characterName` у доступного PC из ростера всегда заполнен; запасная
      // подпись — на случай неполных данных, а не для обычного пути.
      const label = entry.characterName?.trim() || t('scenes.kindPc');
      const token = makeToken(current.grid, spot, {
        kind: 'pc',
        label,
        memberId: entry.memberId,
        characterId: entry.characterId,
        visible: true,
        showHp: true,
      });
      mutate(addToken(current, token));
      setSelection({ kind: 'token', id: token.id });
      return 'added';
    },
    [mutate, readOnly, t],
  );

  const selectToken = useCallback(
    (tokenId: string | null, options: { toggle?: boolean } = {}) => {
      if (tokenId === null) {
        setSelection(null);
        return;
      }
      setSelection((current) =>
        options.toggle
          ? toggleTokenInSelection(current, tokenId)
          : { kind: 'token', id: tokenId },
      );
    },
    [],
  );

  const view = currentSceneId
    ? (views[currentSceneId] ?? SCENE_VIEW_DEFAULT)
    : SCENE_VIEW_DEFAULT;

  const applyView = useCallback(
    (next: SceneView) => {
      if (!currentSceneId) return;
      setViews((current) => ({ ...current, [currentSceneId]: next }));
    },
    [currentSceneId],
  );

  const zoomBy = useCallback(
    (factor: number) => {
      applyView({ ...view, zoom: clampZoom(view.zoom * factor) });
    },
    [applyView, view],
  );

  const resetView = useCallback(() => {
    applyView(SCENE_VIEW_DEFAULT);
  }, [applyView]);

  const reloadFromConflict = useCallback(() => {
    const current = sceneRef.current;
    setConflictRemote(null);
    if (current) {
      void loadScene(current.id);
      void loadList();
    }
  }, [loadList, loadScene]);

  const keepMineFromConflict = useCallback(() => {
    if (conflictRemote) forceSave(conflictRemote.rev);
    setConflictRemote(null);
  }, [conflictRemote, forceSave]);

  const cancelConflict = useCallback(() => setConflictRemote(null), []);

  const retryScene = useCallback(() => {
    const id = currentSceneIdRef.current;
    if (id) void loadScene(id);
    else void loadList();
  }, [loadList, loadScene]);

  const goToEditor = useCallback(async () => {
    const id = currentSceneIdRef.current;
    if (!id) return;
    if (!(await flushSave())) return;
    router.push(tableSceneEditorPath(partyId, id));
  }, [flushSave, partyId, router]);

  const goBack = useCallback(async () => {
    if (!(await flushSave())) return;
    // Ведение — отдельный маршрут, но «назад» ведёт туда, откуда пришёл:
    // обычно это стол с той же вкладкой и слоем сцены, чей URL лежит в
    // истории. Холодный вход (закладка/F5) заменяет запись на обзор стола,
    // а не добавляет шаг и не открывает поверх истории вкладку «Сцены».
    navigateBackTo(tablePath(partyId));
  }, [flushSave, navigateBackTo, partyId]);

  const retryList = useCallback(async () => {
    const next = await loadList();
    if (!next) return;
    setCurrentSceneId((current) => initialSceneIdOf(next, current));
  }, [loadList]);

  const activeSceneId = list?.activeSceneId ?? null;
  const portalTargetNames = useMemo(
    () =>
      Object.fromEntries(
        (list?.scenes ?? []).map((item) => [item.id, item.name]),
      ),
    [list?.scenes],
  );

  return {
    list,
    listError,
    retryList,
    roster,
    memberColors,
    portalTargetNames,
    currentSceneId,
    activeSceneId,
    isActive: Boolean(currentSceneId && activeSceneId === currentSceneId),
    scene,
    sceneLoading,
    sceneError,
    selection,
    setSelection,
    selectToken,
    view,
    applyView,
    zoomBy,
    resetView,
    saveStatus: saveController.status,
    dirty: saveController.dirty,
    saving: saveController.saving,
    saveNow,
    conflictRemote,
    reloadFromConflict,
    keepMineFromConflict,
    cancelConflict,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    undoEdit,
    redoEdit,
    mutate,
    openScene,
    toggleCurrentActive,
    transitionPortal,
    addPlayerToken,
    retryScene,
    goToEditor,
    goBack,
  };
}
