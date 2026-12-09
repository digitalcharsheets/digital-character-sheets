import { NextResponse } from 'next/server';

import { tooManyRequests } from '@/lib/api/rate-limit';
import { jsonError, NO_STORE } from '@/lib/api/respond';
import { requireGm } from '@/lib/parties/access';
import { gmRequired, withPartyContext } from '@/lib/parties/http';
import {
  issueInvite,
  readInviteStatus,
  revokeInvite,
} from '@/lib/parties/invites';
import { PARTY_LIMITS } from '@/lib/parties/limits';
import { readJsonObject } from '@/lib/security/payload';
import {
  getAuthRateLimiter,
  PARTY_INVITE_RATE_LIMIT,
  rateLimitKey,
} from '@/lib/security/rate-limit';

/**
 * ─── LANDMARK: /api/parties/[id]/invite ───────────────────────────────────
 * Управление кодом приглашения: перевыпуск (код показывается один раз),
 * статус без кода и отзыв. Всё — только мастер; игрок получает 403
 * `gm_required`. Перевыпуск убивает старый код, отзыв не меняет членство.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async ({ uid, party }) => {
    if (!requireGm(party, uid)) return gmRequired();

    const limiter = getAuthRateLimiter();
    const decision = limiter.check(
      rateLimitKey('party-invite', request, uid),
      PARTY_INVITE_RATE_LIMIT,
    );
    if (!decision.allowed) return tooManyRequests(decision);

    const parsed = await readJsonObject(request, 16 * 1024, {
      allowEmpty: true,
    });
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error, parsed.reason);
    }

    const days = parsed.body.days;
    if (
      days !== undefined &&
      (typeof days !== 'number' ||
        !Number.isInteger(days) ||
        days < 1 ||
        days > PARTY_LIMITS.inviteMaxDays)
    ) {
      return jsonError(
        400,
        `days must be an integer from 1 to ${PARTY_LIMITS.inviteMaxDays}.`,
        'invalid_lifetime',
      );
    }
    const maxUses = parsed.body.maxUses;
    if (
      maxUses !== undefined &&
      (typeof maxUses !== 'number' ||
        !Number.isInteger(maxUses) ||
        maxUses < 1 ||
        maxUses > PARTY_LIMITS.inviteMaxUses)
    ) {
      return jsonError(
        400,
        `maxUses must be an integer from 1 to ${PARTY_LIMITS.inviteMaxUses}.`,
        'invalid_max_uses',
      );
    }

    const outcome = await issueInvite(party.id, uid, {
      ...(days === undefined ? {} : { days }),
      ...(maxUses === undefined ? {} : { maxUses }),
    });
    if (!outcome.ok) {
      return jsonError(outcome.status, outcome.error, outcome.reason);
    }
    return NextResponse.json(
      {
        success: true,
        code: outcome.code,
        expiresAt: outcome.expiresAt,
        maxUses: outcome.maxUses,
      },
      { headers: NO_STORE },
    );
  });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async ({ uid, party }) => {
    if (!requireGm(party, uid)) return gmRequired();
    const status = await readInviteStatus(party.id, uid);
    return NextResponse.json(
      { success: true, ...(status ?? { active: false }) },
      { headers: NO_STORE },
    );
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async ({ uid, party }) => {
    if (!requireGm(party, uid)) return gmRequired();
    const outcome = await revokeInvite(party.id, uid);
    if (!outcome.ok) {
      return jsonError(outcome.status, outcome.error, outcome.reason);
    }
    return NextResponse.json(
      { success: true, revoked: outcome.revoked },
      { headers: NO_STORE },
    );
  });
}
