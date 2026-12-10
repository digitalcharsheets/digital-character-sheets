import { NextResponse } from 'next/server';

import { jsonError, NO_STORE, unauthorized } from '@/lib/api/respond';
import { restoreTrashedParty } from '@/lib/parties/trash';
import { getSessionUid } from '@/lib/session';

/**
 * ─── LANDMARK: POST /api/parties/trash/[id]/restore ───────────────────────
 * Владелец возвращает свой удалённый стол из корзины. `409 party_exists` —
 * такой id уже занят активным столом; `404` — запись не принадлежит
 * вызывающему, просрочена или её нет.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();

  const { id } = await params;
  const outcome = await restoreTrashedParty(id, uid);
  if (!outcome.ok) {
    return jsonError(outcome.status, outcome.error, outcome.reason);
  }
  return NextResponse.json(
    { success: true, party: outcome.party },
    { headers: NO_STORE },
  );
}
