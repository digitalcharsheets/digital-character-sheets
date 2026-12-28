'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  noteLiveRateLimit,
  parseRetryAfterMs,
  subscribeLive,
} from '@/lib/live/client';
import { logFailure } from '@/lib/log';
import { loginPath } from '@/lib/routes';

/**
 * ─── LANDMARK: PARTY POLLING ───────────────────────────────────────────────
 * Опрос данных стола (партия, ростер, раздатки, журнал) с ETag и паузой в
 * фоне. Ручной `setInterval` в каждой панели давал запросы в свёрнутой
 * вкладке, наложения при медленной сети и лишние перерисовки на каждый тик.
 *
 * Поведение (plan §7.7):
 *   • тик раз в `intervalMs` (по умолчанию 4 с) только при видимой вкладке;
 *   • при уходе в фон таймер не тикает, запрос в полёте отменяется;
 *   • `If-None-Match` по ETag, `304` не трогает данные;
 *   • одновременно один запрос, `AbortController` на смену URL/размонтирование;
 *   • `401` — переход на вход, `403/404` — стоп и состояние ошибки, без
 *     бесконечных повторов.
 *
 * С опцией `live` ресурс подписывается на адресные темы общего потока стола:
 * пока поток жив, интервальный GET не идёт, остаются только 60-секундная
 * сверка и GET по `changed`; при обрыве возвращается прежний интервал. Поток
 * один на URL вкладки, поэтому ресурсы делят его через `src/lib/live/client`.
 */

export type PartyPollingStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'not_found'
  | 'forbidden'
  | 'unauthorized'
  | 'failed';

export interface PartyLiveOptions {
  /** Адрес табличного SSE-потока; ресурс не строит его сам. */
  streamUrl: string;
  /** Темы, после которых ресурс перечитывается. */
  topics: readonly string[];
}

export interface PartyPollingOptions {
  enabled?: boolean;
  /** Интервал опроса; `0` — загрузить один раз и не опрашивать. */
  intervalMs?: number;
  /** Внешний ключ перезагрузки (после мутации, повторного клика). */
  refreshKey?: number;
  /** Что делать при 401; по умолчанию — уйти на страницу входа. */
  onUnauthorized?: () => void;
  /** Подписка на общий поток стола; без неё хук работает как раньше. */
  live?: PartyLiveOptions;
}

export interface PartyPollingResult<T> {
  data: T | null;
  status: PartyPollingStatus;
  reload: () => void;
  setData: (updater: T | null | ((current: T | null) => T | null)) => void;
}

const SAFETY_INTERVAL_MS = 60_000;

function redirectToLogin(): void {
  if (typeof window === 'undefined') return;
  window.location.assign(
    loginPath(`${window.location.pathname}${window.location.search}`),
  );
}

