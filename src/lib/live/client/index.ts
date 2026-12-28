import type {
  LiveChange,
  LiveClientStatus,
  LiveStatusInfo,
  LiveSubscriber,
  LiveSubscription,
} from './types';

export type {
  LiveChange,
  LiveClientStatus,
  LiveStatusInfo,
  LiveSubscriber,
  LiveSubscription,
} from './types';

/**
 * ─── LANDMARK: LIVE CLIENT ────────────────────────────────────────────────
 * Один EventSource на URL вкладки и refcount подписчиков. Ресурсы передают
 * только адрес потока, свои темы и колбэки; менеджер не знает ни URL
 * конкретных ресурсов, ни React. Он отвечает за visibility/online, backoff
 * после ошибок, 429-паузу, раздачу changed по темам и закрытие последнего
 * потока. Состояние лежит на globalThis, поэтому HMR-копии модуля делят один
 * транспорт.
 */
interface SubscriberEntry {
  id: number;
  topics: Set<string>;
  onChange: LiveSubscriber['onChange'];
  onStatus?: LiveSubscriber['onStatus'];
}

interface Hub {
  url: string;
  source: EventSource | null;
  subscribers: Map<number, SubscriberEntry>;
  status: LiveClientStatus;
  attempt: number;
  retryTimer: ReturnType<typeof setTimeout> | null;
  blockedUntil: number;
  /** Следующий ready должен попросить подписчиков о снапшоте. */
  resumeSnapshot: boolean;
  onVisibility: () => void;
  onOnline: () => void;
}

interface LiveClientGlobal {
  __dcsLiveClient?: {
    hubs: Map<string, Hub>;
    nextSubscriberId: number;
  };
}

const RETRY_BASE_MS = 3_000;
const RETRY_MAX_MS = 30_000;

function store(): NonNullable<LiveClientGlobal['__dcsLiveClient']> {
  const holder = globalThis as typeof globalThis & LiveClientGlobal;
  holder.__dcsLiveClient ??= {
    hubs: new Map<string, Hub>(),
    nextSubscriberId: 1,
  };
  return holder.__dcsLiveClient;
}

function isVisible(): boolean {
  return (
    typeof document === 'undefined' || document.visibilityState !== 'hidden'
  );
}

function closeSource(hub: Hub): void {
  const source = hub.source;
  hub.source = null;
  if (!source) return;
  source.onerror = null;
  source.close();
}

function clearRetry(hub: Hub): void {
  if (hub.retryTimer === null) return;
  clearTimeout(hub.retryTimer);
  hub.retryTimer = null;
}

function notify(hub: Hub, status: LiveClientStatus, reconnected = false): void {
  hub.status = status;
  const info: LiveStatusInfo = { reconnected };
  for (const subscriber of [...hub.subscribers.values()]) {
    try {
      subscriber.onStatus?.(status, info);
    } catch {
      // Ошибка одного подписчика не должна ломать общий поток.
    }
  }
}

function scheduleRetry(hub: Hub): void {
  if (
    hub.status === 'gone' ||
    hub.subscribers.size === 0 ||
    !isVisible() ||
    hub.retryTimer !== null
  ) {
    return;
  }
  const now = Date.now();
  let wait: number;
  if (hub.blockedUntil > now) {
    wait = hub.blockedUntil - now;
  } else {
    wait = Math.min(RETRY_BASE_MS * 2 ** hub.attempt, RETRY_MAX_MS);
    hub.attempt += 1;
  }
  hub.retryTimer = setTimeout(
    () => {
      hub.retryTimer = null;
      if (!isVisible()) return;
      openHub(hub);
    },
    Math.max(0, wait),
  );
}

function parseChanged(event: MessageEvent): LiveChange | null {
  if (typeof event.data !== 'string') return null;
  try {
    const value = JSON.parse(event.data) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { topics: [] };
    }
    const record = value as Record<string, unknown>;
    const rawTopics = Array.isArray(record.topics)
      ? record.topics.filter(
          (topic): topic is string => typeof topic === 'string',
        )
      : [];
    const revisions =
      record.revisions &&
      typeof record.revisions === 'object' &&
      !Array.isArray(record.revisions)
        ? Object.fromEntries(
            Object.entries(record.revisions as Record<string, unknown>).filter(
              (entry): entry is [string, number] =>
                typeof entry[0] === 'string' &&
                typeof entry[1] === 'number' &&
                Number.isFinite(entry[1]),
            ),
          )
        : undefined;
    return { topics: rawTopics, ...(revisions ? { revisions } : {}) };
  } catch {
    return null;
  }
}

function dispatchChanged(hub: Hub, event: MessageEvent): void {
  const change = parseChanged(event);
  // Нет данных или старый формат без тем — консервативно будим всех.
  const targetTopics = change?.topics.length ? change.topics : null;
  for (const subscriber of [...hub.subscribers.values()]) {
    const topics = targetTopics
      ? targetTopics.filter((topic) => subscriber.topics.has(topic))
      : [];
    if (targetTopics && topics.length === 0) continue;
    const payload: LiveChange = {
      topics: targetTopics ? topics : [],
      ...(change?.revisions
        ? {
            revisions: Object.fromEntries(
              Object.entries(change.revisions).filter(
                ([topic]) => !targetTopics || topics.includes(topic),
              ),
            ),
          }
        : {}),
    };
    try {
      subscriber.onChange(payload);
    } catch {
      // Ошибка одного подписчика не должна ломать остальных.
    }
  }
}

