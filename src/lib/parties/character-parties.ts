import { getCharacterFromServer } from '@/lib/characters';

import { PARTY_LIMITS } from './limits';
import { listPartyRecords } from './store';
import type { CharacterPartiesView, CharacterPartyLink } from './types';

/**
 * ─── LANDMARK: CHARACTER ↔ PARTIES ────────────────────────────────────────
 * Обратная сторона грантов: владелец листа видит, к каким столам лист
 * привязан. Роут `GET /api/characters/:id/parties` — owner-only; мастер из
 * стола этот список не получает, иначе он увидел бы, где ещё играет
 * персонаж.
 *
 * В ответе только публичные поля: название, описание, редакция, роль,
 * архивность, активность. uid владельца и состав стола сюда не входят.
 */
export async function listPartiesForCharacter(
  ownerUid: string,
  characterId: string,
): Promise<CharacterPartiesView | null> {
  // Существование и владение проверяются чтением листа из каталога uid:
  // чужой лист не читается, поэтому ответ — 404, а не «нет грантов».
  const character = await getCharacterFromServer(ownerUid, characterId);
  if (!character) return null;

  const links: CharacterPartyLink[] = [];
  for (const party of await listPartyRecords()) {
    const member = party.members.find((item) => item.uid === ownerUid);
    if (!member) continue;
    const grants = party.grants.filter(
      (grant) =>
        grant.memberId === member.id && grant.characterId === characterId,
    );
    if (grants.length === 0) continue;

    const activeGrant = grants.find((grant) => grant.active) ?? grants[0];
    links.push({
      id: party.id,
      name: party.name,
      description: party.description,
      systemId: party.systemId,
      role: member.role,
      archivedAt: party.archivedAt ?? null,
      active: grants.some((grant) => grant.active),
      mode: activeGrant.mode,
      kind: activeGrant.kind,
    });
  }
  // «Активный» грант — внутренняя пометка и в UI не показывается, поэтому
  // список стабилен по имени, а не по ней.
  links.sort((left, right) => left.name.localeCompare(right.name));

  return {
    parties: links,
    activeCount: links.filter((link) => link.active).length,
    limit: PARTY_LIMITS.tablesPerSheet,
  };
}
