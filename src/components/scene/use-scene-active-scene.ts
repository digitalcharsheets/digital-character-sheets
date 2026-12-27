'use client';

import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from 'react';

import { setActiveSceneRequest, type SceneListData } from './scene-client';

/**
 * ─── LANDMARK: ACTIVE SCENE SWITCH ────────────────────────────────────────
 * Переключение активной сцены как desired-state: у сервера всегда один
 * запрос в полёте, клик по сцене сразу подсвечивает её, а последний выбор
 * выигрывает. Без очереди старый ответ или ошибка перетирали новый выбор:
 * ответ A, пришедший после клика по B, откатывал подсветку на A.
 *
 * Очередь устроена просто: пока запрос в полёте, новые клики только меняют
 * желаемую сцену; после ответа уходит последняя выбранная цель. Промежуточные
 * цели не отправляются, `scenesRev` всегда берётся из ответа актуального
 * запроса, а ошибка откатывает к последней подтверждённой сцене — не к той,
 * что была до устаревшего запроса.
 *
 * Цель `null` — снять сцену с эфира (ТВ показывает заглушку). Поэтому
 * «желания нет» отличается от «желаем снять»: `desired === undefined` —
 * ожидания нет, `desired === null` — ждём пустой эфир.
 */

export interface UseSceneActiveSceneOptions {
  partyId: string;
  list: SceneListData | null;
  setList: Dispatch<SetStateAction<SceneListData | null>>;
  /** Показать существующий тост ошибки сохранения. */
  onError: () => void;
}

interface ConfirmedActiveState {
  activeSceneId: string | null;
  scenesRev: number;
}

interface ActiveWaiter {
  target: string | null;
  resolve: (ok: boolean) => void;
}

interface ActiveSwitchState {
  /** Последнее состояние, подтверждённое сервером (или загруженным списком). */
  confirmed: ConfirmedActiveState;
  /** Последний выбор пользователя, ещё не подтверждённый сервером; `undefined` — нет ожидания. */
  desired: string | null | undefined;
  inFlight: { target: string | null; requestId: number } | null;
  requestId: number;
  unmounted: boolean;
  /** Ожидающие результата конкретной цели; при смене цели старые получают `false`. */
  waiters: ActiveWaiter[];
}

/** Ответить ожидающим выбранной цели и убрать их из очереди. */
function settleWaiters(
  state: ActiveSwitchState,
  target: string | null,
  ok: boolean,
): void {
  const waiting = state.waiters.filter((item) => item.target === target);
  if (waiting.length === 0) return;
  state.waiters = state.waiters.filter((item) => item.target !== target);
  for (const item of waiting) item.resolve(ok);
}

