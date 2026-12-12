import { NextResponse } from 'next/server';

import { entityTag, respondWithEntityTag } from '@/lib/api/etag';
import { jsonError, NO_STORE } from '@/lib/api/respond';
import { parseIfMatchHeader } from '@/lib/character-conflict';
import { withPartyContext } from '@/lib/parties/http';
import { MAX_PARTY_BODY_BYTES } from '@/lib/parties/limits';
import { deleteParty, updatePartyDetails } from '@/lib/parties/manage';
import { buildPartyDetail } from '@/lib/parties/views';
import { readJsonObject } from '@/lib/security/payload';

/**
 * ─── LANDMARK: /api/parties/[id] ──────────────────────────────────────────
 * Карточка стола, правка карточки и удаление. Членство проверяет
 * `withPartyContext` (нет членства — 404); правка и удаление дополнительно
 * требуют владельца-gm. Ответ GET — `PartyView` + состав + гранты по матрице:
 * игрок не видит чужие гранты, состав скрывается при `playersSeeRoster=false`.
 *
 * PATCH не меняет `systemId` (400 `system_immutable`) и не трогает гранты
 * (для них отдельный `PUT /grants` с `If-Match`).
 *
 * DELETE уводит каталог в `.trash/parties` на 14 дней; восстановление —
 * операторское (P3). После удаления стол не виден никому из участников.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async ({ uid, party, member }) => {
    const detail = await buildPartyDetail(party, member, uid);
    const body = JSON.stringify({ success: true, ...detail });
    return respondWithEntityTag(
      request,
      body,
      entityTag(body),
      'private, no-cache',
    );
  });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async ({ uid, party }) => {
    const parsed = await readJsonObject(request, MAX_PARTY_BODY_BYTES);
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error, parsed.reason);
    }

    // Необязательный `If-Match`: клиент, показавший карточку, присылает
    // `rev` и не перезаписывает чужое переименование. Без заголовка правка
    // остаётся совместимой со старыми клиентами.
    const ifMatch = request.headers.get('if-match');
    let expectedRev: number | undefined;
    if (ifMatch !== null) {
      const parsedRev = parseIfMatchHeader(ifMatch);
      if (!parsedRev) {
        return jsonError(400, 'Invalid If-Match header.', 'invalid_if_match');
      }
      if (!('any' in parsedRev)) expectedRev = parsedRev.revs[0];
    }

    const outcome = await updatePartyDetails(
      party.id,
      uid,
      parsed.body,
      expectedRev === undefined ? {} : { expectedRev },
    );
    if (!outcome.ok) {
      return jsonError(outcome.status, outcome.error, outcome.reason);
    }
    return NextResponse.json(
      { success: true, party: outcome.party },
      { headers: NO_STORE },
    );
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async ({ uid, party }) => {
    const outcome = await deleteParty(party.id, uid);
    if (!outcome.ok) {
      return jsonError(outcome.status, outcome.error, outcome.reason);
    }
    return NextResponse.json(
      {
        success: true,
        deletedAt: outcome.deletedAt,
        restoreDays: 14,
      },
      { headers: NO_STORE },
    );
  });
}
