import { subscribeToChanges, type ChangeEvent } from '@/lib/events';

import { getLiveLimits, type LiveLimitPolicy } from './limits';
import type {
  LiveConnection,
  LiveConnectionTags,
  LiveHub,
  LiveHubHandlers,
  OpenLiveStreamOptions,
  OpenLiveStreamResult,
} from './types';

/**
 * ─── LANDMARK: LIVE TRANSPORT CORE ────────────────────────────────────────
 * Реестр долгоживущих SSE-потоков, один хаб на ключ адаптера и один слушатель
 * шины на хаб. Ядро отвечает за фрейминг, heartbeat, лимиты и очистку; оно не
 * читает данные, не проверяет права и не знает предметной области. Адаптер
 * получает контекст хаба и сам решает, какие соединения и что перечитать.
 */
const HEARTBEAT_MS = 20_000;
const RETRY_MS = 3_000;

const encoder = new TextEncoder();

interface ConnectionState {
  id: number;
  tags: LiveConnectionTags;
  meta: unknown;
  controller: ReadableStreamDefaultController<Uint8Array>;
  requestSignal: AbortSignal;
  onAbort: () => void;
  closed: boolean;
  closing: boolean;
  hub: HubState;
  api: LiveConnection;
}

interface HubState {
  key: string;
  handlers: LiveHubHandlers;
  connections: Map<number, ConnectionState>;
  facade: LiveHub;
  unsubscribe: (() => void) | null;
  heartbeat: ReturnType<typeof setInterval> | null;
  disposed: boolean;
}

interface LiveState {
  hubs: Map<string, HubState>;
  total: number;
  byIp: Map<string, number>;
  byUser: Map<string, number>;
  byParty: Map<string, number>;
  byToken: Map<string, number>;
  nextId: number;
}

interface LiveGlobal {
  __dcsLive?: LiveState;
}

const SSE_HEADERS: Record<string, string> = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-store, no-transform',
  'X-Accel-Buffering': 'no',
};

function state(): LiveState {
  const holder = globalThis as typeof globalThis & LiveGlobal;
  holder.__dcsLive ??= {
    hubs: new Map(),
    total: 0,
    byIp: new Map(),
    byUser: new Map(),
    byParty: new Map(),
    byToken: new Map(),
    nextId: 1,
  };
  return holder.__dcsLive;
}

function bump(map: Map<string, number>, key: string, delta: number): void {
  const next = (map.get(key) ?? 0) + delta;
  if (next <= 0) map.delete(key);
  else map.set(key, next);
}

function addTags(current: LiveState, tags: LiveConnectionTags): void {
  current.total += 1;
  if (tags.ip) bump(current.byIp, tags.ip, 1);
  if (tags.userId) bump(current.byUser, tags.userId, 1);
  if (tags.partyId) bump(current.byParty, tags.partyId, 1);
  if (tags.token) bump(current.byToken, tags.token, 1);
}

function removeTags(current: LiveState, tags: LiveConnectionTags): void {
  current.total -= 1;
  if (tags.ip) bump(current.byIp, tags.ip, -1);
  if (tags.userId) bump(current.byUser, tags.userId, -1);
  if (tags.partyId) bump(current.byParty, tags.partyId, -1);
  if (tags.token) bump(current.byToken, tags.token, -1);
}

function overLimit(
  current: LiveState,
  tags: LiveConnectionTags,
  limits: LiveLimitPolicy,
): boolean {
  if (current.total >= limits.total) return true;
  if (
    tags.ip &&
    limits.perIp !== undefined &&
    (current.byIp.get(tags.ip) ?? 0) >= limits.perIp
  ) {
    return true;
  }
  if (
    tags.userId &&
    limits.perUser !== undefined &&
    (current.byUser.get(tags.userId) ?? 0) >= limits.perUser
  ) {
    return true;
  }
  if (
    tags.partyId &&
    limits.perParty !== undefined &&
    (current.byParty.get(tags.partyId) ?? 0) >= limits.perParty
  ) {
    return true;
  }
  if (
    tags.token &&
    limits.perToken !== undefined &&
    (current.byToken.get(tags.token) ?? 0) >= limits.perToken
  ) {
    return true;
  }
  return false;
}

function frame(event: string, data?: unknown): string {
  const payload = data === undefined ? '{}' : JSON.stringify(data);
  return `event: ${event}\ndata: ${payload}\n\n`;
}

function sendText(connection: ConnectionState, text: string): void {
  if (connection.closed) return;
  try {
    connection.controller.enqueue(encoder.encode(text));
  } catch {
    closeConnection(connection);
  }
}

function sendEvent(
  connection: ConnectionState,
  event: 'changed' | 'ping' | 'gone',
  data?: unknown,
): void {
  sendText(connection, frame(event, data));
}

function closeConnection(connection: ConnectionState, gone = false): void {
  if (connection.closed || connection.closing) return;
  connection.closing = true;
  if (gone) sendEvent(connection, 'gone');
  connection.closed = true;
  connection.requestSignal.removeEventListener('abort', connection.onAbort);
  connection.hub.connections.delete(connection.id);
  removeTags(state(), connection.tags);
  if (connection.hub.connections.size === 0) {
    disposeHub(connection.hub);
  }
  try {
    connection.controller.close();
  } catch {
    // Потребитель уже отменил поток.
  }
}

