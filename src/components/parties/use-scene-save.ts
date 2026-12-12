'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  applySavedRevision,
  sceneIfMatch,
  sceneSaveBody,
} from '@/lib/parties/scene-save-body';
import type { SceneRecord } from '@/lib/parties/scene-types';

import { clearSceneDraft, saveSceneDraft } from './scene-draft-storage';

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

  const draftRef = useRef<SceneRecord | null>(scene);
  const serverRevRef = useRef<number | null>(scene?.rev ?? null);
  const inFlightRef = useRef(false);
  const pendingRef = useRef(false);
  const versionRef = useRef(0);
  // Статус нужен в cleanup-эффектах и обработчике visibility: state-замыкание
  // там устаревает, а черновик сохранять надо по факту «есть несохранённое».
  const statusRef = useRef<SceneSaveStatus>('clean');
  const timerRef = useRef<number | null>(null);
  const callbacksRef = useRef({ onSaved, onConflict, onError });

  useEffect(() => {
    callbacksRef.current = { onSaved, onConflict, onError };
  }, [onSaved, onConflict, onError]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  // Смена документа (другая сцена) — новый базовый rev и чистый статус.
  // Правка той же сцены сюда не входит: черновик ведёт markDirty.
  useEffect(() => {
    if (draftRef.current?.id === scene?.id) return;
    draftRef.current = scene;
    serverRevRef.current = scene?.rev ?? null;
    versionRef.current = 0;
    // Отложенный сброс статуса: синхронный setState в эффекте дал бы
    // каскадный рендер сразу после монтирования.
    const timer = window.setTimeout(() => setStatus('clean'), 0);
    return () => window.clearTimeout(timer);
  }, [scene]);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const performSaveRef = useRef<
    (revOverride?: number, keepalive?: boolean) => Promise<boolean>
  >(async () => true);

  const performSave = useCallback(
    async (revOverride?: number, keepalive = false): Promise<boolean> => {
      const draft = draftRef.current;
      const rev = revOverride ?? serverRevRef.current;
      if (!draft || rev === null || readOnly) return true;
      if (inFlightRef.current) {
        pendingRef.current = true;
        return false;
      }

      inFlightRef.current = true;
      pendingRef.current = false;
      clearTimer();
      setStatus('saving');
      const versionAtStart = versionRef.current;
      let conflictHit = false;

      try {
        const response = await fetch(
          `/api/parties/${partyId}/scenes/${draft.id}`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              'If-Match': sceneIfMatch(rev),
            },
            body: JSON.stringify(sceneSaveBody(draft)),
            ...(keepalive ? { keepalive: true } : {}),
          },
        );

        if (response.status === 409) {
          // Пока шёл PATCH, мастер мог уйти на другую сцену: тогда конфликт
          // уже не про текущий экран, и диалог поверх новой сцены не нужен.
          if (draftRef.current?.id !== draft.id) return true;
          conflictHit = true;
          pendingRef.current = false;
          const remote =
            (await fetchScene(partyId, draft.id)) ??
            ({ ...draft, rev: rev + 1 } as SceneRecord);
          callbacksRef.current.onConflict(remote);
          setStatus('dirty');
          return false;
        }
        if (!response.ok) throw new Error(`save ${response.status}`);

        const body = (await response.json()) as { scene?: SceneRecord };
        if (!body.scene) throw new Error('saved scene is empty');
        const saved = body.scene;
        clearSceneDraft(partyId, draft.id);
        const current = draftRef.current;
        const sameScene = current !== null && current.id === draft.id;
        // Правки, сделанные во время запроса, остаются в черновике: сохраняем
        // только новые rev/updatedAt. Иначе следующая очередь отправила бы
        // устаревший снимок, а UI показал бы «сохранено».
        draftRef.current = applySavedRevision(current, draft, saved);
        if (!sameScene) return true;
        serverRevRef.current = saved.rev;
        callbacksRef.current.onSaved(saved);
        if (versionRef.current !== versionAtStart) {
          // Пока сохраняли, мастер продолжил править: сразу в очередь.
          pendingRef.current = true;
          setStatus('dirty');
        } else {
          setStatus('saved');
        }
        return true;
      } catch {
        if (draftRef.current?.id === draft.id) {
          callbacksRef.current.onError();
          setStatus('error');
        }
        return false;
      } finally {
        inFlightRef.current = false;
        if (!conflictHit && pendingRef.current) {
          pendingRef.current = false;
          void performSaveRef.current();
        }
      }
    },
    [clearTimer, partyId, readOnly],
  );

  useEffect(() => {
    performSaveRef.current = performSave;
  }, [performSave]);

  const markDirty = useCallback(
    (next: SceneRecord) => {
      if (readOnly) return;
      draftRef.current = next;
      versionRef.current += 1;
      setStatus('dirty');
    },
    [readOnly],
  );

  const saveNow = useCallback(() => performSave(), [performSave]);

  const forceSave = useCallback(
    (serverRev: number) => {
      serverRevRef.current = serverRev;
      void performSave(serverRev);
    },
    [performSave],
  );

  const reset = useCallback(
    (next: SceneRecord | null) => {
      clearTimer();
      draftRef.current = next;
      serverRevRef.current = next?.rev ?? null;
      versionRef.current = 0;
      pendingRef.current = false;
      setStatus('clean');
    },
    [clearTimer],
  );

  // Размонтирование редактора (переход на другую вкладку стола) не должно
  // стоить черновика: отдаём его sessionStorage, восстановим при возврате.
  useEffect(() => {
    if (readOnly) return;
    return () => {
      const draft = draftRef.current;
      if (
        draft &&
        (statusRef.current === 'dirty' || statusRef.current === 'error')
      ) {
        saveSceneDraft(partyId, draft);
      }
    };
  }, [partyId, readOnly]);

  // Страховочный автосейв: редактор работает без явных «точек сохранения»,
  // падение вкладки не должно стоить всей сцены.
  useEffect(() => {
    if (readOnly || status !== 'dirty') return;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void performSave(undefined, true);
    }, SAFETY_AUTOSAVE_MS);
    return clearTimer;
  }, [clearTimer, performSave, readOnly, status]);

  // Уход со страницы: предупреждение и последняя попытка сохранить.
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
      const draft = draftRef.current;
      if (draft) saveSceneDraft(partyId, draft);
      void performSave(undefined, true);
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [partyId, performSave, readOnly, status]);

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
