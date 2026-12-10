import { NextResponse } from 'next/server';

import { NO_STORE, unauthorized } from '@/lib/api/respond';
import {
  listTrashedParties,
  PARTY_TRASH_RETENTION_DAYS,
} from '@/lib/parties/trash';
import { getSessionUid } from '@/lib/session';

/**
 * ─── LANDMARK: GET /api/parties/trash ─────────────────────────────────────
 * Удалённые столы текущего владельца. Только свои записи: `ownerUid` из
 * `meta.json`. Просроченные не отдаём — их удалит `cleanupExpiredTrash`.
 */
export async function GET(request: Request) {
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();

  const parties = await listTrashedParties(uid);
  return NextResponse.json(
    {
      success: true,
      parties,
      retentionDays: PARTY_TRASH_RETENTION_DAYS,
    },
    { headers: NO_STORE },
  );
}
