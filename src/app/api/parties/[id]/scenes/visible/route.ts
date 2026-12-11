import { NextResponse } from 'next/server';

import { NO_STORE } from '@/lib/api/respond';
import { withPartyContext } from '@/lib/parties/http';
import { listPlayerVisibleScenes } from '@/lib/parties/scenes';

/**
 * ─── LANDMARK: /api/parties/[id]/scenes/visible ──────────────────────────
 * Сцены, которые мастер открыл игрокам (флаг `visibleToPlayers`). Отдельный
 * роут, а не GM-список: игрок не должен получать счётчики скрытых токенов
 * или тела неоткрытых сцен. Любой участник стола может читать список.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async ({ party }) => {
    const scenes = await listPlayerVisibleScenes(party);
    return NextResponse.json({ success: true, scenes }, { headers: NO_STORE });
  });
}
