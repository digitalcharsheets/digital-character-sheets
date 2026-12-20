'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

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
 */

export type PartyPollingStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'not_found'
  | 'forbidden'
  | 'unauthorized'
  | 'failed';

export interface PartyPollingOptions {
  enabled?: boolean;
  /** Интервал опроса; `0` — загрузить один раз и не опрашивать. */
  intervalMs?: number;
  /** Внешний ключ перезагрузки (после мутации, повторного клика). */
  refreshKey?: number;
  /** Что делать при 401; по умолчанию — уйти на страницу входа. */
  onUnauthorized?: () => void;
}

export interface PartyPollingResult<T> {
  data: T | null;
  status: PartyPollingStatus;
  reload: () => void;
  setData: (updater: T | null | ((current: T | null) => T | null)) => void;
}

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

  useEffect(() => {
    unauthorizedRef.current = onUnauthorized;
  }, [onUnauthorized]);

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
          setStatus('unauthorized');
          (unauthorizedRef.current ?? redirectToLogin)();
          return;
        }
        if (response.status === 403) {
          stoppedRef.current = true;
          setStatus('forbidden');
          return;
        }
        if (response.status === 404) {
          stoppedRef.current = true;
          setStatus('not_found');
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
      }
    },
    [url],
  );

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
    stoppedRef.current = false;
    void request(true, !sameTarget);

    const timer =
      intervalMs > 0
        ? window.setInterval(() => {
            if (document.visibilityState === 'visible')
              void request(false, false);
          }, intervalMs)
        : null;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        abortRef.current?.abort();
        return;
      }
      void request(false, false);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      if (timer !== null) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      abortRef.current?.abort();
      abortRef.current = null;
      inFlightRef.current = false;
    };
  }, [url, enabled, intervalMs, refreshKey, reloadToken, request]);

  const reload = useCallback(() => {
    stoppedRef.current = false;
    if (dataRef.current === null) setStatus('loading');
    setReloadToken((value) => value + 1);
  }, []);

  return { data, status, reload, setData };
}
