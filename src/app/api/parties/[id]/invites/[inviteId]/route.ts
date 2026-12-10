import { NextResponse } from 'next/server';

import { tooManyRequests } from '@/lib/api/rate-limit';
import { jsonError, NO_STORE } from '@/lib/api/respond';
import { requireGm } from '@/lib/parties/access';
import { gmRequired, withPartyContext } from '@/lib/parties/http';
import { revokeNamedInvite } from '@/lib/parties/named-invites';
import {
  getAuthRateLimiter,
  PARTY_INVITE_RATE_LIMIT,
  rateLimitKey,
} from '@/lib/security/rate-limit';

/**
 * ─── LANDMARK: /api/parties/[id]/invites/[inviteId] ──────────────────────
 * Отзыв именного приглашения. Отзыв не меняет членство: уже вступивший
 * участник остаётся, а повторный вход по коду становится `404`.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string; inviteId: string }> },
) {
  return withPartyContext(request, params, async ({ uid, party }) => {
    if (!requireGm(party, uid)) return gmRequired();
    if (party.archivedAt) {
      return jsonError(
        403,
        'An archived party cannot change its invites.',
        'party_archived',
      );
    }

    const limiter = getAuthRateLimiter();
    const decision = limiter.check(
      rateLimitKey('party-invite', request, uid),
      PARTY_INVITE_RATE_LIMIT,
    );
    if (!decision.allowed) return tooManyRequests(decision);

    const { inviteId } = await params;
    const outcome = await revokeNamedInvite(party.id, inviteId);
    if (!outcome.ok) {
      return jsonError(400, 'Invalid invite id.', 'invalid_id');
    }
    return NextResponse.json(
      { success: true, revoked: outcome.revoked },
      { headers: NO_STORE },
    );
  });
}