function openHub(hub: Hub): void {
  if (
    hub.status === 'gone' ||
    hub.subscribers.size === 0 ||
    !isVisible() ||
    hub.source
  ) {
    return;
  }
  const now = Date.now();
  if (hub.blockedUntil > now) {
    scheduleRetry(hub);
    return;
  }
  if (typeof EventSource === 'undefined') {
    notify(hub, 'fallback');
    return;
  }
  hub.status = 'connecting';
  const source = new EventSource(hub.url);
  hub.source = source;
  source.addEventListener('ready', () => {
    if (hub.source !== source) return;
    const reconnected = hub.resumeSnapshot;
    hub.resumeSnapshot = false;
    hub.attempt = 0;
    notify(hub, 'live', reconnected);
  });
  source.addEventListener('changed', (event) => {
    if (hub.source !== source) return;
    dispatchChanged(hub, event as MessageEvent);
  });
  source.addEventListener('ping', () => {
    // Пульс только подтверждает соединение; данные и статус не меняются.
  });
  source.addEventListener('gone', () => {
    if (hub.source !== source) return;
    closeSource(hub);
    clearRetry(hub);
    notify(hub, 'gone');
  });
  source.onerror = () => {
    if (hub.source !== source) return;
    closeSource(hub);
    hub.resumeSnapshot = true;
    notify(hub, 'fallback');
    scheduleRetry(hub);
  };
}

/**
 * Подписаться на поток. Возвращает handle с текущим статусом, обновлением тем
 * и идемпотентной отпиской. Источник открывается только при видимой вкладке;
 * при скрытии он закрывается, при возврате — открывается заново, а подписчики
 * сами делают снапшот.
 */
export function subscribeLive(
  streamUrl: string,
  subscriber: LiveSubscriber,
): LiveSubscription {
  const current = store();
  let hub = current.hubs.get(streamUrl);
  if (!hub) {
    const created: Hub = {
      url: streamUrl,
      source: null,
      subscribers: new Map(),
      status: 'connecting',
      attempt: 0,
      retryTimer: null,
      blockedUntil: 0,
      resumeSnapshot: false,
      onVisibility: () => {
        if (created.status === 'gone' || created.subscribers.size === 0) {
          return;
        }
        if (document.visibilityState === 'hidden') {
          closeSource(created);
          clearRetry(created);
          notify(created, 'fallback');
          return;
        }
        created.attempt = 0;
        // Подписчики делают собственный GET при возврате вкладки.
        created.resumeSnapshot = false;
        openHub(created);
      },
      onOnline: () => {
        if (
          created.status === 'gone' ||
          created.subscribers.size === 0 ||
          !isVisible()
        ) {
          return;
        }
        closeSource(created);
        clearRetry(created);
        created.attempt = 0;
        created.resumeSnapshot = true;
        notify(created, 'fallback');
        openHub(created);
      },
    };
    hub = created;
    current.hubs.set(streamUrl, hub);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', created.onVisibility);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', created.onOnline);
    }
  }

  const entry: SubscriberEntry = {
    id: current.nextSubscriberId,
    topics: new Set(subscriber.topics),
    onChange: subscriber.onChange,
    onStatus: subscriber.onStatus,
  };
  current.nextSubscriberId += 1;
  hub.subscribers.set(entry.id, entry);
  if (isVisible()) openHub(hub);

  let active = true;
  const bound = hub;
  return {
    get status() {
      return bound.status;
    },
    updateTopics(topics: readonly string[]): void {
      if (!active) return;
      entry.topics = new Set(topics);
    },
    unsubscribe(): void {
      if (!active) return;
      active = false;
      bound.subscribers.delete(entry.id);
      if (bound.subscribers.size > 0) return;
      closeSource(bound);
      clearRetry(bound);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', bound.onVisibility);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', bound.onOnline);
      }
      if (current.hubs.get(streamUrl) === bound) {
        current.hubs.delete(streamUrl);
      }
    },
  };
}

/** Сообщить менеджеру, что fallback-GET получил 429 с `Retry-After`. */
export function noteLiveRateLimit(
  streamUrl: string,
  retryAfterMs: number,
): void {
  const hub = store().hubs.get(streamUrl);
  if (!hub || hub.status === 'gone' || hub.subscribers.size === 0) return;
  hub.blockedUntil = Math.max(
    hub.blockedUntil,
    Date.now() + Math.max(0, retryAfterMs),
  );
  closeSource(hub);
  clearRetry(hub);
  hub.attempt = 0;
  hub.resumeSnapshot = true;
  notify(hub, 'fallback');
  scheduleRetry(hub);
}

/** Разобрать `Retry-After` (секунды) в миллисекунды с потолком. */
export function parseRetryAfterMs(
  header: string | null,
  fallbackMs: number,
  maxMs = 60_000,
): number {
  const seconds = header === null ? NaN : Number.parseInt(header.trim(), 10);
  const base =
    Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : fallbackMs;
  return Math.min(base, maxMs);
}
