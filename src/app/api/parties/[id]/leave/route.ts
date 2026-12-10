import { NextResponse } from 'next/server';

import { jsonError, NO_STORE } from '@/lib/api/respond';
import { withPartyContext } from '@/lib/parties/http';
import { leaveParty } from '@/lib/parties/membership';

/**
 * ─── LANDMARK: /api/parties/[id]/leave ───────────────────────────────────
 * Игрок покидает стол. Членство и гранты этого участника снимаются, листы
 * остаются у владельца. Владелец-gm уйти не может (`403 owner_cannot_leave`):
 * у стола должен быть мастер. Архивный стол не мешает выходу — read-only
 * относится к контенту, а не к членству.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async ({ uid, party }) => {
    const outcome = await leaveParty(party.id, uid);
    if (!outcome.ok) {
      return jsonError(outcome.status, outcome.error, outcome.reason);
    }
    return NextResponse.json({ success: true }, { headers: NO_STORE });
  });
}