export function useSceneActiveScene({
  partyId,
  list,
  setList,
  onError,
}: UseSceneActiveSceneOptions): {
  /** Показать/снять сцену; промис сообщает, подтвердил ли сервер именно эту цель. */
  showActive: (sceneId: string | null) => Promise<boolean>;
} {
  const stateRef = useRef<ActiveSwitchState | null>(null);
  if (stateRef.current === null) {
    stateRef.current = {
      confirmed: {
        activeSceneId: list?.activeSceneId ?? null,
        scenesRev: list?.scenesRev ?? 0,
      },
      desired: undefined,
      inFlight: null,
      requestId: 0,
      unmounted: false,
      waiters: [],
    };
  }
  const listActive = list?.activeSceneId ?? null;
  const listRev = list?.scenesRev ?? 0;
  const ready = list !== null;

  // Вне активного переключения список — источник подтверждённого состояния:
  // перезагрузка/удаление сцены могли сменить активную и `scenesRev`.
  useEffect(() => {
    const state = stateRef.current;
    if (!state || state.inFlight !== null || state.desired !== undefined) {
      return;
    }
    state.confirmed = { activeSceneId: listActive, scenesRev: listRev };
  }, [listActive, listRev]);

  // Размонтирование: поздний ответ не должен трогать состояние и тост.
  useEffect(() => {
    const state = stateRef.current;
    if (state) state.unmounted = false;
    return () => {
      if (!state) return;
      state.unmounted = true;
      const waiting = state.waiters;
      state.waiters = [];
      for (const item of waiting) item.resolve(false);
    };
  }, []);

  /**
   * Дослать последний желаемый выбор и, если за время запроса выбрали другую
   * сцену, отправить её следом. Цикл, а не рекурсия: цепочка живёт до
   * совпадения желаемого с подтверждённым или до ошибки актуальной цели.
   */
  const pump = useCallback(async () => {
    const state = stateRef.current;
    if (!state) return;
    while (
      !state.unmounted &&
      state.inFlight === null &&
      state.desired !== undefined
    ) {
      const target = state.desired;
      if (target === state.confirmed.activeSceneId) {
        // Пока запрос был в полёте, пользователь вернулся к подтверждённой
        // сцене: слать нечего, выравниваем подсветку по серверу.
        state.desired = undefined;
        setList((current) =>
          current
            ? { ...current, activeSceneId: state.confirmed.activeSceneId }
            : current,
        );
        settleWaiters(state, target, true);
        return;
      }
      const requestId = state.requestId + 1;
      state.requestId = requestId;
      state.inFlight = { target, requestId };
      try {
        const next = await setActiveSceneRequest(partyId, target);
        if (state.unmounted || state.requestId !== requestId) return;
        state.inFlight = null;
        state.confirmed = {
          activeSceneId: next.activeSceneId,
          scenesRev: next.scenesRev,
        };
        if (state.desired === undefined || state.desired === target) {
          state.desired = undefined;
          setList((current) =>
            current
              ? {
                  ...current,
                  activeSceneId: next.activeSceneId,
                  scenesRev: next.scenesRev,
                }
              : current,
          );
          settleWaiters(state, target, true);
          return;
        }
        // За время запроса выбрали другую сцену: её оптимистичная подсветка
        // важнее ответа старого запроса, но ревизию берём из ответа — иначе
        // следующая мутация раскладки ушла бы с устаревшим `If-Match`.
        const desired = state.desired;
        setList((current) =>
          current
            ? { ...current, activeSceneId: desired, scenesRev: next.scenesRev }
            : current,
        );
      } catch {
        if (state.unmounted || state.requestId !== requestId) return;
        state.inFlight = null;
        if (state.desired !== undefined && state.desired !== target) {
          // Ошибка устаревшего запроса: пользователь уже выбрал другое,
          // откатывать его подсветку и пугать тостом незачем.
          continue;
        }
        state.desired = undefined;
        setList((current) =>
          current
            ? { ...current, activeSceneId: state.confirmed.activeSceneId }
            : current,
        );
        settleWaiters(state, target, false);
        onError();
        return;
      }
    }
  }, [onError, partyId, setList]);

  const showActive = useCallback(
    (sceneId: string | null): Promise<boolean> => {
      const state = stateRef.current;
      if (!state || state.unmounted || !ready) return Promise.resolve(false);
      // Уже показана (подтверждена или оптимистично выбрана) — дубль не шлём.
      // Сравниваем с желаемой, а не с `list`: в одном тике до перерисовки
      // список ещё старый, и клик «C, затем обратно B» потерялся бы.
      const shown =
        state.desired !== undefined
          ? state.desired
          : state.confirmed.activeSceneId;
      if (shown === sceneId) {
        if (state.desired === undefined) return Promise.resolve(true);
        return new Promise((resolve) => {
          state.waiters.push({ target: sceneId, resolve });
        });
      }
      // Новая цель вытесняет прежнюю: её ожидающие получают false, иначе
      // портал мог бы увести на сцену, которую уже отменили следующим кликом.
      const superseded = state.waiters.filter(
        (item) => item.target !== sceneId,
      );
      if (superseded.length > 0) {
        state.waiters = state.waiters.filter((item) => item.target === sceneId);
        for (const item of superseded) item.resolve(false);
      }
      const result = new Promise<boolean>((resolve) => {
        state.waiters.push({ target: sceneId, resolve });
      });
      state.desired = sceneId;
      setList((current) =>
        current ? { ...current, activeSceneId: sceneId } : current,
      );
      if (state.inFlight === null) void pump();
      return result;
    },
    [pump, ready, setList],
  );

  return { showActive };
}
