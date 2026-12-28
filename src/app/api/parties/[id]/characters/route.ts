import {
  buildPartyRoster,
  conditionalJsonResponse,
  partyRosterInputSignature,
  withPartyContext,
} from '@/lib/parties';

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
    const signature = await partyRosterInputSignature(party, member, uid);
    return conditionalJsonResponse(request, {
      scope: `party-roster:${party.id}:${member.id}`,
      signature,
      build: async () => ({
        success: true,
        ...(await buildPartyRoster(party, member, uid)),
      }),
    });
  });
}
