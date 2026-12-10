import { NextResponse } from 'next/server';

import { jsonError, NO_STORE } from '@/lib/api/respond';
import { withPartyContext } from '@/lib/parties/http';
import { removePartyMember } from '@/lib/parties/membership';

/**
 * ─── LANDMARK: /api/parties/[id]/members/[memberId] ──────────────────────
 * Мастер убирает участника: членство и его гранты снимаются, листы остаются
 * у владельца. Себя и gm убрать нельзя (`403 cannot_remove_gm`), чужой
 * участник — `404`, игрок без роли gm — `403 gm_required`.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string; memberId: string }> },
) {
  return withPartyContext(request, params, async ({ uid, party }) => {
    const { memberId } = await params;
    const outcome = await removePartyMember(party.id, uid, memberId);
    if (!outcome.ok) {
      return jsonError(outcome.status, outcome.error, outcome.reason);
    }
    return NextResponse.json({ success: true }, { headers: NO_STORE });
  });
}
