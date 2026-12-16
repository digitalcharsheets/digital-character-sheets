import { NextResponse } from 'next/server';

import { NO_STORE, unauthorized } from '@/lib/api/respond';
import { trashArchivedParties } from '@/lib/parties';
import { getSessionUid } from '@/lib/session';

/**
 * ─── LANDMARK: PARTY ARCHIVE CLEAR (/api/parties/archive) ───────────────────
 * Очистка архива владельца: его архивные столы переезжают в корзину на общий
 * срок, а не удаляются сразу. Чужие и активные столы остаются на месте:
 * вкладка «Столы» показывает и столы, где человек только игрок, но
 * распоряжаться ими нельзя.
 */
export async function DELETE(request: Request) {
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();

  const removed = await trashArchivedParties(uid);
  return NextResponse.json({ success: true, removed }, { headers: NO_STORE });
}
