'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  clearSceneDraft,
  saveSceneDraft,
} from '@/components/scene/scene-draft-storage';
import {
  applySavedRevision,
  SCENE_SAVE_HEADER,
  SCENE_SAVE_RUNTIME,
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

import {
  sceneSaveBlockReason,
  type SceneSaveErrorInfo,
} from './scene-save-errors';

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
  /**
   * Сохранить текущий несохранённый черновик в sessionStorage, не меняя
   * состояние контроллера. Нужен перед сменой сцены: иначе правки прежней
   * сцены, уже забранные из хранилища, пропали бы при ошибке загрузки новой.
   */
  stashDraft: () => void;
}

export interface UseSceneSaveOptions {
  partyId: string;
  scene: SceneRecord | null;
  readOnly: boolean;
  /** `normalized` — правок в полёте не было, ответ сервера можно взять целиком. */
  onSaved: (saved: SceneRecord, normalized?: boolean) => void;
  onConflict: (remote: SceneRecord) => void;
  /** `info` заполнен, когда сервер назвал машинную причину отказа. */
  onError: (info?: SceneSaveErrorInfo) => void;
  /**
   * PATCH не завершился за дедлайн ожидания: запрос не отменён, черновик уже
   * отдан в sessionStorage, редактор остаётся открытым.
   */
  onTimeout?: () => void;
  /**
   * Период автосохранения после правки. По умолчанию — страховочные 60 с
   * редактора; экран ведения сохраняет live-состояние сам, без кнопки Save,
   * поэтому ему нужен короткий дебаунс.
   */
  autosaveMs?: number;
  /**
   * Тело PATCH. По умолчанию — вся сцена (`sceneSaveBody`); ведение отправляет
   * только живое состояние (токены и инициативу), чтобы не трогать геометрию
   * и переходы, авторство которых остаётся в редакторе.
   */
  saveBody?: (scene: SceneRecord) => unknown;
  /** Сохранение ведения: помечает PATCH runtime-заголовком без `.bak`. */
  runtimeSave?: boolean;
  /** Писать ли черновик в `sessionStorage`; у ведения он свой и не нужен. */
  persistDraft?: boolean;
  /**
   * Политика сохранения (режим мастерской). Смена ключа пересоздаёт
   * контроллер после того, как вызывающий дождётся PATCH; документ и `rev`
   * при этом не теряются — новый контроллер стартует с текущей сцены.
   */
  policyKey?: string;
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

/**
 * Дедлайн ожидания PATCH: зависший запрос не должен держать «Готово»/Esc
 * бесконечно. По истечении редактор остаётся открытым, черновик пишется в
 * sessionStorage, а сам PATCH продолжается и поздний ответ обрабатывается
 * штатно (`saved`/`error`/конфликт). 10–15 с — компромисс между медленной
 * сетью и живым отзывом кнопки.
 */
const SCENE_SAVE_WAIT_TIMEOUT_MS = 12_000;
/** Шаг опроса статуса: событийной подписки у контроллера нет. */
const SAVE_SETTLE_POLL_MS = 25;

/**
 * Дождаться, пока контроллер закончит цепочку PATCH-ей. `saveNow` во время
 * идущего запроса возвращает false и ставит продолжение в очередь, поэтому
 * «Готово»/Esc должны смотреть на фактический статус, а не на этот false.
 * Итог — только подтверждённое сервером сохранение (`clean` — сцену успели
 * перечитать, ждать больше нечего); по дедлайну возвращается false, не
 * отменяя запрос.
 */
async function waitForSaveToSettle(
  controller: SaveController<SceneRecord>,
  timeoutMs = SCENE_SAVE_WAIT_TIMEOUT_MS,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (isSaving(controller)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return false;
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(SAVE_SETTLE_POLL_MS, remaining)),
    );
  }
  return controller.status === 'saved' || controller.status === 'clean';
}

