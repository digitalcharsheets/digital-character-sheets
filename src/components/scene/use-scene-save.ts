'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  clearSceneDraft,
  saveSceneDraft,
} from '@/components/scene/scene-draft-storage';
import {
  applySavedRevision,
  sceneSaveBody,
  type SceneRecord,
} from '@/lib/scene';
import {
  createSaveController,
  type SaveAdapter,
  type SaveController,
  type SaveResult,
  type SaveStatus,
} from '@/lib/storage/client';

/**
 * ─── LANDMARK: SCENE SAVE PIPELINE ────────────────────────────────────────
 * Сохранение сцены как в редакторах: ручное (`Ctrl+S`/кнопка) — основной
 * путь, страховочный автосейв раз в минуту и на уходе со страницы.
 *
 * Почему так, а не автосейв на каждое движение: P4 сохранял по паузе 1,2 с с
 * `If-Match` из черновика, и при быстрых правках в полёте оказывалась
 * устаревшая `rev` — сервер отвечал `409`, автосейв останавливался. Здесь
 * истина — `rev` из последнего ответа сервера, PATCH всегда один в полёте,
 * а изменения, пришедшие во время сохранения, сразу ставятся в очередь.
 *
 * `409` не «лечится» молча: вызывающий показывает диалог, и только человек
 * решает — перезагрузить серверную версию или сохранить свою.
 *
 * Политика `autosave` (статус, `rev`, таймер, «правка в полёте») живёт в
 * `@/lib/storage/client`; хук оставляет транспорту сцены диалог конфликта,
 * черновик в `sessionStorage` и предупреждение при уходе со страницы.
 */

const SAFETY_AUTOSAVE_MS = 60_000;

export type SceneSaveStatus = 'clean' | 'dirty' | 'saving' | 'saved' | 'error';

export interface SceneSaveController {
  status: SceneSaveStatus;
  dirty: boolean;
  saving: boolean;
  /** Черновик изменился: вызывается из мутаций редактора. */
  markDirty: (next: SceneRecord) => void;
  /** Сохранить сейчас (ручная кнопка/Ctrl+S); `true` — сервер принял. */
  saveNow: () => Promise<boolean>;
  /** Сохранить поверх серверной версии после выбора в диалоге 409. */
  forceSave: (serverRev: number) => void;
  /** Перечитать серверную версию (после reload/без сохранения). */
  reset: (scene: SceneRecord | null) => void;
}

export interface UseSceneSaveOptions {
  partyId: string;
  scene: SceneRecord | null;
  readOnly: boolean;
  onSaved: (saved: SceneRecord) => void;
  onConflict: (remote: SceneRecord) => void;
  onError: () => void;
}

/** Статус контроллера — статус экрана: конфликт показывается как «грязно». */
function toSceneStatus(status: SaveStatus): SceneSaveStatus {
  if (status === 'conflict') return 'dirty';
  if (status === 'clean' || status === 'dirty' || status === 'saved') {
    return status;
  }
  if (status === 'saving') return 'saving';
  return 'error';
}

