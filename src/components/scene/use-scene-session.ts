'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  fetchSceneRecord,
  type SceneListData,
} from '@/components/scene/scene-client';
import { clearSceneDraft } from '@/components/scene/scene-draft-storage';
import {
  restoreSceneDraft,
  sceneDraftToastKey,
} from '@/components/scene/scene-draft-upgrade';
import {
  SCENE_VIEW_DEFAULT,
  type SceneView,
} from '@/components/scene/scene-editor-types';
import { applySavedSceneToList } from '@/components/scene/scene-list-update';
import type { SceneRosterEntry } from '@/components/scene/scene-roster';
import {
  sceneSaveErrorKey,
  type SceneSaveErrorInfo,
} from '@/components/scene/scene-save-errors';
import type { SceneSaveController } from '@/components/scene/use-scene-save';
import { useTranslation } from '@/context/language-context';
import { usePartyLiveTopics } from '@/hooks/use-party-live';
import { useToast } from '@/hooks/use-toast';
import { sceneSaveBody, type SceneRecord } from '@/lib/scene';

import { useSceneActiveScene } from './use-scene-active-scene';
import { useSceneCamera } from './use-scene-camera';
import { useSceneData, type SceneLiveOptions } from './use-scene-data';
import { useSceneSave } from './use-scene-save';
import { useSceneViews } from './use-scene-views';

type SceneSessionMode = 'edit' | 'run';

export interface UseSceneSessionOptions {
  partyId: string;
  mode: SceneSessionMode;
  readOnly: boolean;
  /** Сцена из URL/входа; сеанс выбирает её, если она есть в списке. */
  initialSceneId?: string | null;
  /** Тост ошибки переключения эфира: у режимов разные ключи. */
  onActiveError: () => void;
  /** Сбросить режимное состояние (undo, выделение) при смене документа. */
  onSceneSwitch?: () => void;
  /** Адрес/темы потока стола; без них сцены остаются разовыми загрузками. */
  live?: SceneLiveOptions;
}

/**
 * ─── LANDMARK: SCENE SESSION ───────────────────────────────────────────────
 * Один сценный сеанс для редактирования и ведения: список/ростер, текущая
 * сцена, её загрузка, сохранение, конфликт, активная сцена и камера.
 *
 * Режимные хуки оставляют себе только свои инструменты: undo/redo и выбор
 * токенов — у ведения, primitives/инструменты — у редактора. Политика
 * сохранения различается: редактор пишет полный документ и держит черновик,
 * ведение — только `tokens`/`initiative`, с дебаунсом 900 мс и без черновика.
 *
 * `mode` входит в `policyKey` сохранения. Вызывающий, который меняет режим,
 * обязан сначала дождаться `flushSave`: после смены ключа контроллер
 * пересоздаётся с текущим документом и его `rev`.
 */
export interface SceneSession {
  list: SceneListData | null;
  listError: boolean;
  setList: React.Dispatch<React.SetStateAction<SceneListData | null>>;
  applyList: (next: SceneListData) => void;
  loadList: () => Promise<SceneListData | null>;
  reorderScenes: (ids: string[]) => Promise<void>;
  roster: SceneRosterEntry[];
  memberColors: Record<string, string>;
  /** Режим регистрирует сброс undo/выделения при смене документа. */
  setSceneSwitch: (handler: (() => void) | undefined) => void;
  /** Текущая сцена мастера (не обязательно активная на ТВ). */
  sceneId: string | null;
  setSceneId: React.Dispatch<React.SetStateAction<string | null>>;
  sceneIdRef: React.MutableRefObject<string | null>;
  scene: SceneRecord | null;
  sceneRef: React.MutableRefObject<SceneRecord | null>;
  sceneLoading: boolean;
  sceneError: boolean;
  loadScene: (sceneId: string) => Promise<void>;
  activeSceneId: string | null;
  showActive: (sceneId: string | null) => Promise<boolean>;
  view: SceneView;
  views: Record<string, SceneView>;
  applyView: (view: SceneView) => void;
  forgetView: (sceneId: string) => void;
  zoomBy: (factor: number) => void;
  zoomTo: (percent: number) => void;
  resetView: () => void;
  saveController: SceneSaveController;
  markDirty: (next: SceneRecord) => void;
  saveNow: () => Promise<boolean>;
  saveDirty: boolean;
  saveSaving: boolean;
  /** Дождаться PATCH и дослать правки; `false` — переходить/менять режим нельзя. */
  flushSave: () => Promise<boolean>;
  stashDraft: () => void;
  conflictRemote: SceneRecord | null;
  setConflictRemote: (remote: SceneRecord | null) => void;
  reloadFromConflict: () => void;
  keepMineFromConflict: () => void;
  cancelConflict: () => void;
  applyScene: (next: SceneRecord | null) => void;
}

