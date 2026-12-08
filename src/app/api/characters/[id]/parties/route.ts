import { entityTag, respondWithEntityTag } from '@/lib/api/etag';
import { characterNotFound, withOwner } from '@/lib/api/respond';
import { listPartiesForCharacter } from '@/lib/parties/character-parties';

/**
 * ─── LANDMARK: GET /api/characters/[id]/parties ─────────────────────────────
 * Столы, к которым привязан лист. Owner-only: uid берётся из сессии, лист
 * читается из каталога именно этого uid, поэтому мастер чужого стола получает
 * `404`, а не список, где ещё играет персонаж.
 *
 * Ответ — публичные поля (`CharacterPartiesView`): название, редакция, роль,
 * `archivedAt`, активность и данные multi-table. uid, состав стола и гранты
 * других участников сюда не входят.
 *
 * `ETag` — по телу, `Cache-Control: private, no-cache`: список меняется редко,
 * но клиент должен ревалидировать его после правки гранта.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withOwner(request, params, async ({ uid, id }) => {
    const view = await listPartiesForCharacter(uid, id);
    if (!view) return characterNotFound();
    const body = JSON.stringify({ success: true, ...view });
    return respondWithEntityTag(
      request,
      body,
      entityTag(body),
      'private, no-cache',
    );
  });
}
