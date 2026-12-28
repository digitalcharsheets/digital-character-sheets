import { rateLimited } from '@/lib/api/respond';
import type { ChangeEvent } from '@/lib/events';
import { openLiveStream, type LiveHub } from '@/lib/live';
import type { PartyRecordV1 } from '@/lib/parties';
import {
  clientIpFromRequest,
  DISPLAY_SSE_OPEN_RATE_LIMIT,
} from '@/lib/security/rate-limit';

import { DISPLAY_API_SECURITY_HEADERS, resolveDisplayAccess } from './access';
import { resolvePartyDisplay } from './link';

/**
 * ─── LANDMARK: DISPLAY EVENT STREAM (SSE ADAPTER) ──────────────────────────
 * Публичный ТВ-поток остаётся адаптером: токен, allowlist-релевантность,
 * повторная проверка ссылки и событие `gone` принадлежат display. Реестр
 * соединений, SSE-фрейминг, heartbeat и лимиты вынесены в систему live, где
 * один хаб на токен держит один слушатель шины.
 */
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

/**
 * Создать обработчик хаба для одного публичного токена. Ссылка проверяется
 * заново при изменении стола, профиля владельца и на heartbeat; отзыв,
 * истечение, архив, удаление стола и блокировка владельца закрывают все
 * соединения хаба с `gone`.
 */
function displayHub(token: string, party: PartyRecordV1) {
  let relevance = relevanceOf(party);
  const partyId = party.id;

  async function refresh(mode: 'changed' | 'ping', hub: LiveHub) {
    try {
      const resolved = await resolvePartyDisplay(token);
      if (!resolved) {
        hub.closeAll(true);
        return;
      }
      relevance = relevanceOf(resolved.party);
      if (mode === 'changed') hub.broadcastChanged();
      else hub.broadcastPing();
    } catch {
      // Чтение могло не удаться по внешней причине; поток не рвём, следующий
      // heartbeat или страховая сверка клиента повторит проверку.
    }
  }

  return {
    onEvent(event: ChangeEvent, hub: LiveHub) {
      if (event.type === 'party') {
        if (event.partyId === partyId) void refresh('changed', hub);
        return;
      }
      if (event.type === 'profile') {
        if (event.uid === relevance.ownerUid) {
          void refresh('changed', hub);
        } else if (relevance.memberUids.has(event.uid)) {
          hub.broadcastChanged();
        }
        return;
      }
      if (
        relevance.characterIds.has(event.characterId) ||
        relevance.memberUids.has(event.uid)
      ) {
        hub.broadcastChanged();
      }
    },
    onHeartbeat(hub: LiveHub) {
      void refresh('ping', hub);
    },
  };
}

/**
 * `GET /api/display/<token>/events`: открыть поток инвалидаций. Открытие
 * лимитируется отдельно от GET payload; активные соединения ограничивает
 * live-ядро. Все отказы до открытия — тот же 404/429, что у GET.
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
  const opened = openLiveStream({
    request,
    hubKey: `display:${access.token}`,
    tags: { ip, token: access.token },
    responseHeaders: DISPLAY_API_SECURITY_HEADERS,
    createHub: () => displayHub(access.token, access.resolved.party),
  });
  if (!opened.ok) return rateLimited(1);
  return opened.response;
}
