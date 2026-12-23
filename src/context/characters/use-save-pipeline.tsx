// src/context/characters/use-save-pipeline.tsx
'use client';

import { useCallback, useEffect, useRef, type RefObject } from 'react';

import { ToastAction } from '@/components/ui/toast';
import { ifMatchHeaders } from '@/lib/character-freshness';
import { readCharacterRevision } from '@/lib/character-revision';
import { emitCharacterSaveResult } from '@/lib/character-save-events';
import type { LocalUser } from '@/lib/local-storage';
import { logConsole } from '@/lib/log';
import {
  createSaveQueue,
  type SaveMeta,
  type SaveQueue,
} from '@/lib/storage/client';
import type { Character } from '@/lib/types';
import { appendUnsaved, removeUnsaved } from '@/lib/unsaved-store';

import type {
  ApplyCharacters,
  NotifyChannel,
  ToastFn,
  TranslateFn,
} from './internal';

/**
 * ─── LANDMARK: SAVE PIPELINE ────────────────────────────────────────────────
 * Все записи идут через очередь на персонажа. Без неё две быстрые правки
 * могли примениться в обратном порядке, а ошибка 4xx/5xx — потеряться.
 *   • параллельных PUT на один лист больше нет — только последовательные;
 *   • правки, пришедшие во время запроса, склеиваются в один батч (coalescing);
 *   • перед отправкой есть короткая пауза (SAVE_SETTLE_MS), чтобы «печатание»
 *     в поле превращалось в один запрос, а не в PUT на каждый символ;
 *   • ответ проверяется, 5xx/сеть ретраятся, при окончательной ошибке
 *     показывается тост и данные остаются в очереди до следующей правки;
 *   • на `beforeunload` несохранённое доотправляется через `keepalive`.
 * ────────────────────────────────────────────────────────────────────────────
 */
const SAVE_SETTLE_MS = 250;
const SAVE_MAX_ATTEMPTS = 3;
const SAVE_RETRY_DELAY_MS = 5000;

/**
 * ─── LANDMARK: SAVE ORDERING ────────────────────────────────────────────────
 * `PAGE_ID` уникален для каждой загрузки страницы, а `seq` монотонно растёт
 * при каждой правке. Оба поля уходят в теле PUT (`__page`/`__seq`), и сервер
 * отбрасывает запись, если для этой же загрузки уже применена правка с
 * большим номером. Это закрывает гонку «keepalive при уходе со страницы
 * обогнал обычный PUT» — иначе на диске могло остаться СТАРОЕ значение.
 */
