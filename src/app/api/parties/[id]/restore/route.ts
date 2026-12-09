import { NextResponse } from 'next/server';

import { jsonError, NO_STORE } from '@/lib/api/respond';
import { withPartyContext } from '@/lib/parties/http';
import { restoreParty } from '@/lib/parties/manage';

/**
 * ─── LANDMARK: PARTY RESTORE (/api/parties/[id]/restore) ───────────────────
 * POST — вернуть стол из архива. Owner-only; снимает `archivedAt` и
 * `archivedBy`, после чего мутации снова разрешены. Это не восстановление из
 * корзины: удалённый каталог возвращает оператор, а не участник.
 * Возврат активного стола — `409 party_not_archived`.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async ({ uid, party }) => {
    const outcome = await restoreParty(party.id, uid);
    if (!outcome.ok) {
      return jsonError(outcome.status, outcome.error, outcome.reason);
    }
    return NextResponse.json(
      { success: true, party: outcome.party },
      { headers: NO_STORE },
    );
  });
}
