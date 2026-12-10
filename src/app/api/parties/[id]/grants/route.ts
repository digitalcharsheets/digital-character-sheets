import { replaceMemberGrants } from '@/lib/parties/grants';
import { handleReplaceGrants } from '@/lib/parties/http';
import { toGrantView } from '@/lib/parties/views';

/**
 * ─── LANDMARK: PUT /api/parties/[id]/grants ────────────────────────────────
 * Игрок заменяет свои PC-гранты полным списком. `If-Match: <grantsRev>`
 * обязателен (`428` без него): два окна не должны затирать права друг друга.
 * Конфликт — `409 grants_conflict` с текущим `grantsRev`; ничего не записано.
 *
 * `*` — «любая существующая версия», как у листов. Тело проверяет
 * `replaceMemberGrants`: владение листом, совпадение редакции, лимит 10
 * активных грантов на лист и один активный на участника.
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleReplaceGrants(request, params, {
    replace: ({ uid, party }, body, rev) =>
      replaceMemberGrants({
        partyId: party.id,
        actorUid: uid,
        grants: body.grants,
        expectedGrantsRev: rev,
      }),
    select: (party, member) =>
      party.grants
        .filter((grant) => grant.memberId === member.id)
        .map(toGrantView),
  });
}