const PAGE_ID: string = (() => {
  try {
    const cryptoApi =
      typeof globalThis !== 'undefined'
        ? (globalThis.crypto as Crypto | undefined)
        : undefined;
    if (cryptoApi && typeof cryptoApi.randomUUID === 'function')
      return cryptoApi.randomUUID();
  } catch {
    // игнорируем — ниже детерминированный фолбэк
  }
  return `page-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
})();

interface SavePipelineDeps {
  charactersRef: RefObject<Character[]>;
  userRef: RefObject<LocalUser | null>;
  saveQueueRef: RefObject<SaveQueue<Character> | null>;
  applyDeferredRef: RefObject<() => void>;
  hasUnsavedChangesRef: RefObject<boolean>;
  applyCharacters: ApplyCharacters;
  notifyChannel: NotifyChannel;
  toast: ToastFn;
  t: TranslateFn;
  setPendingSaves: (pending: boolean) => void;
}

export function useSavePipeline({
  charactersRef,
  userRef,
  saveQueueRef,
  applyDeferredRef,
  hasUnsavedChangesRef,
  applyCharacters,
  notifyChannel,
  toast,
  t,
  setPendingSaves,
}: SavePipelineDeps) {
  const toastRef = useRef(toast);
  const tRef = useRef(t);
  const seqRef = useRef<Map<string, number>>(new Map());
  /**
   * Базовые значения полей до первой несохранённой правки: нужны, чтобы
   * записать `base` в запись несохранённых правок и потом честно слить её с
   * более новой версией листа. Ключи живут только пока правка в очереди.
   */
  const baseRef = useRef<Map<string, Record<string, unknown>>>(new Map());
  /** Листы, где двойной авто-повтор после `409` не помог: для текста тоста. */
  const revConflictRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    toastRef.current = toast;
    tRef.current = t;
  }, [toast, t]);

  /**
   * Сохранить неудачный патч листа на устройстве. Вызывается после
   * окончательной ошибки и на `pagehide` при непустой очереди; копия листа не
   * пишется — только патч, версия и метки записи.
   */
  const persistUnsaved = useCallback(
    (id: string) => {
      const uid = userRef.current?.uid;
      if (!uid) return;
      const snapshot = saveQueueRef.current
        ?.snapshotAll()
        .find((item) => item.id === id);
      if (!snapshot) return;
      const local = charactersRef.current.find((item) => item.id === id);
      const baseMap = baseRef.current.get(id) ?? {};
      const base: Record<string, unknown> = {};
      for (const key of Object.keys(snapshot.data)) {
        if (key in baseMap) base[key] = baseMap[key];
      }
      appendUnsaved(uid, {
        id,
        page: snapshot.meta?.page ?? PAGE_ID,
        seq: snapshot.meta?.seq ?? 0,
        data: snapshot.data as Record<string, unknown>,
        base,
        baseRev: local ? readCharacterRevision(local) : 0,
        savedAt: Date.now(),
      });
    },
    [charactersRef, saveQueueRef, userRef],
  );

  /** Монотонный номер правки внутри этой загрузки страницы. */
  const nextSeq = useCallback((id: string) => {
    const next = (seqRef.current.get(id) ?? 0) + 1;
    seqRef.current.set(id, next);
    return next;
  }, []);

  /**
   * Один PUT. Возвращает HTTP-статус или null при сетевой ошибке.
   *
   * `If-Match` — версия, на которой сделана правка. `409 rev_mismatch` — не
   * 5xx: берём текущий `rev` из ответа и один раз повторяем патч поверх новой
   * версии. Успешный ответ обновляет только `rev`: поля локальны, их могла
   * обогнать следующая правка из очереди.
   */
  const sendSave = useCallback(
    async (
      id: string,
      data: Partial<Character>,
      meta?: SaveMeta,
    ): Promise<number | null> => {
      const userId = userRef.current?.uid;
      if (!userId) return null;

      const attempt = async (): Promise<{
        status: number | null;
        conflict: boolean;
      }> => {
        const local = charactersRef.current.find((item) => item.id === id);
        try {
          const res = await fetch(`/api/characters/${id}`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              ...ifMatchHeaders(
                typeof local?.rev === 'number' ? local.rev : undefined,
              ),
            },
            body: JSON.stringify({
              ...data,
              __page: PAGE_ID,
              __seq: meta?.seq,
            }),
          });
          if (res.status === 409) {
            const body = (await res.json().catch(() => null)) as {
              reason?: string;
              rev?: number;
            } | null;
            if (
              body?.reason === 'rev_mismatch' &&
              typeof body.rev === 'number'
            ) {
              applyCharacters((prev) =>
                prev.map((item) =>
                  item.id === id
                    ? ({ ...item, rev: body.rev } as Character)
                    : item,
                ),
              );
              return { status: 409, conflict: true };
            }
          }
          if (res.ok) {
            const stored = (await res.json().catch(() => null)) as {
              rev?: number;
            } | null;
            if (typeof stored?.rev === 'number') {
              applyCharacters((prev) =>
                prev.map((item) =>
                  item.id === id
                    ? ({ ...item, rev: stored.rev } as Character)
                    : item,
                ),
              );
            }
            revConflictRef.current.delete(id);
            if (!saveQueueRef.current?.hasPending(id)) {
              const uid = userRef.current?.uid;
              if (uid) removeUnsaved(uid, id);
            }
            notifyChannel({
              type: 'character',
              id,
              ...(typeof stored?.rev === 'number' ? { rev: stored.rev } : {}),
            });
            // Своё сохранение могло снять гейт — применяем отложенное чужое.
            // Именно макрозадача: в микрозадаче очередь ещё держит `inFlight`,
            // и проверка `hasPending()` не пропустила бы обновление.
            setTimeout(() => applyDeferredRef.current(), 0);
          }
          return { status: res.status, conflict: false };
        } catch (error) {
          logConsole(
            'error',
            'client.character.save.failed',
            'Failed to update character:',
            error,
          );
          return { status: null, conflict: false };
        }
      };

      const first = await attempt();
      if (!first.conflict) return first.status;
      const retry = await attempt();
      if (retry.conflict) revConflictRef.current.add(id);
      return retry.status;
    },
    [
      applyCharacters,
      notifyChannel,
      applyDeferredRef,
      charactersRef,
      saveQueueRef,
      userRef,
    ],
  );

  // Очередь создаётся один раз: sendSave стабилен (useCallback с []),
  // а тост берётся через ref, чтобы не пересоздавать очередь.
  if (!saveQueueRef.current) {
    saveQueueRef.current = createSaveQueue<Character>({
      send: sendSave,
      settleMs: SAVE_SETTLE_MS,
      maxAttempts: SAVE_MAX_ATTEMPTS,
      retryDelayMs: SAVE_RETRY_DELAY_MS,
      onChange: (pending) => setPendingSaves(pending),
      onError: (id, _data, status) => {
        const conflict = revConflictRef.current.has(id);
        // Неудачная правка переживает закрытие приложения: кладём патч на
        // устройство и предлагаем повтор из тоста/индикатора.
        persistUnsaved(id);
        toastRef.current({
          variant: 'destructive',
          title: tRef.current('common.saveFailed'),
          description: conflict
            ? tRef.current('common.saveConflictDesc')
            : status === 409
              ? tRef.current('common.quotaExceeded')
              : tRef.current('common.saveFailedDesc'),
          action: (
            <ToastAction
              altText={tRef.current('common.retry')}
              onClick={() => saveQueueRef.current?.retryAll()}
            >
              {tRef.current('common.retry')}
            </ToastAction>
          ),
        });
        // Массовый редактор снимает «сохранено»: подтверждения нет.
        emitCharacterSaveResult(id, false);
      },
      onSaved: (id) => {
        emitCharacterSaveResult(id, true);
      },
    });
  }

  const enqueueSave = useCallback(
    (id: string, data: Partial<Character>, base?: Record<string, unknown>) => {
      // База для каждого ключа — значение до первой несохранённой правки.
      // Уже стоящие в очереди ключи сохраняют прежнюю базу, новые получают
      // переданную (снимок листа до этой правки).
      const pending =
        saveQueueRef.current?.snapshotAll().find((item) => item.id === id)
          ?.data ?? {};
      const previous = baseRef.current.get(id) ?? {};
      const next: Record<string, unknown> = {};
      for (const key of Object.keys(pending)) {
        if (key in previous) next[key] = previous[key];
      }
      for (const key of Object.keys(data)) {
        if (!(key in next) && base && key in base) next[key] = base[key];
      }
      if (Object.keys(next).length > 0) baseRef.current.set(id, next);
      else baseRef.current.delete(id);
      saveQueueRef.current?.enqueue(id, data, {
        page: PAGE_ID,
        seq: nextSeq(id),
      });
    },
    [nextSeq, saveQueueRef],
  );

  /**
   * ─── LANDMARK: FLUSH ON UNLOAD / HIDE ───
   * Если вкладку закрывают/перезагружают/прячут с несохранёнными правками —
   * досылаем их через keepalive (fetch без await, браузер не обрывает такой
   * запрос). `__seq` в теле гарантирует, что сервер не применит этот снимок
   * поверх более новой правки и сам не будет перетёрт запоздавшим PUT.
   *
   * `pagehide` и `visibilitychange` нужны потому, что мобильные браузеры
   * (Safari/iOS, Chrome Android) часто НЕ вызывают `beforeunload`, а просто
   * выбрасывают вкладку — и 250 мс ожидания очереди пропадали.
   *
   * `blurActiveField` — принудительный blur: часть полей (имя, описание,
   * заметки в инвентаре/навыках) сохраняется только по onBlur. Без этого их
   * правка не попадала ни в очередь, ни в снимок — и молча терялась при
   * перезагрузке/закрытии страницы. blur вызывается ДО снимка, поэтому
   * обработчик onBlur успевает положить данные в очередь.
   */
  const flushPending = useCallback(
    (options: { blurActiveField?: boolean } = {}): number => {
      const queue = saveQueueRef.current;
      const userId = userRef.current?.uid;
      if (!queue) return 0;

      if (options.blurActiveField && typeof document !== 'undefined') {
        const active = document.activeElement;
        if (active instanceof HTMLElement) active.blur();
      }

      const snapshot = queue.snapshotAll();
      if (userId) {
        for (const { id, data, meta } of snapshot) {
          try {
            const local = charactersRef.current.find((item) => item.id === id);
            fetch(`/api/characters/${id}`, {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                ...ifMatchHeaders(
                  typeof local?.rev === 'number' ? local.rev : undefined,
                ),
              },
              body: JSON.stringify({
                ...data,
                __page: PAGE_ID,
                __seq: meta?.seq,
              }),
              keepalive: true,
            }).catch(() => undefined);
            // Даже если keepalive уйдёт, при следующем старте запись сверяется
            // с сервером и исчезает, когда патч уже применён.
            persistUnsaved(id);
          } catch {
            // keepalive может быть недоступен — тогда сработает диалог ниже.
            persistUnsaved(id);
          }
        }
      }
      return snapshot.length;
    },
    [persistUnsaved, charactersRef, saveQueueRef, userRef],
  );

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      const pending = flushPending({ blurActiveField: true });
      if (pending > 0 || hasUnsavedChangesRef.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    // pagehide/visibilitychange — без диалога, только досылка.
    // pagehide = вкладку реально убирают → фиксируем и поле, которое в фокусе.
    // visibilitychange = просто переключили таб → фокус не трогаем.
    const handleHide = () => {
      flushPending({ blurActiveField: true });
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flushPending();
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleHide);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleHide);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [flushPending, hasUnsavedChangesRef]);

  const hasPendingSaves = useCallback(
    (id?: string) => saveQueueRef.current?.hasPending(id) ?? false,
    [saveQueueRef],
  );

  /**
   * Дождаться, пока очередь сохранений опустеет. Сначала снимаем фокус:
   * часть полей пишет данные только по onBlur, и без blur последняя правка
   * не попадёт даже в очередь.
   */
  const flushSaves = useCallback(async () => {
    if (typeof document !== 'undefined') {
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
    }
    // Дать обработчикам onBlur положить данные в очередь в текущем тике.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await saveQueueRef.current?.idle();
    // Очередь опустела — можно применить отложенное чужое обновление.
    applyDeferredRef.current();
  }, [applyDeferredRef, saveQueueRef]);

  const retryPendingSaves = useCallback(() => {
    saveQueueRef.current?.retryAll();
  }, [saveQueueRef]);

  return { enqueueSave, hasPendingSaves, flushSaves, retryPendingSaves };
}
