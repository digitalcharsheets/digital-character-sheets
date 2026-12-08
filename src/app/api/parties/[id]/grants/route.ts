import { NextResponse } from 'next/server';

import { jsonError, NO_STORE } from '@/lib/api/respond';
import { parseIfMatchHeader } from '@/lib/character-conflict';
import { replaceMemberGrants } from '@/lib/parties/grants';
import { withPartyContext } from '@/lib/parties/http';
import { MAX_PARTY_BODY_BYTES } from '@/lib/parties/limits';
import { toGrantView } from '@/lib/parties/views';
import { readJsonObject } from '@/lib/security/payload';

/**
 * ─── LANDMARK: PUT /api/parties/[id]/grants ───────────────────────────────
 * Игрок заменяет свои гранты полным списком. `If-Match: <grantsRev>` обязателен
 * (`428` без него): два окна не должны затирать права друг друга. Конфликт —
 * `409 grants_conflict` с текущим `grantsRev`; ничего не записано.
 *
 * `*` — «любая существующая версия», как у листов. Тело проверяет
 * `replaceMemberGrants`: владение листом, совпадение редакции, лимит 10
 * активных грантов на лист и один активный на участника.
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async ({ uid, party, member }) => {
    const ifMatch = request.headers.get('if-match');
    if (ifMatch === null) {
      return jsonError(
        428,
        'If-Match is required for replacing grants.',
        'if_match_required',
      );
    }
    const parsedIfMatch = parseIfMatchHeader(ifMatch);
    if (!parsedIfMatch) {
      return jsonError(400, 'Invalid If-Match header.', 'invalid_if_match');
    }
    const expectedGrantsRev =
      'any' in parsedIfMatch
        ? ('any' as const)
        : parsedIfMatch.revs.includes(party.grantsRev)
          ? party.grantsRev
          : parsedIfMatch.revs[0];

    const parsed = await readJsonObject(request, MAX_PARTY_BODY_BYTES);
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error, parsed.reason);
    }

    const outcome = await replaceMemberGrants({
      partyId: party.id,
      actorUid: uid,
      grants: parsed.body.grants,
      expectedGrantsRev,
    });
    if (!outcome.ok) {
      return jsonError(
        outcome.status,
        outcome.error,
        outcome.reason,
        undefined,
        outcome.grantsRev === undefined
          ? undefined
          : { grantsRev: outcome.grantsRev },
      );
    }

    const ownGrants = outcome.party.grants
      .filter((grant) => grant.memberId === member.id)
      .map(toGrantView);
    return NextResponse.json(
      {
        success: true,
        grantsRev: outcome.grantsRev,
        grants: ownGrants,
      },
      { headers: NO_STORE },
    );
  });
}
