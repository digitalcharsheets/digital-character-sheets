import { replaceGmNpcGrants } from '@/lib/parties/grants';
import { handleReplaceGrants } from '@/lib/parties/http';
import { toGrantView } from '@/lib/parties/views';

/**
 * ─── LANDMARK: PUT /api/parties/[id]/npcs ────────────────────────────────
 * Мастер заменяет свои NPC-листы полным списком. Это отдельная коллекция
 * `kind: 'npc'`: гранты игроков не затрагиваются.
 *
 * `visibleToPlayers` управляет тем, видят ли NPC игроки; скрытый NPC остаётся
 * в ростере мастера. Контракт `If-Match`/`409` — общий с `/grants`.
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleReplaceGrants(request, params, {
    replace: ({ uid, party }, body, rev) =>
      replaceGmNpcGrants({
        partyId: party.id,
        actorUid: uid,
        npcs: body.npcs,
        expectedGrantsRev: rev,
      }),
    select: (party, member) =>
      party.grants
        .filter((grant) => grant.memberId === member.id && grant.kind === 'npc')
        .map(toGrantView),
  });
}
