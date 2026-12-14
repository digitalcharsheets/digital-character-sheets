import { isMemberId, readRevisionField } from '@/lib/storage/shared';

import { getPartyForMember, requireGm } from './access';
import type { PartyRecordV1 } from './record';
import { updateParty } from './store';

/**
 * ─── LANDMARK: PARTY MEMBERSHIP ───────────────────────────────────────────
 * Выход игрока и удаление участника мастером. Меняется только членство и
 * гранты этого участника; листы остаются у владельца — стол не удаляет
 * персонажа, а перестаёт его видеть.
 *
 * Архивный стол: read-only относится к контенту (заметки, раздатки, журнал),
 * а не к членству. Игрок должен иметь возможность уйти из архивной кампании,
 * а мастер — убрать участника; правило зафиксировано тестом.
 *
 * Роль и владелец не меняются: gm убирать нельзя (в том числе себя), поэтому
 * стол никогда не остаётся без мастера.
 */

export type MembershipFailureReason =
  | 'not_found'
  | 'gm_required'
  | 'owner_cannot_leave'
  | 'member_not_found'
  | 'cannot_remove_gm';

export type MembershipOutcome =
  | { ok: true; party: PartyRecordV1 }
  | {
      ok: false;
      status: 403 | 404;
      reason: MembershipFailureReason;
      error: string;
    };

function failure(
  status: 403 | 404,
  reason: MembershipFailureReason,
  error: string,
): MembershipOutcome {
  return { ok: false, status, reason, error };
}

function baseWithout(current: PartyRecordV1, memberId: string): PartyRecordV1 {
  const grants = current.grants.filter((grant) => grant.memberId !== memberId);
  return {
    ...current,
    members: current.members.filter((member) => member.id !== memberId),
    grants,
    // Гранты изменились вместе с составом: клиенту нужен новый `grantsRev`.
    grantsRev: readRevisionField(current, 'grantsRev') + 1,
  };
}

/** Игрок покидает стол. Владелец-gm уйти не может: кому-то стол нужен. */
export async function leaveParty(
  partyId: string,
  actorUid: string,
): Promise<MembershipOutcome> {
  const membership = await getPartyForMember(partyId, actorUid);
  if (!membership) {
    return failure(404, 'not_found', 'Party not found.');
  }
  if (membership.member.role === 'gm') {
    return failure(
      403,
      'owner_cannot_leave',
      'The GM cannot leave their own party.',
    );
  }

  const saved = await updateParty(partyId, (current) =>
    baseWithout(current, membership.member.id),
  );
  if (!saved) return failure(404, 'not_found', 'Party not found.');
  return { ok: true, party: saved };
}

/** Мастер убирает участника. Себя и другого gm — нельзя. */
export async function removePartyMember(
  partyId: string,
  actorUid: string,
  memberId: string,
): Promise<MembershipOutcome> {
  if (!isMemberId(memberId)) {
    return failure(404, 'member_not_found', 'Member not found.');
  }
  const membership = await getPartyForMember(partyId, actorUid);
  if (!membership) {
    return failure(404, 'not_found', 'Party not found.');
  }
  if (!requireGm(membership.party, actorUid)) {
    return failure(403, 'gm_required', 'Only the GM can remove a member.');
  }

  const target = membership.party.members.find(
    (member) => member.id === memberId,
  );
  if (!target) {
    return failure(404, 'member_not_found', 'Member not found.');
  }
  if (target.role === 'gm') {
    return failure(403, 'cannot_remove_gm', 'The GM cannot be removed.');
  }

  const saved = await updateParty(partyId, (current) =>
    baseWithout(current, memberId),
  );
  if (!saved) return failure(404, 'not_found', 'Party not found.');
  return { ok: true, party: saved };
}
