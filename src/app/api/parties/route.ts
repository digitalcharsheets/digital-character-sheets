import { NextResponse } from 'next/server';

import { entityTag, respondWithEntityTag } from '@/lib/api/etag';
import { tooManyRequests } from '@/lib/api/rate-limit';
import { jsonError, NO_STORE, unauthorized } from '@/lib/api/respond';
import {
  requireModuleAccess,
  resolveRequestedSystemId,
} from '@/lib/module-access';
import { storeErrorResponse } from '@/lib/parties/http';
import { issueInvite } from '@/lib/parties/invites';
import { MAX_PARTY_BODY_BYTES } from '@/lib/parties/limits';
import { PartyValidationError, type PartyRecordV1 } from '@/lib/parties/record';
import { createParty, PartyStoreError } from '@/lib/parties/store';
import { listPartyViewsForUser, toPartyView } from '@/lib/parties/views';
import { readJsonObject } from '@/lib/security/payload';
import {
  getAuthRateLimiter,
  PARTY_CREATE_RATE_LIMIT,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { getSessionUid } from '@/lib/session';
import { readStoredUser } from '@/lib/user-schema';

/**
 * ─── LANDMARK: /api/parties ───────────────────────────────────────────────
 * Список «мои столы» и создание. Активные и архивные разделены параметром:
 * по умолчанию только активные (`?archived=1` — архив). uid наружу не уходит,
 * `PartyView` содержит роль спрашивающего и счётчики.
 *
 * Создание проверяет редакцию через `requireModuleAccess` (отключённый или
 * скрытый плагин нельзя выбрать) и сразу выдаёт инвайт — код возвращается
 * один раз, на диске остаётся HMAC. Лимиты партий и членств — в хранилище,
 * здесь только отображение в `409 quota_exceeded`.
 */
export async function GET(request: Request) {
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();

  const archived = new URL(request.url).searchParams.get('archived') === '1';
  const parties = await listPartyViewsForUser(uid, { archived });
  const body = JSON.stringify({ success: true, parties });
  return respondWithEntityTag(
    request,
    body,
    entityTag(body),
    'private, no-cache',
  );
}

export async function POST(request: Request) {
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();

  const limiter = getAuthRateLimiter();
  const decision = limiter.check(
    rateLimitKey('party-create', request, uid),
    PARTY_CREATE_RATE_LIMIT,
  );
  if (!decision.allowed) return tooManyRequests(decision);

  const parsed = await readJsonObject(request, MAX_PARTY_BODY_BYTES);
  if (!parsed.ok) {
    return jsonError(parsed.status, parsed.error, parsed.reason);
  }
  const body = parsed.body;

  const access = await requireModuleAccess(
    request,
    resolveRequestedSystemId(body),
  );
  if (!access.ok) {
    return jsonError(access.status, access.error, access.reason);
  }

  const stored = await readStoredUser(uid);
  if (!stored || stored.isBlocked) return unauthorized();

  let party: PartyRecordV1;
  try {
    party = await createParty({
      name: body.name as string,
      description: body.description as string | undefined,
      systemId: access.systemId,
      ownerUid: uid,
      ownerDisplayName: stored.displayName,
      settings: body.settings,
    });
  } catch (error) {
    if (error instanceof PartyValidationError) {
      return jsonError(400, error.message, error.code);
    }
    if (error instanceof PartyStoreError) {
      return storeErrorResponse(error);
    }
    throw error;
  }

  const invite = await issueInvite(party.id, uid);
  return NextResponse.json(
    {
      success: true,
      party: await toPartyView(party, party.members[0]),
      invite: invite.ok
        ? {
            code: invite.code,
            expiresAt: invite.expiresAt,
            maxUses: invite.maxUses,
          }
        : null,
    },
    { status: 201, headers: NO_STORE },
  );
}
