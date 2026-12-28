'use client';

import { useEffect, useState } from 'react';

import { parseRetryAfterMs } from '@/lib/live/client';
import type { DisplayPayload } from '@/lib/parties/shared';

export type Connection = 'live' | 'reconnecting' | 'gone' | 'rate_limited';

export interface SyncSignal {
  count: number;
  strong: boolean;
}

/** Резервный ритм экрана, пока EventSource не открыт или не работает. */
const POLL_INTERVAL_MS = 2500;
export const DISPLAY_POLL_SECONDS = POLL_INTERVAL_MS / 1000;

/** Пока окно видимо, live-режим сверяется с файлами раз в минуту. */
const SAFETY_INTERVAL_MS = 60_000;

interface DisplayLiveState {
  payload: DisplayPayload;
  connection: Connection;
  sync: SyncSignal;
  payloadSnapshot: boolean;
  live: boolean;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

/**
 * ─── LANDMARK: DISPLAY LIVE TRANSPORT ─────────────────────────────────────
 * Транспорт ТВ-экрана: первичный GET даёт кадр и ETag, EventSource слушает
 * `ready`/`changed`/`ping`/`gone` и только просит перечитать payload; при
 * отказе потока включается прежний GET раз в 2,5 с. Инвалидации коалесятся:
 * в полёте один GET и один отложенный. `304` не меняет кадр, `404`/`gone`
 * останавливают всё, `429` уважает `Retry-After`.
 *
 * Первый payload и GET после возврата/online/реконнекта помечаются
 * снапшотом: экран не должен доезжать токенами через пропущенный промежуток.
 * Пока SSE жив, периодический опрос не идёт; остаётся только 60-секундная
 * сверка на случай записи вне процесса. Скрытая вкладка не держит поток.
 */
export function useDisplayLive(
  token: string,
  initialPayload: DisplayPayload,
): DisplayLiveState {
  const [payload, setPayload] = useState(initialPayload);
  const [payloadSnapshot, setPayloadSnapshot] = useState(true);
  const [connection, setConnection] = useState<Connection>('live');
  const [sync, setSync] = useState<SyncSignal>({ count: 0, strong: false });
  const [live, setLive] = useState(false);

  useEffect(() => {
    const url = `/api/display/${encodeURIComponent(token)}`;
    const eventsUrl = `${url}/events`;
    let mounted = true;
    let stopped = false;
    let etag: string | null = null;
    let blockedUntil = 0;
    let dataOk = true;
    let liveNow = false;
    let needsSnapshotOnReady = false;
    let inFlight = false;
    let pending: boolean | null = null;
    let abortController: AbortController | null = null;
    let source: EventSource | null = null;
    let fallbackTimer: number | null = null;
    let safetyTimer: number | null = null;
    let retryTimer: number | null = null;

    function clearFallback(): void {
      if (fallbackTimer === null) return;
      window.clearInterval(fallbackTimer);
      fallbackTimer = null;
    }

    function clearSafety(): void {
      if (safetyTimer === null) return;
      window.clearInterval(safetyTimer);
      safetyTimer = null;
    }

    function clearRetry(): void {
      if (retryTimer === null) return;
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }

    function abortInFlight(): void {
      abortController?.abort();
    }

    function closeStream(): void {
      const current = source;
      source = null;
      if (!current) return;
      current.onerror = null;
      current.close();
    }

    function markGone(): void {
      if (stopped) return;
      stopped = true;
      closeStream();
      clearFallback();
      clearSafety();
      clearRetry();
      abortInFlight();
      pending = null;
      setLive(false);
      setConnection('gone');
    }

    function scheduleRetry(): void {
      if (retryTimer !== null || !mounted || stopped) return;
      const wait = Math.max(0, blockedUntil - Date.now());
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        if (!mounted || stopped) return;
        blockedUntil = 0;
        requestPoll(true);
      }, wait);
    }

    function ensureFallback(): void {
      if (fallbackTimer !== null || !mounted || stopped) return;
      fallbackTimer = window.setInterval(() => {
        if (!mounted || stopped) return;
        if (document.visibilityState === 'hidden') return;
        if (liveNow && dataOk) return;
        requestPoll(false);
      }, POLL_INTERVAL_MS);
    }

    function ensureSafety(): void {
      if (safetyTimer !== null || !mounted || stopped) return;
      safetyTimer = window.setInterval(() => {
        if (!mounted || stopped || !liveNow) return;
        if (document.visibilityState === 'hidden') return;
        requestPoll(false);
      }, SAFETY_INTERVAL_MS);
    }

    function flushPending(): void {
      if (!mounted || stopped || inFlight || pending === null) return;
      if (document.visibilityState === 'hidden') return;
      if (Date.now() < blockedUntil) {
        scheduleRetry();
        return;
      }
      const next = pending;
      pending = null;
      void runPoll(next);
    }

    function requestPoll(snapshot: boolean): void {
      if (!mounted || stopped) return;
      pending = pending === null ? snapshot : pending || snapshot;
      if (Date.now() < blockedUntil) {
        scheduleRetry();
        return;
      }
      flushPending();
    }

    function resync(): void {
      if (!mounted || stopped) return;
      if (inFlight) {
        pending = true;
        abortInFlight();
        return;
      }
      requestPoll(true);
    }

    async function runPoll(requestSnapshot: boolean): Promise<void> {
      if (!mounted || stopped || inFlight) return;
      inFlight = true;
      const controller = new AbortController();
      abortController = controller;
      let failed = false;
      try {
        const response = await fetch(url, {
          cache: 'no-store',
          headers: etag ? { 'if-none-match': etag } : undefined,
          signal: controller.signal,
        });
        if (!mounted || stopped || controller.signal.aborted) return;
        if (response.status === 404) {
          markGone();
          return;
        }
        if (response.status === 429) {
          blockedUntil =
            Date.now() +
            parseRetryAfterMs(
              response.headers.get('retry-after'),
              POLL_INTERVAL_MS,
            );
          setConnection('rate_limited');
          scheduleRetry();
          return;
        }
        clearRetry();
        blockedUntil = 0;
        if (response.status === 304) {
          etag = response.headers.get('etag') ?? etag;
          dataOk = true;
          setConnection('live');
          if (liveNow) clearFallback();
          return;
        }
        if (!response.ok) throw new Error(`display poll ${response.status}`);
        const body = (await response.json()) as { display?: DisplayPayload };
        if (!body.display) throw new Error('display payload is empty');
        etag = response.headers.get('etag') ?? etag;
        dataOk = true;
        setPayload(body.display);
        setPayloadSnapshot(requestSnapshot);
        setSync((current) => ({ count: current.count + 1, strong: true }));
        setConnection('live');
        if (liveNow) clearFallback();
      } catch (error) {
        if (!mounted || stopped) return;
        if (isAbortError(error)) return;
        failed = true;
        dataOk = false;
        pending = true;
        setConnection((current) =>
          current === 'gone' ? current : 'reconnecting',
        );
        ensureFallback();
      } finally {
        if (abortController === controller) abortController = null;
        inFlight = false;
        if (!mounted || stopped) return;
        if (!failed) flushPending();
      }
    }

    function connectStream(): void {
      if (!mounted || stopped || source) return;
      if (document.visibilityState === 'hidden') return;
      if (typeof EventSource === 'undefined') {
        liveNow = false;
        ensureFallback();
        return;
      }
      const next = new EventSource(eventsUrl);
      source = next;
      next.addEventListener('ready', () => {
        if (!mounted || stopped || source !== next) return;
        liveNow = true;
        setLive(true);
        ensureSafety();
        if (dataOk) clearFallback();
        if (needsSnapshotOnReady) {
          needsSnapshotOnReady = false;
          resync();
        }
      });
      next.addEventListener('changed', () => {
        if (!mounted || stopped || source !== next) return;
        requestPoll(false);
      });
      next.addEventListener('ping', () => {
        // Heartbeat подтверждает поток; пульс индикатора — только на payload.
      });
      next.addEventListener('gone', () => {
        if (!mounted || source !== next) return;
        markGone();
      });
      next.onerror = () => {
        if (!mounted || stopped || source !== next) return;
        const wasLive = liveNow;
        liveNow = false;
        setLive(false);
        clearSafety();
        ensureFallback();
        needsSnapshotOnReady = true;
        if (wasLive) resync();
      };
    }

    const onVisibility = (): void => {
      if (!mounted || stopped) return;
      if (document.visibilityState === 'hidden') {
        liveNow = false;
        setLive(false);
        closeStream();
        clearFallback();
        clearSafety();
        clearRetry();
        abortInFlight();
        pending = null;
        return;
      }
      needsSnapshotOnReady = false;
      resync();
      connectStream();
      ensureFallback();
    };

    const onOnline = (): void => {
      if (!mounted || stopped || document.visibilityState === 'hidden') return;
      resync();
      if (!source) connectStream();
      ensureFallback();
    };

    const onPageShow = (event: PageTransitionEvent): void => {
      if (!event.persisted) return;
      onOnline();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('pageshow', onPageShow);

    if (document.visibilityState === 'visible') {
      resync();
      connectStream();
      ensureFallback();
    }

    return () => {
      mounted = false;
      stopped = true;
      closeStream();
      clearFallback();
      clearSafety();
      clearRetry();
      abortInFlight();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [token]);

  return { payload, connection, sync, payloadSnapshot, live };
}
