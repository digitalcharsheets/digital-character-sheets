import { entityTag, respondWithEntityTag } from '@/lib/api/etag';
import { withPartyContext } from '@/lib/parties/http';
import { buildPartyRoster } from '@/lib/parties/roster';

/**
 * ─── LANDMARK: GET /api/parties/[id]/characters ───────────────────────────
 * Ростер стола: визитки без полных листов. Мастер видит все гранты, игрок —
 * свои и NPC с `visibleToPlayers`; состав отдаётся только при
 * `playersSeeRoster` (себя игрок видит всегда). uid в ответ не входит.
 *
 * `available: false` — лист удалён/архивирован или владелец заблокирован;
 * карточка остаётся, чтобы мастер видел причину, а не пропажу.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async ({ uid, party, member }) => {
    const roster = await buildPartyRoster(party, member, uid);
    const body = JSON.stringify({ success: true, ...roster });
    return respondWithEntityTag(
      request,
      body,
      entityTag(body),
      'private, no-cache',
    );
  });
}
