import { rateLimited } from '@/lib/api/respond';
import { subscribeToChanges, type ChangeEvent } from '@/lib/events';
import type { PartyRecordV1 } from '@/lib/parties';
import {
  clientIpFromRequest,
  DISPLAY_SSE_OPEN_RATE_LIMIT,
} from '@/lib/security/rate-limit';

import { DISPLAY_API_SECURITY_HEADERS, resolveDisplayAccess } from './access';
import { resolvePartyDisplay } from './link';

/**
 * ─── LANDMARK: DISPLAY EVENT STREAM (SSE) ─────────────────────────────────
 * Долгоживущий поток инвалидаций для `/display/<token>`. Он не передаёт
 * payload: событие `changed` только просит клиента перечитать обычный GET,
 * поэтому allowlist, ETag и проверки ссылки остаются в одном месте.
 *
 * Токен проверяется при открытии и перепроверяется на heartbeat и по
 * событию `party`: отзыв, истечение, архив, удаление стола или блокировка
 * владельца закрывают поток с `gone`. Реестр и шина лежат на `globalThis`,
 * чтобы разные чанки Next и HMR видели одни и те же соединения и слушателей.
 * Каждое соединение держит ровно один слушатель шины и один таймер; закрытие
 * (abort, cancel, ошибка записи, `gone`) снимает оба и удаляет запись.
 */
const HEARTBEAT_MS = 20_000;
const RETRY_MS = 3_000;
const MAX_CONNECTIONS_PER_TOKEN = 4;
const MAX_CONNECTIONS_PER_IP = 16;
const MAX_CONNECTIONS_TOTAL = 200;

type DisplayEventName = 'ready' | 'changed' | 'ping' | 'gone';

interface ConnectionRelevance {
  ownerUid: string;
  memberUids: Set<string>;
  characterIds: Set<string>;
}

/**
 * Кого касается событие листа/профиля: владельца и участников стола по uid,
 * а также привязанные листы по characterId. Сопоставление идёт на сервере,
 * поэтому чужой стол не получает даже инвалидацию.
 */
function relevanceOf(party: PartyRecordV1): ConnectionRelevance {
  return {
    ownerUid: party.ownerUid,
    memberUids: new Set([
      party.ownerUid,
      ...party.members.map((member) => member.uid),
    ]),
    characterIds: new Set(party.grants.map((grant) => grant.characterId)),
  };
}

interface DisplaySseConnection {
  id: number;
  token: string;
  partyId: string;
  ip: string;
  close: (gone?: boolean) => void;
}

interface DisplaySseState {
  connections: Map<number, DisplaySseConnection>;
  nextId: number;
}

interface DisplaySseGlobal {
  __dcsDisplaySse?: DisplaySseState;
}

const encoder = new TextEncoder();

function state(): DisplaySseState {
  const holder = globalThis as typeof globalThis & DisplaySseGlobal;
  holder.__dcsDisplaySse ??= { connections: new Map(), nextId: 1 };
  return holder.__dcsDisplaySse;
}

/** Причина отказа — только лимит соединений, а не данные чужого стола. */
function limitReached(token: string, ip: string): boolean {
  const connections = state().connections;
  if (connections.size >= MAX_CONNECTIONS_TOTAL) return true;
  let sameToken = 0;
  let sameIp = 0;
  for (const connection of connections.values()) {
    if (connection.token === token) sameToken += 1;
    if (connection.ip === ip) sameIp += 1;
  }
  return (
    sameToken >= MAX_CONNECTIONS_PER_TOKEN || sameIp >= MAX_CONNECTIONS_PER_IP
  );
}

interface StartConnectionOptions {
  token: string;
  party: PartyRecordV1;
  ip: string;
  requestSignal: AbortSignal;
  controller: ReadableStreamDefaultController<Uint8Array>;
}

/**
 * Зарегистрировать одно соединение и вернуть его закрытие для `cancel`
 * потока. Вся синхронная часть (реестр, подписка, `ready`) выполняется в
 * `start` потока, поэтому проверка лимита и запись не разъезжаются.
 */
