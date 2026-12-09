import crypto from 'crypto';

import { withDataLock } from '@/lib/data-lock';
import { getSessionSecret } from '@/lib/session';

import { getPartyForMember, requireGm } from './access';
import { newMemberId, randomCrockford } from './ids';
/**
 * ─── LANDMARK: PARTY INVITES ──────────────────────────────────────────────
 * Код приглашения — короткий bearer-секрет (8 символов Crockford base32),
 * поэтому на диске лежит HMAC-SHA256, а не голый хэш: копия `party.json` не
 * должна позволять офлайн-перебор восьмизначного пространства.
 *
 * Ключ — `DCS_INVITE_KEY` (32 байта base64) или производная от session secret
 * с доменом `party-invite:key`. Менять ключ = инвалидировать выданные коды,
 * это ожидаемо и документируется в deployment.md.
 *
 * Вступление — только POST: GET-страница `/join/<code>` (P2) ничего не пишет и
 * лишь показывает подтверждение. `joinPartyByCode` вызывается один раз после
 * осознанного действия, поэтому клик по ссылке не создаёт членство.
 */

import { INVITE_CODE_LENGTH, normalizeInviteCode } from './invite-code';
import { PARTY_LIMITS } from './limits';
import type {
  PartyInviteRecord,
  PartyMemberRecord,
  PartyRecordV1,
} from './record';
import { listPartyRecords, updateParty } from './store';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Новый код приглашения: 8 символов Crockford base32. */
export function generateInviteCode(): string {
  return randomCrockford(INVITE_CODE_LENGTH);
}

export { normalizeInviteCode } from './invite-code';

/**
 * Ключ HMAC: явный env или доменная производная session secret. Env читается
 * при каждом вызове, поэтому тесты и смена ключа на старте процесса видны без
 * перезагрузки модуля.
 */
async function getInviteKey(): Promise<Buffer> {
  const configured = process.env.DCS_INVITE_KEY?.trim();
  if (configured) return Buffer.from(configured, 'base64');

  const sessionSecret = await getSessionSecret();
  return crypto
    .createHmac('sha256', sessionSecret)
    .update('party-invite:key')
    .digest();
}

/**
 * HMAC-хэш нормализованного кода. `secret` нужен тестам, чтобы проверить
 * стабильность ключа без чтения env.
 */
export async function hashInviteCode(
  code: string,
  secret?: string | Buffer,
): Promise<string> {
  const normalized = normalizeInviteCode(code);
  if (!normalized) throw new Error('Invalid invite code.');

  const key = secret ?? (await getInviteKey());
  return crypto
    .createHmac('sha256', key)
    .update(`party-invite:${normalized}`)
    .digest('hex');
}

function hashesEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, 'hex');
  const b = Buffer.from(right, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export interface InviteOptions {
  nowMs?: number;
  /** Срок жизни в днях: 1..30, по умолчанию 7. */
  days?: number;
  /** Максимум вступлений: 1..50, по умолчанию 50. */
  maxUses?: number;
}

async function createInviteRecord(
  options: InviteOptions,
): Promise<{ code: string; record: PartyInviteRecord }> {
  const nowMs = options.nowMs ?? Date.now();
  const days = options.days ?? PARTY_LIMITS.inviteDefaultDays;
  if (
    !Number.isInteger(days) ||
    days < 1 ||
    days > PARTY_LIMITS.inviteMaxDays
  ) {
    throw new Error('Unsupported invite lifetime.');
  }
  const maxUses = options.maxUses ?? PARTY_LIMITS.inviteMaxUses;
  if (
    !Number.isInteger(maxUses) ||
    maxUses < 1 ||
    maxUses > PARTY_LIMITS.inviteMaxUses
  ) {
    throw new Error('Unsupported invite use count.');
  }

  const code = generateInviteCode();
  return {
    code,
    record: {
      hash: await hashInviteCode(code),
      createdAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + days * DAY_MS).toISOString(),
      uses: 0,
      maxUses,
    },
  };
}

function inviteIsAlive(invite: PartyInviteRecord, nowMs: number): boolean {
  return invite.uses < invite.maxUses && Date.parse(invite.expiresAt) > nowMs;
}

export type IssueInviteOutcome =
  | { ok: true; code: string; expiresAt: string; maxUses: number }
  | {
      ok: false;
      status: 403 | 404;
      reason: 'not_found' | 'gm_required' | 'party_archived';
      error: string;
    };

/**
 * Перевыпустить код (старый умирает) или выдать первый. Код возвращается
 * ровно один раз: в `party.json` остаётся только HMAC.
 */
export async function issueInvite(
  partyId: string,
  actorUid: string,
  options: InviteOptions = {},
): Promise<IssueInviteOutcome> {
  const membership = await getPartyForMember(partyId, actorUid);
  if (!membership) {
    return {
      ok: false,
      status: 404,
      reason: 'not_found',
      error: 'Party not found.',
    };
  }
  if (!requireGm(membership.party, actorUid)) {
    return {
      ok: false,
      status: 403,
      reason: 'gm_required',
      error: 'Only the GM can issue an invite.',
    };
  }
  if (membership.party.archivedAt) {
    return {
      ok: false,
      status: 403,
      reason: 'party_archived',
      error: 'An archived party cannot be invited to.',
    };
  }

  const { code, record } = await createInviteRecord(options);
  const saved = await updateParty(
    partyId,
    (current) => ({ ...current, invite: record }),
    { nowMs: options.nowMs },
  );
  if (!saved) {
    return {
      ok: false,
      status: 404,
      reason: 'not_found',
      error: 'Party not found.',
    };
  }
  return {
    ok: true,
    code,
    expiresAt: record.expiresAt,
    maxUses: record.maxUses,
  };
}

