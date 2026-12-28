import { NextResponse } from 'next/server';

import { jsonError, NO_STORE } from '@/lib/api/respond';
import {
  buildPartyDetail,
  conditionalJsonResponse,
  deleteParty,
  MAX_PARTY_BODY_BYTES,
  partyDetailInputSignature,
  updatePartyDetails,
  withPartyContext,
} from '@/lib/parties';
import { readJsonObject } from '@/lib/security/payload';
import { parseIfMatch } from '@/lib/storage/shared';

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
    const signature = await partyDetailInputSignature(party, member, uid);
    return conditionalJsonResponse(request, {
      scope: `party-detail:${party.id}:${member.id}`,
      signature,
      build: async () => ({
        success: true,
        ...(await buildPartyDetail(party, member, uid)),
      }),
    });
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
      const parsedRev = parseIfMatch(ifMatch);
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