async function fetchScene(
  partyId: string,
  sceneId: string,
): Promise<SceneRecord | null> {
  try {
    const response = await fetch(`/api/parties/${partyId}/scenes/${sceneId}`, {
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { scene?: SceneRecord };
    return body.scene ?? null;
  } catch {
    return null;
  }
}

export function useSceneSave({
  partyId,
  scene,
  readOnly,
  onSaved,
  onConflict,
  onError,
}: UseSceneSaveOptions): SceneSaveController {
  const [status, setStatus] = useState<SceneSaveStatus>('clean');
  const statusRef = useRef<SceneSaveStatus>('clean');
  const callbacksRef = useRef({ onSaved, onConflict, onError });
  const controllerRef = useRef<{
    partyId: string;
    readOnly: boolean;
    controller: SaveController<SceneRecord>;
  } | null>(null);
  /** id сцены, для которой открыт контроллер: смена id = новый документ. */
  const sceneIdRef = useRef<string | null>(scene?.id ?? null);

  useEffect(() => {
    callbacksRef.current = { onSaved, onConflict, onError };
  }, [onSaved, onConflict, onError]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  // Контроллер один на стол/режим: транспорт читает актуальные callbacks через
  // ref, а при переходе к другому столу старый экземпляр уничтожается.
  if (
    !controllerRef.current ||
    controllerRef.current.partyId !== partyId ||
    controllerRef.current.readOnly !== readOnly
  ) {
    controllerRef.current?.controller.destroy();
    const controller = createSaveController<SceneRecord>({
      id: scene?.id ?? 'scene',
      policy: 'autosave',
      initial: scene,
      autosaveMs: SAFETY_AUTOSAVE_MS,
      canSave: () => !readOnly,
      onStatus: (next) => setStatus(toSceneStatus(next)),
      applySaved: (current, sent, result) => {
        const saved = result.data as SceneRecord | undefined;
        if (!saved) return current;
        return applySavedRevision(current ?? null, sent, saved) ?? undefined;
      },
      adapter: {
        save: (async ({
          id,
          data,
          ifMatch,
          keepalive,
        }): Promise<SaveResult> => {
          const response = await fetch(`/api/parties/${partyId}/scenes/${id}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              'If-Match': ifMatch,
            },
            body: JSON.stringify(sceneSaveBody(data)),
            ...(keepalive ? { keepalive: true } : {}),
          });

          if (response.status === 409) {
            // Пока шёл PATCH, мастер мог уйти на другую сцену: тогда конфликт
            // уже не про текущий экран, и диалог поверх новой сцены не нужен.
            if (controller.getData()?.id !== id) return { status: 200 };
            const remote =
              (await fetchScene(partyId, id)) ??
              ({ ...data, rev: data.rev + 1 } as SceneRecord);
            callbacksRef.current.onConflict(remote);
            return { status: 409, conflict: true };
          }
          if (!response.ok) {
            return { status: response.status };
          }
          const body = (await response.json()) as { scene?: SceneRecord };
          if (!body.scene) return { status: null };
          clearSceneDraft(partyId, id);
          callbacksRef.current.onSaved(body.scene);
          return {
            status: response.status,
            rev: body.scene.rev,
            data: body.scene,
          };
        }) as SaveAdapter<SceneRecord>['save'],
      },
    });
    controllerRef.current = { partyId, readOnly, controller };
    sceneIdRef.current = scene?.id ?? null;
  }
  const controller = controllerRef.current.controller;

  // Смена документа (другая сцена) — новый базовый rev и чистый статус.
  // Правка той же сцены сюда не входит: черновик ведёт markDirty.
  useEffect(() => {
    const nextId = scene?.id ?? null;
    if (sceneIdRef.current === nextId) return;
    sceneIdRef.current = nextId;
    controller.reset(scene);
  }, [controller, scene]);

  const markDirty = useCallback(
    (next: SceneRecord) => {
      if (readOnly) return;
      controller.markDirty(next);
    },
    [controller, readOnly],
  );

  const saveNow = useCallback(() => controller.saveNow(), [controller]);

  const forceSave = useCallback(
    (serverRev: number) => {
      void controller.forceSave(serverRev);
    },
    [controller],
  );

  const reset = useCallback(
    (next: SceneRecord | null) => {
      controller.reset(next);
    },
    [controller],
  );

  // Размонтирование редактора (переход на другую вкладку стола) не должно
  // стоить черновика: отдаём его sessionStorage, восстановим при возврате.
  useEffect(() => {
    if (readOnly) return;
    return () => {
      const draft = controller.getData();
      if (
        draft &&
        (statusRef.current === 'dirty' || statusRef.current === 'error')
      ) {
        saveSceneDraft(partyId, draft);
      }
    };
  }, [controller, partyId, readOnly]);

  // Уход со страницы: предупреждение и последняя попытка сохранить.
  // Страховочный 60-секундный автосейв ведёт сам контроллер.
  useEffect(() => {
    if (readOnly) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (status !== 'dirty' && status !== 'error') return;
      event.preventDefault();
      event.returnValue = '';
    };
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'hidden') return;
      if (status !== 'dirty') return;
      const draft = controller.getData();
      if (draft) saveSceneDraft(partyId, draft);
      void controller.saveNow({ keepalive: true });
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [controller, partyId, readOnly, status]);

  return {
    status,
    dirty: status === 'dirty' || status === 'error',
    saving: status === 'saving',
    markDirty,
    saveNow,
    forceSave,
    reset,
  };
}
