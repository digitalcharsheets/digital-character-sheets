import { getCharacterFromServer } from '@/lib/server-storage';
import { sanitizeCharacterForShare } from '@/lib/shared-character';
import type { Character } from '@/lib/types';
import { readStoredUser } from '@/lib/user-schema';

import { canReadCharacter } from './access';
import type { PartyRecordV1 } from './record';
import type { PartyGrantMode } from './types';

/**
 * Чтение листа через грант. Сначала матрица доступа (`canReadCharacter`),
 * затем профиль владельца: заблокированный аккаунт не отдаёт лист даже по
 * действующему гранту. `mode: 'summary'` запрещает полный лист — визитка
 * остаётся в ростере, но содержимое закрыто.
 *
 * Ответ очищается `sanitizeCharacterForShare` по `permissions` гранта:
 * `userId`, `__*` и закрытые разделы вырезаются до отправки, а не в UI.
 */
export type PartyCharacterOutcome =
  | {
      ok: true;
      character: Character;
      mode: PartyGrantMode;
      permissions: PartyRecordV1['grants'][number]['permissions'];
    }
  | {
      ok: false;
      status: 403 | 404;
      reason: 'not_found' | 'summary_only' | 'owner_unavailable';
      error: string;
    };

export async function readPartyCharacter(
  party: PartyRecordV1,
  actorUid: string,
  memberId: string,
  characterId: string,
): Promise<PartyCharacterOutcome> {
  const grant = canReadCharacter(party, actorUid, memberId, characterId);
  if (!grant) {
    return {
      ok: false,
      status: 404,
      reason: 'not_found',
      error: 'Character not found.',
    };
  }
  if (grant.mode === 'summary') {
    return {
      ok: false,
      status: 403,
      reason: 'summary_only',
      error: 'This grant shares the character card only.',
    };
  }

  const member = party.members.find((item) => item.id === memberId);
  if (!member) {
    return {
      ok: false,
      status: 404,
      reason: 'not_found',
      error: 'Character not found.',
    };
  }

  const profile = await readStoredUser(member.uid);
  if (!profile) {
    return {
      ok: false,
      status: 404,
      reason: 'not_found',
      error: 'Character not found.',
    };
  }
  if (profile.isBlocked) {
    return {
      ok: false,
      status: 403,
      reason: 'owner_unavailable',
      error: 'The sheet owner is unavailable.',
    };
  }

  const character = await getCharacterFromServer(member.uid, characterId);
  if (!character) {
    return {
      ok: false,
      status: 404,
      reason: 'not_found',
      error: 'Character not found.',
    };
  }

  return {
    ok: true,
    character: sanitizeCharacterForShare(character, grant.permissions),
    mode: grant.mode,
    permissions: grant.permissions,
  };
}