function startConnection(options: StartConnectionOptions): () => void {
  const current = state();
  const id = current.nextId;
  current.nextId += 1;
  const partyId = options.party.id;
  let relevance = relevanceOf(options.party);

  let closed = false;
  let closing = false;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let unsubscribe: (() => void) | null = null;
  let abortListener: (() => void) | null = null;

  function send(event: DisplayEventName): void {
    if (closed) return;
    try {
      options.controller.enqueue(
        encoder.encode(`event: ${event}\ndata: {}\n\n`),
      );
    } catch {
      close();
    }
  }

  async function refresh(mode: 'ping' | 'changed'): Promise<void> {
    if (closed) return;
    try {
      const resolved = await resolvePartyDisplay(options.token);
      if (closed) return;
      if (!resolved) {
        close(true);
        return;
      }
      relevance = relevanceOf(resolved.party);
      send(mode);
    } catch {
      // Чтение могло не удаться по внешней причине; поток не рвём, следующий
      // heartbeat или страховая сверка клиента повторит проверку.
    }
  }

  function close(gone = false): void {
    if (closed || closing) return;
    closing = true;
    if (gone) send('gone');
    closed = true;
    if (heartbeat !== null) clearInterval(heartbeat);
    unsubscribe?.();
    unsubscribe = null;
    if (abortListener !== null) {
      options.requestSignal.removeEventListener('abort', abortListener);
      abortListener = null;
    }
    current.connections.delete(id);
    try {
      options.controller.close();
    } catch {
      // Поток уже отменён потребителем.
    }
  }

  const connection: DisplaySseConnection = {
    id,
    token: options.token,
    partyId,
    ip: options.ip,
    close,
  };
  current.connections.set(id, connection);

  const onAbort = (): void => {
    close();
  };
  abortListener = onAbort;
  options.requestSignal.addEventListener('abort', onAbort, { once: true });
  unsubscribe = subscribeToChanges((event: ChangeEvent) => {
    if (closed) return;
    if (event.type === 'party') {
      if (event.partyId === partyId) void refresh('changed');
      return;
    }
    if (event.type === 'profile') {
      // Блокировка/удаление владельца должны закрыть поток, поэтому его
      // профиль перепроверяет токен; имя участника — только инвалидация.
      if (event.uid === relevance.ownerUid) {
        void refresh('changed');
      } else if (relevance.memberUids.has(event.uid)) {
        send('changed');
      }
      return;
    }
    if (
      relevance.characterIds.has(event.characterId) ||
      relevance.memberUids.has(event.uid)
    ) {
      send('changed');
    }
  });

  try {
    options.controller.enqueue(encoder.encode(`retry: ${RETRY_MS}\n\n`));
  } catch {
    close();
    return () => close();
  }
  send('ready');
  if (closed) return () => close();

  heartbeat = setInterval(() => {
    void refresh('ping');
  }, HEARTBEAT_MS);
  return () => close();
}

const SSE_HEADERS: Record<string, string> = {
  ...DISPLAY_API_SECURITY_HEADERS,
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-store, no-transform',
  'X-Accel-Buffering': 'no',
};

/**
 * `GET /api/display/<token>/events`: открыть поток инвалидаций. Открытие
 * лимитируется отдельно от GET payload; активные соединения ограничены по
 * токену, IP и процессу. Все отказы до открытия — тот же 404/429, что у GET.
 */
export async function handleDisplayEventStream(
  request: Request,
  params: Promise<{ token: string }>,
): Promise<Response> {
  const { token: rawToken } = await params;
  const access = await resolveDisplayAccess(
    request,
    rawToken,
    'display-sse',
    DISPLAY_SSE_OPEN_RATE_LIMIT,
  );
  if (!access.ok) return access.response;
  if (request.signal.aborted) return new Response(null, { status: 204 });

  const ip = clientIpFromRequest(request);
  if (limitReached(access.token, ip)) return rateLimited(1);

  let closeConnection: (() => void) | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      closeConnection = startConnection({
        token: access.token,
        party: access.resolved.party,
        ip,
        requestSignal: request.signal,
        controller,
      });
    },
    cancel() {
      closeConnection?.();
    },
  });

  return new Response(stream, { headers: SSE_HEADERS });
}