export function usePartyPolling<T>(
  url: string | null,
  options: PartyPollingOptions = {},
): PartyPollingResult<T> {
  const {
    enabled = true,
    intervalMs = 4000,
    refreshKey = 0,
    onUnauthorized,
    live,
  } = options;

  const [data, setDataState] = useState<T | null>(null);
  const [status, setStatus] = useState<PartyPollingStatus>('idle');
  const [reloadToken, setReloadToken] = useState(0);

  const etagRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const dataRef = useRef<T | null>(null);
  const stoppedRef = useRef(false);
  const unauthorizedRef = useRef(onUnauthorized);
  const lastUrlRef = useRef<string | null>(null);
  const lastEnabledRef = useRef<boolean | null>(null);
  const liveRef = useRef<PartyLiveOptions | null>(live ?? null);
  const liveTopicsRef = useRef<PartyLiveOptions['topics'] | null>(
    live?.topics ?? null,
  );
  const liveModeRef = useRef(false);
  const stopLiveRef = useRef<(() => void) | null>(null);
  const pendingRef = useRef(false);
  const blockedUntilRef = useRef(0);
  const blockedRetryRef = useRef<number | null>(null);
  const requestRef = useRef<
    (initial: boolean, reset: boolean) => Promise<void>
  >(async () => undefined);

  useEffect(() => {
    unauthorizedRef.current = onUnauthorized;
  }, [onUnauthorized]);

  useEffect(() => {
    liveRef.current = live ?? null;
    liveTopicsRef.current = live?.topics ?? null;
  }, [live]);

  const clearBlockedRetry = useCallback(() => {
    if (blockedRetryRef.current === null) return;
    window.clearTimeout(blockedRetryRef.current);
    blockedRetryRef.current = null;
  }, []);

  const setData = useCallback(
    (updater: T | null | ((current: T | null) => T | null)): void => {
      setDataState((current) => {
        const next =
          typeof updater === 'function'
            ? (updater as (value: T | null) => T | null)(current)
            : updater;
        dataRef.current = next;
        return next;
      });
    },
    [],
  );

  const request = useCallback(
    async (initial: boolean, reset: boolean): Promise<void> => {
      if (!url || stoppedRef.current) return;
      if (!initial && document.visibilityState !== 'visible') return;
      if (Date.now() < blockedUntilRef.current) return;
      if (inFlightRef.current) return;

      // Сброс и «загрузка» живут здесь, а не прямо в эффекте: React-правило
      // `set-state-in-effect` справедливо ругается на синхронный setState в
      // эффекте, а асинхронный старт запроса — обычный путь данных.
      if (reset) {
        etagRef.current = null;
        dataRef.current = null;
        setDataState(null);
        setStatus('loading');
      } else if (dataRef.current === null) {
        setStatus('loading');
      }
      inFlightRef.current = true;
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const headers: Record<string, string> = {};
        if (etagRef.current) headers['if-none-match'] = etagRef.current;
        const response = await fetch(url, {
          cache: 'no-store',
          headers,
          signal: controller.signal,
        });
        if (response.status === 304) {
          if (initial && dataRef.current === null) setStatus('ready');
          return;
        }
        if (response.status === 401) {
          stoppedRef.current = true;
          pendingRef.current = false;
          stopLiveRef.current?.();
          setStatus('unauthorized');
          (unauthorizedRef.current ?? redirectToLogin)();
          return;
        }
        if (response.status === 403) {
          stoppedRef.current = true;
          pendingRef.current = false;
          stopLiveRef.current?.();
          setStatus('forbidden');
          return;
        }
        if (response.status === 404) {
          stoppedRef.current = true;
          pendingRef.current = false;
          stopLiveRef.current?.();
          setStatus('not_found');
          return;
        }
        if (response.status === 429) {
          const retry = parseRetryAfterMs(
            response.headers.get('retry-after'),
            Math.max(intervalMs, 3_000),
          );
          blockedUntilRef.current = Date.now() + retry;
          clearBlockedRetry();
          blockedRetryRef.current = window.setTimeout(() => {
            blockedRetryRef.current = null;
            if (document.visibilityState === 'visible') {
              void requestRef.current(false, false);
            }
          }, retry);
          const liveOptions = liveRef.current;
          if (liveOptions) noteLiveRateLimit(liveOptions.streamUrl, retry);
          if (dataRef.current === null) setStatus('failed');
          return;
        }
        if (!response.ok) throw new Error(`party_poll_${response.status}`);
        const etag = response.headers.get('etag');
        if (etag) etagRef.current = etag;
        const body = (await response.json()) as T;
        dataRef.current = body;
        setDataState(body);
        setStatus('ready');
      } catch (error) {
        if (controller.signal.aborted) return;
        // Фоновая ошибка не должна стирать уже показанные данные.
        if (initial || dataRef.current === null) setStatus('failed');
        logFailure('client.party_polling.failed', error);
      } finally {
        inFlightRef.current = false;
        if (abortRef.current === controller) abortRef.current = null;
        if (pendingRef.current) {
          pendingRef.current = false;
          if (
            !stoppedRef.current &&
            document.visibilityState === 'visible' &&
            Date.now() >= blockedUntilRef.current
          ) {
            void requestRef.current(false, false);
          }
        }
      }
    },
    [url, intervalMs, clearBlockedRetry],
  );

  useEffect(() => {
    requestRef.current = request;
  }, [request]);

  const triggerLive = useCallback(() => {
    if (!url || stoppedRef.current) return;
    if (inFlightRef.current) {
      pendingRef.current = true;
      return;
    }
    void requestRef.current(false, false);
  }, [url]);

  const liveStreamUrl = live?.streamUrl ?? null;
  const liveTopics = live?.topics;
  const liveTopicsKey = liveTopics ? [...liveTopics].sort().join('\u0000') : '';
  const hasLive = Boolean(liveStreamUrl && liveTopics && liveTopics.length > 0);

  useEffect(() => {
    const topics = liveTopicsRef.current;
    if (!enabled || !url || !liveStreamUrl || !topics || !hasLive) {
      liveModeRef.current = false;
      stopLiveRef.current?.();
      stopLiveRef.current = null;
      return;
    }
    const handle = subscribeLive(liveStreamUrl, {
      topics,
      onChange: () => triggerLive(),
      onStatus: (next, info) => {
        liveModeRef.current = next === 'live';
        if ((next === 'live' && info.reconnected) || next === 'gone') {
          triggerLive();
        }
      },
    });
    stopLiveRef.current = handle.unsubscribe;
    liveModeRef.current = handle.status === 'live';
    return () => {
      liveModeRef.current = false;
      if (stopLiveRef.current === handle.unsubscribe) {
        stopLiveRef.current = null;
      }
      handle.unsubscribe();
    };
  }, [enabled, url, liveStreamUrl, liveTopicsKey, hasLive, triggerLive]);

  useEffect(() => {
    if (!enabled || !url) {
      lastUrlRef.current = url;
      lastEnabledRef.current = enabled;
      return;
    }
    // Перезагрузка того же ресурса (refreshKey после мутации) не должна
    // гасить уже показанные данные: иначе каждая запись мигает спиннером.
    const sameTarget =
      lastUrlRef.current === url && lastEnabledRef.current === enabled;
    lastUrlRef.current = url;
    lastEnabledRef.current = enabled;
    if (!sameTarget) {
      blockedUntilRef.current = 0;
      pendingRef.current = false;
      clearBlockedRetry();
    }
    stoppedRef.current = false;
    void request(true, !sameTarget);

    const timer =
      intervalMs > 0
        ? window.setInterval(() => {
            if (
              document.visibilityState === 'visible' &&
              !liveModeRef.current
            ) {
              void request(false, false);
            }
          }, intervalMs)
        : null;
    const safety = hasLive
      ? window.setInterval(() => {
          if (document.visibilityState === 'visible' && liveModeRef.current) {
            void request(false, false);
          }
        }, SAFETY_INTERVAL_MS)
      : null;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        abortRef.current?.abort();
        pendingRef.current = false;
        return;
      }
      void request(false, false);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      if (timer !== null) window.clearInterval(timer);
      if (safety !== null) window.clearInterval(safety);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      abortRef.current?.abort();
      abortRef.current = null;
      inFlightRef.current = false;
      pendingRef.current = false;
      clearBlockedRetry();
    };
  }, [
    url,
    enabled,
    intervalMs,
    refreshKey,
    reloadToken,
    hasLive,
    request,
    clearBlockedRetry,
  ]);

  const reload = useCallback(() => {
    stoppedRef.current = false;
    if (dataRef.current === null) setStatus('loading');
    setReloadToken((value) => value + 1);
  }, []);

  return { data, status, reload, setData };
}