function disposeHub(hub: HubState): void {
  if (hub.disposed) return;
  hub.disposed = true;
  hub.unsubscribe?.();
  hub.unsubscribe = null;
  if (hub.heartbeat !== null) {
    clearInterval(hub.heartbeat);
    hub.heartbeat = null;
  }
  if (state().hubs.get(hub.key) === hub) {
    state().hubs.delete(hub.key);
  }
  if (hub.handlers.onDispose) {
    runHandler(() => hub.handlers.onDispose?.());
  }
}

function runHandler(callback: () => void | Promise<void>): void {
  try {
    void Promise.resolve(callback()).catch(() => {
      // Ошибка одного подписчика не должна ломать хаб или шину.
    });
  } catch {
    // Синхронный отказ обработчика тоже изолирован.
  }
}

function hubFacade(hub: HubState): LiveHub {
  return {
    key: hub.key,
    get connections() {
      return [...hub.connections.values()].map((connection) => connection.api);
    },
    broadcastChanged(data?: unknown) {
      if (hub.disposed) return;
      for (const connection of [...hub.connections.values()]) {
        sendEvent(connection, 'changed', data);
      }
    },
    broadcastPing() {
      if (hub.disposed) return;
      for (const connection of [...hub.connections.values()]) {
        sendEvent(connection, 'ping');
      }
    },
    closeAll(gone = false) {
      if (hub.disposed) return;
      for (const connection of [...hub.connections.values()]) {
        closeConnection(connection, gone);
      }
    },
  };
}

function createHubRecord(key: string, handlers: LiveHubHandlers): HubState {
  const record: HubState = {
    key,
    handlers,
    connections: new Map(),
    facade: null as unknown as LiveHub,
    unsubscribe: null,
    heartbeat: null,
    disposed: false,
  };
  record.facade = hubFacade(record);
  return record;
}

function startWatchers(hub: HubState): void {
  hub.unsubscribe = subscribeToChanges((event: ChangeEvent) => {
    if (hub.disposed) return;
    runHandler(() => hub.handlers.onEvent(event, hub.facade));
  });
  hub.heartbeat = setInterval(() => {
    if (hub.disposed) return;
    if (hub.handlers.onHeartbeat) {
      runHandler(() => hub.handlers.onHeartbeat?.(hub.facade));
    } else {
      hub.facade.broadcastPing();
    }
  }, HEARTBEAT_MS);
}

function addConnection(
  current: LiveState,
  options: OpenLiveStreamOptions,
  controller: ReadableStreamDefaultController<Uint8Array>,
): ConnectionState {
  let hub = current.hubs.get(options.hubKey);
  let created = false;
  if (!hub) {
    hub = createHubRecord(options.hubKey, options.createHub());
    current.hubs.set(options.hubKey, hub);
    created = true;
  }

  const connection: ConnectionState = {
    id: current.nextId,
    tags: options.tags,
    meta: options.meta,
    controller,
    requestSignal: options.request.signal,
    onAbort: () => closeConnection(connection),
    closed: false,
    closing: false,
    hub,
    api: null as unknown as LiveConnection,
  };
  current.nextId += 1;
  connection.api = {
    id: connection.id,
    tags: connection.tags,
    meta: connection.meta,
    sendChanged: (data?: unknown) => sendEvent(connection, 'changed', data),
    close: (gone = false) => closeConnection(connection, gone),
  };
  hub.connections.set(connection.id, connection);
  addTags(current, options.tags);
  options.request.signal.addEventListener('abort', connection.onAbort, {
    once: true,
  });
  if (options.request.signal.aborted) {
    closeConnection(connection);
    return connection;
  }
  if (created) startWatchers(hub);

  try {
    connection.controller.enqueue(encoder.encode(`retry: ${RETRY_MS}\n\n`));
  } catch {
    closeConnection(connection);
    return connection;
  }
  sendText(connection, frame('ready'));
  return connection;
}

/** Счётчики для `/api/health`: только числа, без пользователей и путей. */
export function getLiveStats(): { connections: number; hubs: number } {
  const current = state();
  return { connections: current.total, hubs: current.hubs.size };
}

/**
 * Открыть SSE-соединение в хабе `hubKey`. Лимит проверяется до создания
 * потока: отказ не занимает слушателя, таймер и слот.
 */
export function openLiveStream(
  options: OpenLiveStreamOptions,
): OpenLiveStreamResult {
  const current = state();
  if (overLimit(current, options.tags, getLiveLimits())) {
    return { ok: false, limitReached: true };
  }

  let close: (() => void) | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const connection = addConnection(current, options, controller);
      close = () => closeConnection(connection);
    },
    cancel() {
      close?.();
    },
  });

  return {
    ok: true,
    response: new Response(stream, {
      headers: {
        ...options.responseHeaders,
        ...SSE_HEADERS,
      },
    }),
  };
}
