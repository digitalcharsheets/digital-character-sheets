import { NextResponse } from 'next/server';

import { jsonError, unauthorized } from '@/lib/api/respond';
import { getSessionUid } from '@/lib/session';

import { getPartyForMember } from './access';
import { isPartyId } from './ids';
import type { PartyMemberRecord, PartyRecordV1 } from './record';
import { PartyStoreError } from './store';

/**
 * ─── LANDMARK: PARTY ROUTES ────────────────────────────────────────────────
 * Общая обвязка партийных роутов: сессия из cookie, проверка формата id и
 * членство. Нет членства — `404`, а не `403`: иначе чужой `partyId` подтвердил
 * бы существование стола (та же политика, что у листов).
 *
 * Отдельные ответы (`gm_required`, `storeError`) живут здесь, чтобы один и тот
 * же код не повторялся в шести роутах и не разъезжался по смыслу.
 */

export interface PartyRouteContext {
  uid: string;
  party: PartyRecordV1;
  member: PartyMemberRecord;
}

export async function withPartyContext(
  request: Request,
  params: Promise<{ id: string }>,
  handler: (context: PartyRouteContext) => Promise<Response>,
): Promise<Response> {
  const { id } = await params;
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();
  if (!isPartyId(id)) {
    return jsonError(400, 'Invalid party id.', 'invalid_id');
  }
  const membership = await getPartyForMember(id, uid);
  if (!membership) {
    return jsonError(404, 'Party not found.', 'not_found');
  }
  return handler({ uid, party: membership.party, member: membership.member });
}

export function gmRequired(): NextResponse {
  return jsonError(403, 'Only the GM can do this.', 'gm_required');
}

/** Отображение ошибок хранилища в коды API. */
export function storeErrorResponse(error: PartyStoreError): NextResponse {
  if (error.code === 'party_limit' || error.code === 'membership_limit') {
    return jsonError(409, error.message, 'quota_exceeded', undefined, {
      limit: error.code === 'party_limit' ? 'parties' : 'memberships',
    });
  }
  if (error.code === 'record_too_large') {
    return jsonError(413, error.message, 'payload_too_large');
  }
  return jsonError(400, error.message, 'invalid_payload');
}