/** Геттер статуса через функцию: TS не сужает `controller.status` после await. */
function isSaving(controller: SaveController<SceneRecord>): boolean {
  return controller.status === 'saving';
}

export function useSceneSave({
  partyId,
  scene,
  readOnly,
  onSaved,
  onConflict,
  onError,
  onTimeout,
  autosaveMs,
  saveBody,
  runtimeSave = false,
  persistDraft = true,
  policyKey = 'default',
}: UseSceneSaveOptions): SceneSaveController {
  const saveBodyFn = saveBody ?? sceneSaveBody;
  const [status, setStatus] = useState<SceneSaveStatus>('clean');
  const callbacksRef = useRef({ onSaved, onConflict, onError, onTimeout });
  const controllerRef = useRef<{
    partyId: string;
    readOnly: boolean;
    policyKey: string;
    runtimeSave: boolean;
    controller: SaveController<SceneRecord>;
  } | null>(null);
  /** id сцены, для которой открыт контроллер: смена id = новый документ. */
  const sceneIdRef = useRef<string | null>(scene?.id ?? null);

  useEffect(() => {
    callbacksRef.current = { onSaved, onConflict, onError, onTimeout };
  }, [onSaved, onConflict, onError, onTimeout]);

  // Контроллер один на стол/режим: транспорт читает актуальные callbacks через
  // ref, а при переходе к другому столу старый экземпляр уничтожается.
  if (
    !controllerRef.current ||
    controllerRef.current.partyId !== partyId ||
    controllerRef.current.readOnly !== readOnly ||
    controllerRef.current.policyKey !== policyKey ||
    controllerRef.current.runtimeSave !== runtimeSave
  ) {
    controllerRef.current?.controller.destroy();
    // Черновик читаем через ref: ссылка на создаваемый `controller` внутри
    // его же инициализатора даёт циклический вывод типа.
    const draftOf = (): SceneRecord | undefined =>
      controllerRef.current?.controller.getData();
    const controller = createSaveController<SceneRecord>({
      id: scene?.id ?? 'scene',
      policy: 'autosave',
      initial: scene,
      autosaveMs: autosaveMs ?? SAFETY_AUTOSAVE_MS,
      // Автосейв не отправляет заведомо невалидный документ; ручное
      // сохранение и «Готово» получают причину отказа тостом в saveNow.
      canSave: (): boolean =>
        !readOnly &&
        sceneSaveBlockReason(draftOf(), {
          fullValidation: saveBody === undefined,
        }) === null,
      onStatus: (next) => setStatus(toSceneStatus(next)),
      // 409 адаптер разбирает сам: layout_conflict уходит в onError с кодом
      // портала, rev_mismatch — в onConflict с диалогом. Остальные отказы
      // (400/5xx/сеть) без этого колбэка оставались бы только бейджем
      // «Save failed» без объяснения, поэтому показываем общий тост.
      onError: (result) => {
        if (result.status !== 409) callbacksRef.current.onError();
      },
      applySaved: (current, sent, result) => {
        const saved = result.data as SceneRecord | undefined;
        if (!saved) return current;
        // Правок в полёте не было: ответ сервера (trim текстов и прочая
        // нормализация) становится новым черновиком целиком. Иначе свежие
        // локальные поля важнее и обновляется только версия.
        if (current === sent && sent.id === saved.id) return saved;
        return applySavedRevision(current ?? null, sent, saved) ?? undefined;
      },
      adapter: {
        save: (async ({ data, ifMatch, keepalive }): Promise<SaveResult> => {
          // id документа берём из самой сцены, а не из контроллера: он
          // создаётся ещё до загрузки сцены (когда id неизвестен), а PATCH
          // должен уйти на настоящий `/scenes/<sceneId>`.
          const sceneId = data.id;
          const response = await fetch(
            `/api/parties/${partyId}/scenes/${sceneId}`,
            {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json',
                'If-Match': ifMatch,
                ...(runtimeSave
                  ? { [SCENE_SAVE_HEADER]: SCENE_SAVE_RUNTIME }
                  : {}),
              },
              body: JSON.stringify(saveBodyFn(data)),
              ...(keepalive ? { keepalive: true } : {}),
            },
          );

          if (response.status === 409) {
            // 409 бывает двух родов: `rev_mismatch` — чужая правка (диалог
            // конфликта), и `layout_conflict` с кодом портала — неверная цель
            // перехода. Второй случай не лечится перезагрузкой и показывается
            // как ошибка сохранения, а не «сцену изменили в другом окне».
            const conflictBody = (await response.json().catch(() => null)) as {
              reason?: string;
              code?: string;
            } | null;
            if (
              conflictBody?.reason &&
              conflictBody.reason !== 'rev_mismatch'
            ) {
              callbacksRef.current.onError({
                reason: conflictBody.reason,
                ...(conflictBody.code ? { code: conflictBody.code } : {}),
              });
              return { status: 409 };
            }
            // Пока шёл PATCH, мастер мог уйти на другую сцену: тогда конфликт
            // уже не про текущий экран, и диалог поверх новой сцены не нужен.
            if (draftOf()?.id !== sceneId) return { status: 200 };
            const remote =
              (await fetchScene(partyId, sceneId)) ??
              ({ ...data, rev: data.rev + 1 } as SceneRecord);
            callbacksRef.current.onConflict(remote);
            return { status: 409, conflict: true };
          }
          if (!response.ok) {
            return { status: response.status };
          }
          const body = (await response.json()) as { scene?: SceneRecord };
          if (!body.scene) return { status: null };
          if (persistDraft) clearSceneDraft(partyId, sceneId);
          callbacksRef.current.onSaved(body.scene, draftOf() === data);
          return {
            status: response.status,
            rev: body.scene.rev,
            data: body.scene,
          };
        }) as SaveAdapter<SceneRecord>['save'],
      },
    });
    controllerRef.current = {
      partyId,
      readOnly,
      policyKey,
      runtimeSave,
      controller,
    };
    sceneIdRef.current = scene?.id ?? null;
  }
  const controller = controllerRef.current.controller;

  const markDirty = useCallback(
    (next: SceneRecord) => {
      if (readOnly) return;
      controller.markDirty(next);
    },
    [controller, readOnly],
  );

  const stashDraft = useCallback(() => {
    if (!persistDraft) return;
    const draft = controller.getData();
    if (draft && controller.dirty) saveSceneDraft(partyId, draft);
  }, [controller, partyId, persistDraft]);

  /**
   * Сменить документ, не потеряв несохранённые правки прежнего: черновик
   * старой сцены возвращается в sessionStorage (из него он уже был забран при
   * загрузке), иначе после переключения сцены он исчезал бы навсегда.
   * `sceneIdRef` обновляется здесь же, чтобы эффект ниже не сбросил только
   * что восстановленный черновик.
   */
  const reset = useCallback(
    (next: SceneRecord | null) => {
      const previous = controller.getData();
      if (
        persistDraft &&
        next !== null &&
        previous &&
        previous.id !== next.id &&
        controller.dirty
      ) {
        saveSceneDraft(partyId, previous);
      }
      controller.reset(next);
      sceneIdRef.current = next?.id ?? null;
    },
    [controller, partyId, persistDraft],
  );

  /** Причина, по которой сохранение сейчас не уйдёт на сервер. */
  const blockReason = useCallback(
    () =>
      sceneSaveBlockReason(controller.getData(), {
        fullValidation: saveBody === undefined,
      }),
    [controller, saveBody],
  );

  /** Дождаться цепочки PATCH-ей с дедлайном; по таймауту — черновик и тост. */
  const settleWithDeadline = useCallback(async (): Promise<boolean> => {
    const settled = await waitForSaveToSettle(controller);
    if (!settled && isSaving(controller)) {
      // Дедлайн истёк, PATCH всё ещё в полёте: не отменяем его, но черновик
      // отдаём в sessionStorage и предупреждаем, что ожидание затянулось.
      if (persistDraft) {
        const draft = controller.getData();
        if (draft) saveSceneDraft(partyId, draft);
      }
      callbacksRef.current.onTimeout?.();
    }
    return settled;
  }, [controller, partyId, persistDraft]);

  const saveNow = useCallback(async (): Promise<boolean> => {
    const reason = blockReason();
    if (reason) {
      callbacksRef.current.onError({ reason });
      return false;
    }
    // Идущий PATCH уже несёт актуальный на момент отправки снимок; правки,
    // пришедшие в полёте, контроллер дошлёт сам. Ждём итог цепочки, а не
    // ложный `false` из `performSave`.
    if (isSaving(controller)) return settleWithDeadline();
    // Запускаем PATCH и ждём его с дедлайном, а не напрямую: зависший запрос
    // не должен держать «Готово»/Esc дольше таймаута. Сам PATCH не
    // отменяется — поздний ответ обновит статус и сцену как обычно.
    const started = controller.saveNow();
    if (isSaving(controller)) {
      void started.catch(() => false);
      return settleWithDeadline();
    }
    const saved = await started;
    if (saved) return true;
    // Гонка: PATCH начался между проверкой статуса и вызовом.
    if (isSaving(controller)) return settleWithDeadline();
    return false;
  }, [blockReason, controller, settleWithDeadline]);

  const forceSave = useCallback(
    (serverRev: number) => {
      const reason = blockReason();
      if (reason) {
        callbacksRef.current.onError({ reason });
        return;
      }
      void controller.forceSave(serverRev);
    },
    [blockReason, controller],
  );

  // Смена документа (другая сцена) — новый базовый rev и чистый статус.
  // Правка той же сцены сюда не входит: черновик ведёт markDirty.
  useEffect(() => {
    const nextId = scene?.id ?? null;
    if (sceneIdRef.current === nextId) return;
    reset(scene);
  }, [reset, scene]);

  // Размонтирование редактора (переход на другую вкладку стола) не должно
  // стоить черновика: отдаём его sessionStorage, восстановим при возврате.
  // У ведения черновика нет: там live-правка досылается сразу, иначе уход
  // по браузерной «назад» терял бы последние секунды боя.
  useEffect(() => {
    if (readOnly) return;
    return () => {
      // Ориентир — фактический флаг контроллера, а не статус из state: при
      // размонтировании во время saving (`dirty` ещё true) PATCH может не
      // успеть, и правки должны пережить уход в черновике.
      const draft = controller.getData();
      if (!draft || !controller.dirty) return;
      if (persistDraft) saveSceneDraft(partyId, draft);
      else void controller.saveNow({ keepalive: true });
    };
  }, [controller, partyId, persistDraft, readOnly]);

  // Уход со страницы: предупреждение и последняя попытка сохранить.
  // Страховочный автосейв ведёт сам контроллер (в ведении — короткий дебаунс).
  useEffect(() => {
    if (readOnly) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!controller.dirty) return;
      event.preventDefault();
      event.returnValue = '';
    };
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'hidden') return;
      if (!controller.dirty) return;
      const draft = controller.getData();
      // Черновик пишем и при ошибке/конфликте, и во время saving: вкладка
      // может закрыться раньше, чем завершится (или упадёт) PATCH.
      if (draft && persistDraft) saveSceneDraft(partyId, draft);
      if (controller.status !== 'saving') {
        void controller.saveNow({ keepalive: true });
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [controller, partyId, persistDraft, readOnly]);

  return {
    status,
    dirty: status === 'dirty' || status === 'error',
    saving: status === 'saving',
    markDirty,
    saveNow,
    forceSave,
    reset,
    stashDraft,
  };
}
