import { NextResponse } from 'next/server';

import { jsonError, NO_STORE } from '@/lib/api/respond';
import { withPartyContext } from '@/lib/parties/http';
import { isMemberId } from '@/lib/parties/ids';
import { readPartyCharacter } from '@/lib/parties/party-character';
import { isSafeId } from '@/lib/security/paths';

/**
 * ─── LANDMARK: GET /api/parties/[id]/characters/[memberId]/[characterId] ──
 * Read-only лист по гранту. Матрица `canReadCharacter` решает, кто кого
 * видит; `mode: 'summary'` отвечает `403 summary_only`; закрытые разделы
 * вырезает `sanitizeCharacterForShare` по `permissions` гранта. `userId`,
 * `__*` и uid владельца не уходят.
 *
 * Только GET: запись в чужой лист остаётся за его владельцем (P2 добавит
 * режим стола, но не расширит права этого endpoint).
 */
export async function GET(
  request: Request,
  {
    params,
  }: {
    params: Promise<{ id: string; memberId: string; characterId: string }>;
  },
) {
  return withPartyContext(request, params, async ({ uid, party }) => {
    const { memberId, characterId } = await params;
    if (!isMemberId(memberId) || !isSafeId(characterId)) {
      return jsonError(400, 'Invalid member or character id.', 'invalid_id');
    }

    const outcome = await readPartyCharacter(party, uid, memberId, characterId);
    if (!outcome.ok) {
      return jsonError(outcome.status, outcome.error, outcome.reason);
    }
    return NextResponse.json(
      {
        success: true,
        character: outcome.character,
        mode: outcome.mode,
        permissions: outcome.permissions,
      },
      { headers: NO_STORE },
    );
  });
}
