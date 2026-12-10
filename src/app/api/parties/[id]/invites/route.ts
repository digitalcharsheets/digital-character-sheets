import { NextResponse } from 'next/server';

import { tooManyRequests } from '@/lib/api/rate-limit';
import { jsonError, NO_STORE } from '@/lib/api/respond';
import { requireGm } from '@/lib/parties/access';
import { gmRequired, withPartyContext } from '@/lib/parties/http';
import { PARTY_LIMITS } from '@/lib/parties/limits';
import {
  createNamedInvite,
  listNamedInvites,
} from '@/lib/parties/named-invites';
import { readJsonObject } from '@/lib/security/payload';
import {
  getAuthRateLimiter,
  PARTY_INVITE_RATE_LIMIT,
  rateLimitKey,
} from '@/lib/security/rate-limit';

/**
 * ─── LANDMARK: /api/parties/[id]/invites ─────────────────────────────────
 * Именные одноразовые приглашения: список со статусами и выпуск. Код
 * возвращается только в ответе на выпуск; в списке его нет. Всё — только
 * мастеру: игрок получает `403 gm_required`. Архивный стол не приглашает.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async ({ uid, party }) => {
    if (!requireGm(party, uid)) return gmRequired();
    const invites = await listNamedInvites(party.id);
    return NextResponse.json(
      {
        success: true,
        invites,
        limit: PARTY_LIMITS.namedInvitesPerParty,
      },
      { headers: NO_STORE },
    );
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async ({ uid, party }) => {
    if (!requireGm(party, uid)) return gmRequired();
    if (party.archivedAt) {
      return jsonError(
        403,
        'An archived party cannot be invited to.',
        'party_archived',
      );
    }

    const limiter = getAuthRateLimiter();
    const decision = limiter.check(
      rateLimitKey('party-invite', request, uid),
      PARTY_INVITE_RATE_LIMIT,
    );
    if (!decision.allowed) return tooManyRequests(decision);

    const parsed = await readJsonObject(request, 16 * 1024, {
      allowEmpty: false,
    });
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error, parsed.reason);
    }

    const { label, days, maxUses } = parsed.body;
    if (typeof label !== 'string') {
      return jsonError(400, 'label is required.', 'invalid_label');
    }
    if (
      days !== undefined &&
      (typeof days !== 'number' || !Number.isInteger(days))
    ) {
      return jsonError(
        400,
        `days must be an integer from 1 to ${PARTY_LIMITS.inviteMaxDays}.`,
        'invalid_lifetime',
      );
    }
    if (
      maxUses !== undefined &&
      (typeof maxUses !== 'number' || !Number.isInteger(maxUses))
    ) {
      return jsonError(
        400,
        `maxUses must be an integer from 1 to ${PARTY_LIMITS.inviteMaxUses}.`,
        'invalid_max_uses',
      );
    }

    const outcome = await createNamedInvite({
      partyId: party.id,
      label,
      days: typeof days === 'number' ? days : undefined,
      maxUses: typeof maxUses === 'number' ? maxUses : undefined,
    });
    if (!outcome.ok) {
      return jsonError(outcome.status, outcome.error, outcome.reason);
    }
    const body = { success: true, invite: outcome.invite, code: outcome.code };
    return NextResponse.json(body, { status: 201, headers: NO_STORE });
  });
}
