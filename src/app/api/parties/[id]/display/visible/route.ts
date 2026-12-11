import { NextResponse } from 'next/server';

import { NO_STORE } from '@/lib/api/respond';
import { getMemberDisplayLink } from '@/lib/parties/display';
import { withPartyContext } from '@/lib/parties/http';

/**
 * ─── LANDMARK: /api/parties/[id]/display/visible ─────────────────────────
 * Ссылка на ТВ глазами участника стола: нужна вкладке «Сцены» игрока, чтобы
 * открыть общий экран, пока мастер его не отозвал. Это не управление ссылкой:
 * выпуск/перевыпуск/отзыв остаются GM-only; игрок получает только путь.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async ({ party }) => {
    const display = await getMemberDisplayLink(party);
    return NextResponse.json({ success: true, display }, { headers: NO_STORE });
  });
}