export interface InviteStatus {
  active: boolean;
  createdAt?: string;
  expiresAt?: string;
  uses?: number;
  maxUses?: number;
}

/** Статус кода без самого кода; `active: false` — кода нет/истёк/исчерпан. */
export async function readInviteStatus(
  partyId: string,
  actorUid: string,
  options: { nowMs?: number } = {},
): Promise<InviteStatus | null> {
  const membership = await getPartyForMember(partyId, actorUid);
  if (!membership || !requireGm(membership.party, actorUid)) return null;

  const invite = membership.party.invite;
  if (!invite || !inviteIsAlive(invite, options.nowMs ?? Date.now())) {
    return { active: false };
  }
  return {
    active: true,
    createdAt: invite.createdAt,
    expiresAt: invite.expiresAt,
    uses: invite.uses,
    maxUses: invite.maxUses,
  };
}

export type RevokeInviteOutcome =
  | { ok: true; revoked: boolean }
  | {
      ok: false;
      status: 403 | 404;
      reason: 'not_found' | 'gm_required' | 'party_archived';
      error: string;
    };

/**
 * Отозвать код; `revoked` — код был и удалён. Доступ к партии не меняется.
 * Архивный стол read-only: отзыв — запись в `party.json`, поэтому код остаётся
 * до восстановления, как и выпуск нового.
 */
export async function revokeInvite(
  partyId: string,
  actorUid: string,
): Promise<RevokeInviteOutcome> {
  const membership = await getPartyForMember(partyId, actorUid);
  if (!membership) {
    return {
      ok: false,
      status: 404,
      reason: 'not_found',
      error: 'Party not found.',
    };
  }
  if (!requireGm(membership.party, actorUid)) {
    return {
      ok: false,
      status: 403,
      reason: 'gm_required',
      error: 'Only the GM can revoke the invite.',
    };
  }
  if (membership.party.archivedAt) {
    return {
      ok: false,
      status: 403,
      reason: 'party_archived',
      error: 'An archived party cannot change its invite.',
    };
  }
  if (!membership.party.invite) return { ok: true, revoked: false };

  const saved = await updateParty(partyId, (current) => ({
    ...current,
    invite: null,
  }));
  if (!saved) {
    return {
      ok: false,
      status: 404,
      reason: 'not_found',
      error: 'Party not found.',
    };
  }
  return { ok: true, revoked: true };
}

/**
 * Партия по коду приглашения. Ошибка/истечение/исчерпание не различаются
 * (`null`): клиент получает один `404` и не может перебирать состояния.
 */
export async function findPartyByInviteCode(
  code: string,
  options: { nowMs?: number } = {},
): Promise<PartyRecordV1 | null> {
  const normalized = normalizeInviteCode(code);
  if (!normalized) return null;
  const hash = await hashInviteCode(normalized);
  const nowMs = options.nowMs ?? Date.now();

  for (const party of await listPartyRecords()) {
    const invite = party.invite;
    if (!invite || !hashesEqual(invite.hash, hash)) continue;
    if (party.archivedAt || !inviteIsAlive(invite, nowMs)) return null;
    return party;
  }
  return null;
}

export type JoinPartyOutcome =
  | { ok: true; party: PartyRecordV1; alreadyMember: boolean }
  | {
      ok: false;
      status: 404 | 409;
      reason: 'not_found' | 'party_full' | 'quota_exceeded';
      error: string;
      limit?: 'members' | 'memberships';
    };

export interface JoinPartyInput {
  code: string;
  uid: string;
  displayName: string;
  nowMs?: number;
}

/**
 * Вступить по коду. Единственная мутация приглашения: идемпотентна для уже
 * участника (uses не растёт), под `withDataLock` — два одновременных
 * вступления не превысят maxUses и лимит участников.
 */
export async function joinPartyByCode(
  input: JoinPartyInput,
): Promise<JoinPartyOutcome> {
  return withDataLock(async () => {
    const party = await findPartyByInviteCode(input.code, {
      nowMs: input.nowMs,
    });
    if (!party || !party.invite) {
      return {
        ok: false,
        status: 404,
        reason: 'not_found',
        error: 'Invite not found.',
      };
    }

    const existing = party.members.find((member) => member.uid === input.uid);
    if (existing) return { ok: true, party, alreadyMember: true };

    if (party.members.length >= PARTY_LIMITS.membersPerParty) {
      return {
        ok: false,
        status: 409,
        reason: 'party_full',
        error: `A party holds at most ${PARTY_LIMITS.membersPerParty} members.`,
        limit: 'members',
      };
    }

    const memberships = (await listPartyRecords()).filter((item) =>
      item.members.some((member) => member.uid === input.uid),
    ).length;
    if (memberships >= PARTY_LIMITS.membershipsPerUser) {
      return {
        ok: false,
        status: 409,
        reason: 'quota_exceeded',
        error: `A user can join at most ${PARTY_LIMITS.membershipsPerUser} parties.`,
        limit: 'memberships',
      };
    }

    const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();
    const member: PartyMemberRecord = {
      id: newMemberId(),
      uid: input.uid,
      role: 'player',
      displayName: input.displayName.trim() || 'Player',
      joinedAt: nowIso,
    };
    const invite: PartyInviteRecord = {
      ...party.invite,
      uses: party.invite.uses + 1,
    };

    const saved = await updateParty(
      party.id,
      (current) => ({
        ...current,
        members: [...current.members, member],
        invite,
      }),
      { locked: true, nowMs: input.nowMs },
    );
    if (!saved) {
      return {
        ok: false,
        status: 404,
        reason: 'not_found',
        error: 'Invite not found.',
      };
    }
    return { ok: true, party: saved, alreadyMember: false };
  });
}
