import { withDataLock } from '@/lib/storage';
import { readRevisionField } from '@/lib/storage/shared';

import { findMember } from './access';
import { listPartyRecords, updateParty } from './store';

/**
 * Снять гранты на лист во всех столах (удаление/архивация листа, удаление
 * аккаунта). `locked: true` обязателен, если вызывающий уже держит
 * `withDataLock`: иначе повторный захват даст deadlock.
 *
 * Если снят активный грант, активным становится первый оставшийся PC-грант
 * участника: «Мой персонаж» не должен молча исчезнуть.
 */
export async function revokePartyGrantsForCharacter(
  ownerUid: string,
  characterId: string,
  options: { locked?: boolean } = {},
): Promise<number> {
  const run = async (): Promise<number> => {
    let removed = 0;
    for (const party of await listPartyRecords()) {
      const member = findMember(party, ownerUid);
      if (!member) continue;

      const own = party.grants.filter(
        (grant) =>
          grant.memberId === member.id && grant.characterId === characterId,
      );
      if (own.length === 0) continue;

      const removeIds = new Set(own.map((grant) => grant.id));
      const wasActive = own.some((grant) => grant.active);
      const remaining = party.grants.filter(
        (grant) => !removeIds.has(grant.id),
      );

      let next = remaining;
      if (wasActive) {
        const promote = remaining.find(
          (grant) => grant.memberId === member.id && grant.kind === 'pc',
        );
        next = remaining.map((grant) => {
          if (grant.memberId !== member.id || grant.kind !== 'pc') return grant;
          return { ...grant, active: promote?.id === grant.id };
        });
      }

      const saved = await updateParty(
        party.id,
        (current) => ({
          ...current,
          grants: next,
          grantsRev: readRevisionField(current, 'grantsRev') + 1,
        }),
        { locked: true },
      );
      if (saved) removed += own.length;
    }
    return removed;
  };

  return options.locked ? run() : withDataLock(run);
}
