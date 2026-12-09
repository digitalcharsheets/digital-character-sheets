import { NextResponse } from 'next/server';

import { jsonError, NO_STORE } from '@/lib/api/respond';
import { withPartyContext } from '@/lib/parties/http';
import { archiveParty } from '@/lib/parties/manage';

/**
 * ─── LANDMARK: PARTY ARCHIVE (/api/parties/[id]/archive) ───────────────────
 * POST — убрать стол в архив. Owner-only: метка остаётся в `party.json`,
 * каталог никуда не уезжает (корзина — отдельный DELETE), поэтому участники
 * продолжают читать стол, а мутации получают `403 party_archived`.
 * Повторный архив — `409 party_already_archived`, чтобы два окна не
 * расходились в состоянии.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async ({ uid, party }) => {
    const outcome = await archiveParty(party.id, uid);
    if (!outcome.ok) {
      return jsonError(outcome.status, outcome.error, outcome.reason);
    }
    return NextResponse.json(
      { success: true, party: outcome.party },
      { headers: NO_STORE },
    );
  });
}
