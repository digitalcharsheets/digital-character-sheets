import { NextResponse } from 'next/server';

import { NO_STORE } from '@/lib/api/respond';
import { listPlayerVisibleScenes, withPartyContext } from '@/lib/parties';

/**
 * ─── LANDMARK: /api/parties/[id]/scenes/visible ──────────────────────────
 * Сцены, которые мастер открыл игрокам (флаг `visibleToPlayers`). Отдельный
 * роут, а не GM-список: игрок получает витрину без скрытых токенов — счётчики
 * считаются только по видимым объектам, а `activeSceneId` приходит лишь тогда,
 * когда открыта именно активная сцена. Любой участник стола может читать
 * список.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async ({ party }) => {
    const list = await listPlayerVisibleScenes(party);
    return NextResponse.json({ success: true, ...list }, { headers: NO_STORE });
  });
}
