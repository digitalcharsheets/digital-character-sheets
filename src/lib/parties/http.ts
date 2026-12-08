import { NextResponse } from 'next/server';

import { jsonError, unauthorized } from '@/lib/api/respond';
import { parseIfMatchHeader } from '@/lib/character-conflict';
import { getSessionUid } from '@/lib/session';

import { getPartyForMember } from './access';
import { PartyDocsError } from './docs';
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

/** Ошибки документов: тот же конверт, что у остальных партийных роутов. */
export function docsErrorResponse(error: PartyDocsError): NextResponse {
  return jsonError(
    error.status,
    error.message,
    error.reason,
    undefined,
    error.extra,
  );
}

export type DocIfMatchResult =
  { ok: true; rev: number | 'any' } | { ok: false; response: NextResponse };

/**
 * `If-Match` для документа: `"7"` — конкретная версия, `*` — любая текущая.
 * Отсутствие заголовка — `428`, битый формат — `400`, как у листов.
 */
export function parseDocIfMatch(request: Request): DocIfMatchResult {
  const header = request.headers.get('if-match');
  if (header === null) {
    return {
      ok: false,
      response: jsonError(
        428,
        'If-Match is required for updating a document.',
        'if_match_required',
      ),
    };
  }
  const parsed = parseIfMatchHeader(header);
  if (!parsed) {
    return {
      ok: false,
      response: jsonError(400, 'Invalid If-Match header.', 'invalid_if_match'),
    };
  }
  return { ok: true, rev: 'any' in parsed ? 'any' : parsed.revs[0] };
}
