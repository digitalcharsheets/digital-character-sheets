import { NextResponse } from 'next/server';

import { tooManyRequests } from '@/lib/api/rate-limit';
import { jsonError, NO_STORE, unauthorized } from '@/lib/api/respond';
import { joinPartyByCode, normalizeInviteCode } from '@/lib/parties/invites';
import { readAuthJson } from '@/lib/security/payload';
import {
  getAuthRateLimiter,
  PARTY_JOIN_RATE_LIMIT,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { getSessionUid } from '@/lib/session';
import { readStoredUser } from '@/lib/user-schema';

/**
 * ─── LANDMARK: POST /api/parties/join ─────────────────────────────────────
 * Единственная мутация приглашения. Код приходит телом, а не из URL: он не
 * попадает в логи, историю браузера и Referer. `GET /join/<code>` (P2)
 * показывает подтверждение и ничего не меняет — клик по ссылке не вступает
 * в стол.
 *
 * Неверный, истёкший и исчерпанный код дают одинаковый `404 not_found`:
 * код нельзя использовать как оракул существования партии. Уже участник
 * получает идемпотентный `200` без повторного расхода `uses`.
 *
 * Лимитер — общий (IP+uid), 10 попыток в минуту; счётчик подбора кода не
 * обнуляется успехом, в отличие от пароля.
 */
export async function POST(request: Request) {
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();

  const stored = await readStoredUser(uid);
  if (!stored || stored.isBlocked) return unauthorized();

  const limiter = getAuthRateLimiter();
  const key = rateLimitKey('party-join', request, uid);
  const decision = limiter.check(key, PARTY_JOIN_RATE_LIMIT);
  if (!decision.allowed) return tooManyRequests(decision);

  const parsed = await readAuthJson(request);
  if (!parsed.ok) {
    return jsonError(parsed.status, parsed.error, parsed.reason);
  }

  const code = normalizeInviteCode(parsed.body.code);
  if (!code) {
    return jsonError(404, 'Invite not found.', 'not_found');
  }

  const outcome = await joinPartyByCode({
    code,
    uid,
    displayName: stored.displayName,
  });
  if (!outcome.ok) {
    return jsonError(outcome.status, outcome.error, outcome.reason, undefined, {
      ...(outcome.limit ? { limit: outcome.limit } : {}),
    });
  }

  return NextResponse.json(
    {
      success: true,
      partyId: outcome.party.id,
      alreadyMember: outcome.alreadyMember,
    },
    { headers: NO_STORE },
  );
}
