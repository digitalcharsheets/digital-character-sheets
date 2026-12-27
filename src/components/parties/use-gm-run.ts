'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import type { SceneListData } from '@/components/scene/scene-client';
import type {
  SceneSelection,
  SceneView,
} from '@/components/scene/scene-editor-types';
import type { SceneRosterEntry } from '@/components/scene/scene-roster';
import { useSceneSession } from '@/components/scene/use-scene-session';
import { useTranslation } from '@/context/language-context';
import { useBackNavigation } from '@/hooks/use-smart-back';
import { useToast } from '@/hooks/use-toast';
import { tablePath } from '@/lib/routes';
import {
  addToken,
  makeToken,
  SCENE_LIMITS,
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

/**
 * ─── LANDMARK: GM RUN CONTROLLER ──────────────────────────────────────────
 * Состояние экрана ведения: выбор токенов, undo/redo боевого состояния,
 * переходы и добавление PC из ростера. Список, сцена, активная сцена, камера
 * и сохранение приходят из общего `useSceneSession`.
 *
 * Геометрия здесь неприкосновенна: `mutate` оставляет из текущего документа
 * имя, сетку, фон, примитивы, видимость для игроков и переходы, меняя только
 * токены и инициативу. Сеанс отправляет тоже только живое состояние
 * (`tokens`/`initiative`), поэтому даже при расхождении окон ведение не
 * перезапишет авторскую часть сцены.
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

  const [selection, setSelection] = useState<SceneSelection>(null);
  const [undoStack, setUndoStack] = useState<SceneRecord[]>([]);
  const [redoStack, setRedoStack] = useState<SceneRecord[]>([]);

  const clearForSceneSwitch = useCallback(() => {
    setSelection(null);
    setUndoStack([]);
    setRedoStack([]);
  }, []);
  const handleActiveError = useCallback(() => {
    toast({ variant: 'destructive', title: t('scenes.runActivateError') });
  }, [t, toast]);

  const session = useSceneSession({
    partyId,
    mode: 'run',
    readOnly,
    onActiveError: handleActiveError,
    onSceneSwitch: clearForSceneSwitch,
  });
  const {
    list,
    listError,
    loadList,
    roster,
    memberColors,
    sceneId: currentSceneId,
    setSceneId,
    sceneIdRef: currentSceneIdRef,
    scene,
    sceneRef,
    sceneLoading,
    sceneError,
    activeSceneId,
    showActive,
    view,
    applyView,
    zoomBy,
    resetView,
    saveController,
    markDirty,
    saveNow,
    flushSave,
    conflictRemote,
    reloadFromConflict,
    keepMineFromConflict,
    cancelConflict,
    applyScene,
    loadScene,
  } = session;

  // Начальная загрузка: показываем сцену из `?scene=` (кнопки «Вести игру»
  // из просмотра/редактора), иначе активную сцену стола, а если её нет —
  // первую в списке (в эфир её отправит бейдж «ТВ не в эфире» в шапке).
  // Найденную сцену мастеру сразу делаем активной; `?scene=` чистим, чтобы
  // перезагрузка не повторяла активацию. На телефоне (readOnly) сцену
  // открываем, но активную не переключаем: экран там только для чтения.
  const initialHandledRef = useRef(false);
  const aliveRef = useRef(true);
  useEffect(
    () => () => {
      aliveRef.current = false;
    },
    [],
  );
  useEffect(() => {
    if (initialHandledRef.current || !list) return;
    initialHandledRef.current = true;
    const requested = new URLSearchParams(window.location.search).get('scene');
    const requestedId =
      requested && list.scenes.some((item) => item.id === requested)
        ? requested
        : null;
    void (async () => {
      if (requestedId && !readOnly && list.activeSceneId !== requestedId) {
        await showActive(requestedId);
        if (!aliveRef.current) return;
      }
      if (!aliveRef.current) return;
      if (requestedId) setSceneId(requestedId);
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
  }, [list, readOnly, setSceneId, showActive]);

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
      setUndoStack((stack) => [...stack.slice(-49), current]);
      setRedoStack([]);
      applyScene(safe);
    },
    [applyScene, markDirty, readOnly, sceneRef],
  );

  const undoEdit = useCallback(() => {
    if (readOnly) return;
    setUndoStack((stack) => {
      const previous = stack[stack.length - 1];
      if (!previous) return stack;
      const current = sceneRef.current;
      markDirty(previous);
      applyScene(previous);
      if (current) setRedoStack((redo) => [...redo, current]);
      setSelection((currentSelection) =>
        currentSelection &&
        tokenIdsOf(currentSelection).every((id) =>
          previous.tokens.some((token) => token.id === id),
        )
          ? currentSelection
          : null,
      );
      return stack.slice(0, -1);
    });
  }, [applyScene, markDirty, readOnly, sceneRef]);

  const redoEdit = useCallback(() => {
    if (readOnly) return;
    setRedoStack((stack) => {
      const next = stack[stack.length - 1];
      if (!next) return stack;
      const current = sceneRef.current;
      markDirty(next);
      applyScene(next);
      if (current) setUndoStack((undo) => [...undo.slice(-49), current]);
      setSelection((currentSelection) =>
        currentSelection &&
        tokenIdsOf(currentSelection).every((id) =>
          next.tokens.some((token) => token.id === id),
        )
          ? currentSelection
          : null,
      );
      return stack.slice(0, -1);
    });
  }, [applyScene, markDirty, readOnly, sceneRef]);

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

  const openScene = useCallback(
    async (sceneId: string) => {
      if (readOnly) return;
      if (!list) return;
      if (sceneId === currentSceneIdRef.current) return;
      if (!(await flushSave())) return;
      // Переключение в списке — только предпросмотр у мастера: эфир остаётся
      // на прежней сцене, пока ГМ не отправит текущую кликом по серому бейджу
      // «ТВ не в эфире». Так можно готовить следующую сцену, не показывая её
      // игрокам; переход по порталу и «Вести игру» по-прежнему сразу в эфире.
      setSceneId(sceneId);
    },
    [currentSceneIdRef, flushSave, list, readOnly, setSceneId],
  );

  const toggleCurrentActive = useCallback(async () => {
    const id = currentSceneIdRef.current;
    if (!id) return;
    // В обе стороны: активная сцена снимается с эфира (ТВ показывает
    // заглушку), неактивная — отправляется в эфир.
    await showActive(activeSceneId === id ? null : id);
  }, [activeSceneId, currentSceneIdRef, showActive]);

  const transitionPortal = useCallback(
    async (portal: ScenePortal) => {
      if (readOnly) return;
      const current = sceneRef.current;
      if (!current || !list) return;
      const problem = portalProblem(current, list, portal);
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
      const ok = await showActive(portal.targetSceneId);
      if (!ok) return;
      setSceneId(portal.targetSceneId);
    },
    [flushSave, list, readOnly, sceneRef, setSceneId, showActive, t, toast],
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
    [mutate, readOnly, sceneRef, t],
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

  const retryScene = useCallback(() => {
    const id = currentSceneIdRef.current;
    if (id) void loadScene(id);
    else void loadList();
  }, [currentSceneIdRef, loadList, loadScene]);

  const goToEditor = useCallback(async () => {
    const id = currentSceneIdRef.current;
    if (!id) return;
    if (!(await flushSave())) return;
    router.push(tableSceneEditorPath(partyId, id));
  }, [currentSceneIdRef, flushSave, partyId, router]);

  const goBack = useCallback(async () => {
    if (!(await flushSave())) return;
    // Ведение — отдельный маршрут, но «назад» ведёт туда, откуда пришёл:
    // обычно это стол с той же вкладкой и слоем сцены, чей URL лежит в
    // истории. Холодный вход (закладка/F5) заменяет запись на обзор стола,
    // а не добавляет шаг и не открывает поверх истории вкладку «Сцены».
    navigateBackTo(tablePath(partyId));
  }, [flushSave, navigateBackTo, partyId]);

  const retryList = useCallback(async () => {
    await loadList();
  }, [loadList]);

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