const RUN_AUTOSAVE_MS = 900;

export function useSceneSession({
  partyId,
  mode,
  readOnly,
  initialSceneId,
  onActiveError,
  onSceneSwitch,
  live,
}: UseSceneSessionOptions): SceneSession {
  const { t } = useTranslation();
  const { toast } = useToast();
  const {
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
  } = useSceneData(partyId, {
    initialScene: mode === 'run' ? 'active' : 'remembered',
    initialSceneId,
    // Ведение без сцены в URL открывает активную, а если её нет — последнюю
    // открытую мастером; запоминание нужно как fallback, но не вместо эфира.
    remember: true,
    ...(live ? { live } : {}),
  });

  const [scene, setScene] = useState<SceneRecord | null>(null);
  const [sceneLoading, setSceneLoading] = useState(false);
  const [sceneError, setSceneError] = useState(false);
  const [conflictRemote, setConflictRemote] = useState<SceneRecord | null>(
    null,
  );
  const sceneRef = useRef<SceneRecord | null>(null);
  const sceneIdRef = useRef<string | null>(selectedId);
  const modeRef = useRef(mode);
  const loadRequestRef = useRef(0);
  const liveRequestRef = useRef(0);
  const activeErrorRef = useRef(onActiveError);
  const sceneSwitchRef = useRef(onSceneSwitch);
  const setSceneSwitch = useCallback((handler: (() => void) | undefined) => {
    sceneSwitchRef.current = handler;
  }, []);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    activeErrorRef.current = onActiveError;
  }, [onActiveError]);
  useEffect(() => {
    sceneSwitchRef.current = onSceneSwitch;
  }, [onSceneSwitch]);

  useEffect(() => {
    sceneIdRef.current = selectedId;
    liveRequestRef.current += 1;
  }, [selectedId]);

  const applyScene = useCallback((next: SceneRecord | null) => {
    sceneRef.current = next;
    setScene(next);
  }, []);

  const handleActiveError = useCallback(() => {
    activeErrorRef.current();
  }, []);

  const { showActive } = useSceneActiveScene({
    partyId,
    list,
    setList,
    onError: handleActiveError,
  });

  const handleSaved = useCallback(
    (saved: SceneRecord, normalized?: boolean) => {
      setConflictRemote(null);
      const current = sceneRef.current;
      if (current && current.id === saved.id) {
        applyScene(
          mode === 'edit' && normalized
            ? saved
            : { ...current, rev: saved.rev, updatedAt: saved.updatedAt },
        );
      }
      setList((next) => (next ? applySavedSceneToList(next, saved) : next));
    },
    [applyScene, mode, setList],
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

  const handleSaveTimeout = useCallback(() => {
    toast({ title: t('scenes.saveTimeout') });
  }, [t, toast]);

  // Ведение физически не отправляет геометрию: только токены и инициативу.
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
    policyKey: mode,
    autosaveMs: mode === 'run' ? RUN_AUTOSAVE_MS : undefined,
    saveBody: mode === 'run' ? saveRunBody : undefined,
    runtimeSave: mode === 'run',
    persistDraft: mode === 'edit',
    onSaved: handleSaved,
    onConflict: handleConflict,
    onError: handleSaveError,
    onTimeout: mode === 'edit' ? handleSaveTimeout : undefined,
  });
  const {
    markDirty: markDirtyRaw,
    reset: resetSceneSave,
    saveNow: rawSaveNow,
    dirty: saveDirty,
    saving: saveSaving,
    stashDraft,
  } = saveController;

  // Синхронные refs для flushSave: правка в том же тике (мутация → портал)
  // ещё не успела дойти до состояния хука сохранения.
  const saveStatusRef = useRef(saveController.status);
  const saveDirtyRef = useRef(saveController.dirty);
  useEffect(() => {
    saveStatusRef.current = saveController.status;
    saveDirtyRef.current = saveController.dirty;
  }, [saveController.dirty, saveController.status]);

  const liveSceneTopic = live?.sceneTopic;
  const selectedLiveTopics = useMemo(
    () => (selectedId && liveSceneTopic ? [liveSceneTopic(selectedId)] : []),
    [liveSceneTopic, selectedId],
  );
  const refreshSelectedScene = useCallback(
    (change?: { revisions?: Readonly<Record<string, number>> }) => {
      if (!live || !liveSceneTopic) return;
      const id = selectedId;
      const local = sceneRef.current;
      if (!id || !local || local.id !== id) return;
      const revision = change?.revisions?.[liveSceneTopic(id)];
      if (revision !== undefined && revision <= local.rev) return;
      if (saveDirtyRef.current) return;
      if (
        saveStatusRef.current === 'saving' ||
        saveStatusRef.current === 'dirty' ||
        saveStatusRef.current === 'error'
      ) {
        return;
      }
      if (conflictRemote) return;
      const requestId = liveRequestRef.current + 1;
      liveRequestRef.current = requestId;
      void fetchSceneRecord(partyId, id)
        .then((record) => {
          if (liveRequestRef.current !== requestId) return;
          if (sceneIdRef.current !== id) return;
          if (!record) {
            void loadList();
            return;
          }
          if (record.rev <= (sceneRef.current?.rev ?? 0)) return;
          if (saveDirtyRef.current) return;
          if (
            saveStatusRef.current === 'saving' ||
            saveStatusRef.current === 'dirty' ||
            saveStatusRef.current === 'error'
          ) {
            return;
          }
          if (conflictRemote) return;
          applyScene(record);
          resetSceneSave(record);
          setList((next) =>
            next ? applySavedSceneToList(next, record) : next,
          );
        })
        .catch(() => undefined);
    },
    [
      applyScene,
      conflictRemote,
      live,
      liveSceneTopic,
      loadList,
      partyId,
      resetSceneSave,
      selectedId,
      setList,
    ],
  );
  usePartyLiveTopics({
    enabled: Boolean(live?.streamUrl && liveSceneTopic && selectedId),
    streamUrl: live?.streamUrl ?? null,
    topics: selectedLiveTopics,
    onChange: (change) => refreshSelectedScene(change),
    onResume: () => refreshSelectedScene(),
  });

  const markDirty = useCallback(
    (next: SceneRecord) => {
      saveDirtyRef.current = true;
      markDirtyRaw(next);
    },
    [markDirtyRaw],
  );
  const saveNow = useCallback(async (): Promise<boolean> => {
    const ok = await rawSaveNow();
    if (ok) saveDirtyRef.current = false;
    return ok;
  }, [rawSaveNow]);

  const { views, restoreView, saveView, forgetView } = useSceneViews(partyId);
  const view = selectedId
    ? (views[selectedId] ?? SCENE_VIEW_DEFAULT)
    : SCENE_VIEW_DEFAULT;

  const applyView = useCallback(
    (next: SceneView) => {
      if (!selectedId) return;
      saveView(selectedId, next);
    },
    [saveView, selectedId],
  );

  const { zoomBy, zoomTo, resetView } = useSceneCamera({ view, applyView });

  const loadScene = useCallback(
    async (requestedId: string) => {
      const requestId = loadRequestRef.current + 1;
      loadRequestRef.current = requestId;
      setSceneLoading(true);
      setSceneError(false);
      if (sceneRef.current && sceneRef.current.id !== requestedId) {
        stashDraft();
        applyScene(null);
        sceneSwitchRef.current?.();
      }
      try {
        const record = await fetchSceneRecord(partyId, requestedId);
        if (loadRequestRef.current !== requestId) return;
        if (!record) {
          const next = await loadList();
          if (loadRequestRef.current !== requestId) return;
          applyScene(null);
          resetSceneSave(null);
          sceneSwitchRef.current?.();
          if (modeRef.current === 'edit') {
            setSceneError(false);
            return;
          }
          toast({ variant: 'destructive', title: t('scenes.runSceneMissing') });
          const fallback =
            next?.scenes.find((item) => item.id === next.activeSceneId)?.id ??
            next?.scenes[0]?.id ??
            null;
          if (fallback && fallback !== requestedId) {
            setSelectedId(fallback);
          } else {
            setSceneError(true);
          }
          return;
        }
        // Камеру восстанавливаем до показа сцены: иначе канвас смонтировался
        // бы с дефолтным видом и мог зафиксировать его до сохранённого.
        restoreView(record.id);
        applyScene(record);
        resetSceneSave(record);
        if (modeRef.current === 'edit') {
          // Черновик поднимаем до текущей схемы и применяем, только если он
          // относится к той же ревизии серверной сцены.
          const draft = restoreSceneDraft(partyId, requestedId, record);
          if (draft.status === 'restored') {
            applyScene(draft.scene);
            markDirtyRaw(draft.scene);
          } else if (draft.status === 'outdated') {
            clearSceneDraft(partyId, requestedId);
          }
          const draftToast = sceneDraftToastKey(draft.status);
          if (draftToast) toast({ title: t(draftToast) });
        }
        setConflictRemote(null);
        setSceneError(false);
        sceneSwitchRef.current?.();
      } catch {
        if (loadRequestRef.current !== requestId) return;
        setSceneError(true);
        if (modeRef.current === 'edit') {
          toast({ variant: 'destructive', title: t('scenes.loadError') });
        }
      } finally {
        if (loadRequestRef.current === requestId) setSceneLoading(false);
      }
    },
    [
      applyScene,
      loadList,
      markDirtyRaw,
      partyId,
      resetSceneSave,
      restoreView,
      setSelectedId,
      stashDraft,
      t,
      toast,
    ],
  );

  // Эффект зависит только от выбора сцены: смена политики сохранения
  // (режим) пересоздаёт контроллер и его callbacks, но не документ. Иначе
  // переключение «Ведение/Редактирование» делало бы лишний GET сцены.
  const loadSceneRef = useRef(loadScene);
  useEffect(() => {
    loadSceneRef.current = loadScene;
  }, [loadScene]);
  useEffect(() => {
    if (!selectedId) {
      loadRequestRef.current += 1;
      applyScene(null);
      setSceneLoading(false);
      return;
    }
    const kickoff = window.setTimeout(
      () => void loadSceneRef.current(selectedId),
      0,
    );
    return () => window.clearTimeout(kickoff);
  }, [applyScene, selectedId]);

  const flushSave = useCallback(async (): Promise<boolean> => {
    if (readOnly) return true;
    const status = saveStatusRef.current;
    if (
      status === 'saving' ||
      status === 'dirty' ||
      status === 'error' ||
      saveDirtyRef.current
    ) {
      return saveNow();
    }
    return true;
  }, [readOnly, saveNow]);

  const reloadFromConflict = useCallback(() => {
    setConflictRemote(null);
    const id = sceneRef.current?.id;
    if (!id) return;
    clearSceneDraft(partyId, id);
    void loadScene(id);
    void loadList();
  }, [loadList, loadScene, partyId]);

  const keepMineFromConflict = useCallback(() => {
    if (!conflictRemote) return;
    saveController.forceSave(conflictRemote.rev);
    setConflictRemote(null);
  }, [conflictRemote, saveController]);

  const cancelConflict = useCallback(() => {
    setConflictRemote(null);
  }, []);

  const activeSceneId = list?.activeSceneId ?? null;

  return {
    list,
    listError,
    setList,
    applyList,
    loadList,
    reorderScenes,
    roster,
    memberColors,
    setSceneSwitch,
    sceneId: selectedId,
    setSceneId: setSelectedId,
    sceneIdRef,
    scene,
    sceneRef,
    sceneLoading,
    sceneError,
    loadScene,
    activeSceneId,
    showActive,
    view,
    views,
    applyView,
    forgetView,
    zoomBy,
    zoomTo,
    resetView,
    saveController,
    markDirty,
    saveNow,
    saveDirty,
    saveSaving,
    flushSave,
    stashDraft,
    conflictRemote,
    setConflictRemote,
    reloadFromConflict,
    keepMineFromConflict,
    cancelConflict,
    applyScene,
  };
}
