'use client';

import { useEffect, useRef } from 'react';

import {
  subscribeLive,
  type LiveChange,
  type LiveClientStatus,
  type LiveStatusInfo,
  type LiveSubscription,
} from '@/lib/live/client';

/**
 * Подписка вне polling-ресурса (списки/документы сцены). Один EventSource на
 * URL по-прежнему общий: этот хук только добавляет подписчика, обновляет его
 * темы без переоткрытия потока и сообщает о `changed`, реконнекте и возврате
 * видимой вкладки. React-состояния здесь нет.
 */
export interface UsePartyLiveTopicsOptions {
  enabled: boolean;
  streamUrl: string | null;
  topics: readonly string[];
  onChange: (change: LiveChange) => void;
  /** Нужен снапшот: реконнект, online-подъём потока или возврат вкладки. */
  onResume?: () => void;
  onStatus?: (status: LiveClientStatus, info: LiveStatusInfo) => void;
}

export function usePartyLiveTopics({
  enabled,
  streamUrl,
  topics,
  onChange,
  onResume,
  onStatus,
}: UsePartyLiveTopicsOptions): void {
  const subscriptionRef = useRef<LiveSubscription | null>(null);
  const liveRef = useRef(false);
  const topicsRef = useRef(topics);
  const onChangeRef = useRef(onChange);
  const onResumeRef = useRef(onResume);
  const onStatusRef = useRef(onStatus);

  useEffect(() => {
    onChangeRef.current = onChange;
    onResumeRef.current = onResume;
    onStatusRef.current = onStatus;
  });

  useEffect(() => {
    topicsRef.current = topics;
    subscriptionRef.current?.updateTopics(topics);
  }, [topics]);

  useEffect(() => {
    if (!enabled || !streamUrl) {
      liveRef.current = false;
      subscriptionRef.current?.unsubscribe();
      subscriptionRef.current = null;
      return;
    }
    const handle = subscribeLive(streamUrl, {
      topics: topicsRef.current,
      onChange: (change) => onChangeRef.current(change),
      onStatus: (status, info) => {
        liveRef.current = status === 'live';
        if (status === 'live' && info.reconnected) onResumeRef.current?.();
        onStatusRef.current?.(status, info);
      },
    });
    subscriptionRef.current = handle;
    liveRef.current = handle.status === 'live';
    return () => {
      liveRef.current = false;
      if (subscriptionRef.current === handle) subscriptionRef.current = null;
      handle.unsubscribe();
    };
  }, [enabled, streamUrl]);

  useEffect(() => {
    if (!enabled) return;
    const onVisibility = () => {
      if (document.visibilityState === 'visible') onResumeRef.current?.();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => {
      if (liveRef.current && document.visibilityState === 'visible') {
        onResumeRef.current?.();
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [enabled]);
}
