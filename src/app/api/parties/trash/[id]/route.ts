import { NextResponse } from 'next/server';

import { jsonError, NO_STORE, unauthorized } from '@/lib/api/respond';
import { purgeTrashedParty } from '@/lib/parties';
import { getSessionUid } from '@/lib/session';

/**
 * ─── LANDMARK: PURGE PARTY TRASH ENTRY (/api/parties/trash/[id]) ────────────
 * Окончательное удаление одного стола из корзины, не дожидаясь срока.
 * Запись ищется только среди корзин текущего пользователя: чужая или уже
 * очищенная отвечает 404.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();

  const { id } = await params;
  const removed = await purgeTrashedParty(id, uid);
  if (!removed) {
    return jsonError(404, 'Party not found in trash.', 'not_found');
  }
  return NextResponse.json(
    { success: true, removed: true },
    { headers: NO_STORE },
  );
}
