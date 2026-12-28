import { tooManyRequests } from '@/lib/api/rate-limit';
import { jsonError, rateLimited, unauthorized } from '@/lib/api/respond';
import type { ChangeEvent } from '@/lib/events';
import { openLiveStream, type LiveConnection, type LiveHub } from '@/lib/live';
import {
  clientIpFromRequest,
  getAuthRateLimiter,
  PARTY_SSE_OPEN_RATE_LIMIT,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { getSessionUid } from '@/lib/session';
import { isPartyId } from '@/lib/storage/shared';
import { readStoredUser } from '@/lib/user-schema';

import {
  getPartyForMember,
  isOwnerGm,
  visibleGrants,
  visibleMembers,
} from './access';
import type { PartyMemberRecord, PartyRecordV1 } from './record';
import { readPlayerVisibleScene } from './scenes';
import { readPartyRecord } from './store';
import { PARTY_TOPICS, sceneIdFromTopic } from './topics';

/**
 * ─── LANDMARK: PARTY EVENT STREAM (SSE ADAPTER) ───────────────────────────
 * Поток стола — не второй GET: по нему идут только имена тем и, где есть,
 * ревизии. Данные, права и скрытые идентификаторы остаются в обычных GET,
 * поэтому адаптер вычисляет допустимые темы для каждого соединения. Один
 * хаб и один слушатель шины обслуживают все вкладки одного стола.
 */
interface PartyConnectionMeta {
  uid: string;
  memberId: string;
  metaSignature?: string;
  rosterSignature?: string;
}

interface PendingChange {
  topics: Set<string>;
  revisions: Record<string, number>;
}

const COALESCE_MS = 40;

function connectionMeta(
  connection: LiveConnection,
): PartyConnectionMeta | null {
  const meta = connection.meta;
  if (!meta || typeof meta !== 'object') return null;
  const value = meta as Partial<PartyConnectionMeta>;
  if (typeof value.uid !== 'string' || typeof value.memberId !== 'string') {
    return null;
  }
  return value as PartyConnectionMeta;
}

function snapshotParts(
  party: PartyRecordV1,
  member: PartyMemberRecord,
): { members: unknown; grants: unknown } {
  return {
    members: visibleMembers(party, member).map((item) => ({
      id: item.id,
      role: item.role,
      displayName: item.displayName,
      joinedAt: item.joinedAt,
    })),
    grants: visibleGrants(party, member),
  };
}

/**
 * Отпечаток видимой части для фильтрации общих тем. Он не включает
 * `updatedAt`/`rev`: запись меняет их даже от движения токена. Скрытый NPC
 * или состава, невидимый зрителю, отпечаток не меняют, поэтому общая тема не
 * раскрывает факт записи. Имена профилей приходят отдельным событием.
 */
function metaSignature(
  party: PartyRecordV1,
  member: PartyMemberRecord,
): string {
  const parts = snapshotParts(party, member);
  return JSON.stringify({
    name: party.name,
    description: party.description,
    systemId: party.systemId,
    archivedAt: party.archivedAt ?? null,
    settings: party.settings,
    members: parts.members,
    grants: parts.grants,
  });
}

function rosterSignature(
  party: PartyRecordV1,
  member: PartyMemberRecord,
): string {
  const parts = snapshotParts(party, member);
  return JSON.stringify({ members: parts.members, grants: parts.grants });
}

function staticAllowedTopics(
  party: PartyRecordV1,
  member: PartyMemberRecord,
): Set<string> {
  const gm = isOwnerGm(party, member);
  const allowed = new Set<string>([
    PARTY_TOPICS.meta,
    PARTY_TOPICS.roster,
    PARTY_TOPICS.scenes,
    PARTY_TOPICS.display,
  ]);
  if (gm || party.settings.playersSeeHandouts) {
    allowed.add(PARTY_TOPICS.handouts);
  }
  if (gm || party.settings.playersSeeJournal) {
    allowed.add(PARTY_TOPICS.journal);
  }
  if (gm) allowed.add(PARTY_TOPICS.notes);
  return allowed;
}

function createConnectionMeta(
  party: PartyRecordV1,
  member: PartyMemberRecord,
): PartyConnectionMeta {
  return {
    uid: member.uid,
    memberId: member.id,
    metaSignature: metaSignature(party, member),
    rosterSignature: rosterSignature(party, member),
  };
}

function partyHub(partyId: string) {
  let hubRef: LiveHub | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();
  const pending = new Map<number, PendingChange>();

  const schedule = (task: () => Promise<void>): void => {
    chain = chain.then(task).catch(() => {
      // Сбой одного события не должен останавливать поток поставки.
    });
  };

  function queueTopic(
    connection: LiveConnection,
    topic: string,
    revisions?: Readonly<Record<string, number>>,
  ): void {
    if (!hubRef || hubRef.connections.length === 0) return;
    let change = pending.get(connection.id);
    if (!change) {
      change = { topics: new Set(), revisions: {} };
      pending.set(connection.id, change);
    }
    change.topics.add(topic);
    const revision = revisions?.[topic];
    if (revision !== undefined) change.revisions[topic] = revision;
    if (!timer) {
      timer = setTimeout(flush, COALESCE_MS);
    }
  }

  function flush(): void {
    timer = null;
    const hub = hubRef;
    if (!hub || hub.connections.length === 0) {
      pending.clear();
      return;
    }
    const entries = [...pending.entries()];
    pending.clear();
    for (const [id, change] of entries) {
      const connection = hub.connections.find((item) => item.id === id);
      if (!connection) continue;
      const topics = [...change.topics].sort();
      if (topics.length === 0) continue;
      const revisions = Object.fromEntries(
        Object.entries(change.revisions).sort(([left], [right]) =>
          left.localeCompare(right),
        ),
      );
      connection.sendChanged(
        Object.keys(revisions).length > 0 ? { topics, revisions } : { topics },
      );
    }
  }

  async function processPartyEvent(
    event: Extract<ChangeEvent, { type: 'party' }>,
    hub: LiveHub,
  ): Promise<void> {
    const party = await readPartyRecord(partyId);
    if (!party) {
      hub.closeAll(true);
      return;
    }
    const requested = event.topics === undefined ? null : new Set(event.topics);
    const sceneVisibility = new Map<string, boolean>();
    if (requested) {
      for (const topic of requested) {
        const sceneId = sceneIdFromTopic(topic);
        if (!sceneId) continue;
        sceneVisibility.set(
          topic,
          (await readPlayerVisibleScene(party, sceneId)) !== null,
        );
      }
    }

    for (const connection of [...hub.connections]) {
      const meta = connectionMeta(connection);
      if (!meta) continue;
      const member = party.members.find((item) => item.uid === meta.uid);
      if (!member) {
        connection.close(true);
        continue;
      }
      const allowed = staticAllowedTopics(party, member);
      const gm = isOwnerGm(party, member);
      const send = new Set<string>();
      const candidates = requested ?? allowed;
      for (const topic of candidates) {
        if (sceneIdFromTopic(topic)) {
          if (gm || sceneVisibility.get(topic) === true) send.add(topic);
        } else if (allowed.has(topic)) {
          send.add(topic);
        }
      }

      if (send.has(PARTY_TOPICS.meta)) {
        const next = metaSignature(party, member);
        if (meta.metaSignature === undefined) {
          meta.metaSignature = next;
        } else if (next !== meta.metaSignature) {
          meta.metaSignature = next;
          queueTopic(connection, PARTY_TOPICS.meta, event.revisions);
        }
      }
      if (send.has(PARTY_TOPICS.roster)) {
        const next = rosterSignature(party, member);
        if (meta.rosterSignature === undefined) {
          meta.rosterSignature = next;
        } else if (next !== meta.rosterSignature) {
          meta.rosterSignature = next;
          queueTopic(connection, PARTY_TOPICS.roster, event.revisions);
        }
      }
      for (const topic of send) {
        if (topic === PARTY_TOPICS.meta || topic === PARTY_TOPICS.roster) {
          continue;
        }
        queueTopic(connection, topic, event.revisions);
      }
    }
  }

  async function processProfileEvent(
    event: Extract<ChangeEvent, { type: 'profile' }>,
    hub: LiveHub,
  ): Promise<void> {
    const party = await readPartyRecord(partyId);
    if (!party) {
      hub.closeAll(true);
      return;
    }
    const targetMember =
      party.members.find((member) => member.uid === event.uid) ?? null;
    const connectedToTarget = hub.connections.some(
      (connection) => connectionMeta(connection)?.uid === event.uid,
    );
    if (!targetMember && !connectedToTarget) return;

    const targetProfile = await readStoredUser(event.uid);
    const blockedOrDeleted = !targetProfile || targetProfile.isBlocked;

    for (const connection of [...hub.connections]) {
      const meta = connectionMeta(connection);
      if (!meta) continue;
      const viewer = party.members.find((item) => item.uid === meta.uid);
      if (!viewer) {
        connection.close(true);
        continue;
      }
      if (meta.uid === event.uid && blockedOrDeleted) {
        connection.close(true);
        continue;
      }
      if (!targetMember) continue;
      const seesMember = visibleMembers(party, viewer).some(
        (item) => item.id === targetMember.id,
      );
      const seesGrant = visibleGrants(party, viewer).some(
        (grant) => grant.memberId === targetMember.id,
      );
      if (!seesMember && !seesGrant) continue;
      if (seesMember) queueTopic(connection, PARTY_TOPICS.meta);
      queueTopic(connection, PARTY_TOPICS.roster);
    }
  }

  async function processCharacterEvent(
    event: Extract<ChangeEvent, { type: 'character' }>,
    hub: LiveHub,
  ): Promise<void> {
    const party = await readPartyRecord(partyId);
    if (!party) {
      hub.closeAll(true);
      return;
    }
    if (
      !party.grants.some((grant) => grant.characterId === event.characterId)
    ) {
      return;
    }
    for (const connection of [...hub.connections]) {
      const meta = connectionMeta(connection);
      if (!meta) continue;
      const member = party.members.find((item) => item.uid === meta.uid);
      if (!member) {
        connection.close(true);
        continue;
      }
      if (
        visibleGrants(party, member).some(
          (grant) => grant.characterId === event.characterId,
        )
      ) {
        queueTopic(connection, PARTY_TOPICS.roster);
      }
    }
  }

  return {
    onEvent(event: ChangeEvent, hub: LiveHub): void {
      if (event.type === 'party' && event.partyId !== partyId) return;
      hubRef = hub;
      schedule(async () => {
        if (event.type === 'party') await processPartyEvent(event, hub);
        else if (event.type === 'profile')
          await processProfileEvent(event, hub);
        else await processCharacterEvent(event, hub);
      });
    },
    onDispose(): void {
      if (timer) clearTimeout(timer);
      timer = null;
      pending.clear();
      hubRef = null;
    },
  };
}

/**
 * GET `/api/parties/<id>/events`: сессия, аккаунт и членство проверяются на
 * открытии, затем каждое событие шины заново вычисляет права и закрывает
 * поток при потере доступа. Активные лимиты и реестр соединений — в `live`.
 */
export async function openPartyEventStream(
  request: Request,
  params: Promise<{ id: string }>,
): Promise<Response> {
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();
  const stored = await readStoredUser(uid);
  if (!stored || stored.isBlocked) return unauthorized();

  const { id } = await params;
  if (!isPartyId(id)) {
    return jsonError(400, 'Invalid party id.', 'invalid_id');
  }

  const limiter = getAuthRateLimiter();
  const decision = limiter.check(
    rateLimitKey('party-sse', request, uid),
    PARTY_SSE_OPEN_RATE_LIMIT,
  );
  if (!decision.allowed) return tooManyRequests(decision);

  const membership = await getPartyForMember(id, uid);
  if (!membership) {
    return jsonError(404, 'Party not found.', 'not_found');
  }
  if (request.signal.aborted) return new Response(null, { status: 204 });

  const opened = openLiveStream({
    request,
    hubKey: `party:${membership.party.id}`,
    tags: {
      ip: clientIpFromRequest(request),
      userId: uid,
      partyId: membership.party.id,
    },
    meta: createConnectionMeta(membership.party, membership.member),
    createHub: () => partyHub(membership.party.id),
  });
  if (!opened.ok) return rateLimited(1);
  return opened.response;
}
