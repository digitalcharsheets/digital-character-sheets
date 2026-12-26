/**
 * Стол с листами и грантами для сценариев экрана: два игрока с активными
 * PC-грантами, видимый и скрытый NPC мастера.
 *
 * Общий для тестов ростера и публичного display-слоя: одинаковая матрица
 * доступа не должна собираться в двух файлах по-разному — это уже однажды
 * дало расхождение в тестах.
 */

import { GET as displayGet } from '@/app/api/display/[token]/route';
import { POST as displayPost } from '@/app/api/parties/[id]/display/route';
import { saveCharacterToServer } from '@/lib/characters';
import {
  createPartyScene,
  readPartyRecord,
  replaceMemberGrants,
  updateParty,
  updatePartyScene,
  type PartyRecordV1,
} from '@/lib/parties';
import { DEFAULT_SHARE_PERMISSIONS } from '@/lib/share-permissions';
import { newGrantId } from '@/lib/storage/shared';

import { register } from './character-flows';
import { makeCharacter } from './fixtures';
import { json } from './http';
import {
  addPartyPlayer,
  createPartyWithPlayer,
  PARTY_TEST_SYSTEM,
} from './party-fixtures';

/** Фиксированное время грантов, чтобы `updatedAt` не дрейфовал. */
export const PARTY_GRANT_NOW_ISO = new Date(
  '2026-05-12T18:00:00.000Z',
).toISOString();

export interface PartyWithGrants {
  gm: Awaited<ReturnType<typeof register>>;
  playerA: Awaited<ReturnType<typeof register>>;
  playerB: Awaited<ReturnType<typeof register>>;
  party: PartyRecordV1;
}

/**
 * Стол мастера и двух игроков: у каждого игрока свой лист с активным
 * PC-грантом, у мастера — видимый и скрытый NPC. Логины разводятся `prefix`,
 * чтобы сценарии не сталкивались при объединении.
 */
export async function createPartyWithDisplayGrants(
  prefix: string,
): Promise<PartyWithGrants> {
  const gm = await register(`${prefix}-gm`);
  const playerA = await register(`${prefix}-a`);
  const playerB = await register(`${prefix}-b`);
  const party = await createPartyWithPlayer({
    ownerUid: gm.uid,
    playerUid: playerA.uid,
  });
  await addPartyPlayer(party.id, playerB.uid, playerB.displayName);

  await saveCharacterToServer(
    playerA.uid,
    makeCharacter(PARTY_TEST_SYSTEM, { id: 'char-a', name: 'Кай Морн' }),
  );
  await saveCharacterToServer(
    playerB.uid,
    makeCharacter(PARTY_TEST_SYSTEM, { id: 'char-b', name: 'Серафина' }),
  );
  await saveCharacterToServer(
    gm.uid,
    makeCharacter(PARTY_TEST_SYSTEM, { id: 'char-gm', name: 'Гарпия A' }),
  );
  await saveCharacterToServer(
    gm.uid,
    makeCharacter(PARTY_TEST_SYSTEM, { id: 'char-secret', name: 'Шаман' }),
  );

  const current = (await readPartyRecord(party.id))!;
  const memberGm = current.members.find((member) => member.uid === gm.uid)!;

  await replaceMemberGrants({
    partyId: party.id,
    actorUid: playerA.uid,
    grants: [
      {
        characterId: 'char-a',
        permissions: { ...DEFAULT_SHARE_PERMISSIONS, notes: false },
      },
    ],
    expectedGrantsRev: current.grantsRev,
  });
  const afterA = (await readPartyRecord(party.id))!;
  await replaceMemberGrants({
    partyId: party.id,
    actorUid: playerB.uid,
    grants: [
      {
        characterId: 'char-b',
        permissions: { ...DEFAULT_SHARE_PERMISSIONS },
      },
    ],
    expectedGrantsRev: afterA.grantsRev,
  });

  await updateParty(party.id, (record) => ({
    ...record,
    grants: [
      ...record.grants,
      {
        id: newGrantId(),
        memberId: memberGm.id,
        characterId: 'char-gm',
        mode: 'sheet',
        permissions: { ...DEFAULT_SHARE_PERMISSIONS },
        kind: 'npc',
        active: false,
        visibleToPlayers: true,
        updatedAt: PARTY_GRANT_NOW_ISO,
      },
      {
        id: newGrantId(),
        memberId: memberGm.id,
        characterId: 'char-secret',
        mode: 'sheet',
        permissions: { ...DEFAULT_SHARE_PERMISSIONS },
        kind: 'npc',
        active: false,
        visibleToPlayers: false,
        updatedAt: PARTY_GRANT_NOW_ISO,
      },
    ],
  }));

  return {
    gm,
    playerA,
    playerB,
    party: (await readPartyRecord(party.id))!,
  };
}

/** Сцена для экрана: видимый/скрытый враг, скрытый от игроков NPC, PC-токен. */
export async function createDisplayScene(party: PartyRecordV1, gmUid: string) {
  const fresh = (await readPartyRecord(party.id))!;
  const scene = await createPartyScene(fresh, gmUid, {
    name: 'Мост через каньон',
  });
  return updatePartyScene(
    fresh,
    gmUid,
    scene.id,
    {
      primitives: [
        {
          id: 'sp_0123456789',
          kind: 'polygon',
          role: 'water',
          opacity: 1,
          points: [
            { x: 0, y: 5 },
            { x: 10, y: 5 },
            { x: 10, y: 7 },
          ],
        },
      ],
      tokens: [
        {
          id: 'tk_AAAAAAAAAA',
          kind: 'enemy',
          label: 'Гарпия A',
          characterId: 'char-gm',
          x: 4,
          y: 4,
          size: 1,
          visible: true,
          showHp: true,
        },
        {
          id: 'tk_BBBBBBBBBB',
          kind: 'enemy',
          label: 'Шаман',
          characterId: 'char-secret',
          x: 10,
          y: 2,
          size: 1,
          visible: true,
          showHp: true,
        },
        {
          id: 'tk_CCCCCCCCCC',
          kind: 'enemy',
          label: 'Скрытая тварь',
          x: 2,
          y: 2,
          size: 2,
          visible: false,
          showHp: true,
        },
        {
          id: 'tk_DDDDDDDDDD',
          kind: 'pc',
          label: 'Кай',
          x: 6,
          y: 8,
          size: 1,
          visible: true,
          showHp: false,
        },
      ],
    },
    1,
  );
}

/** Публичный запрос экрана: то, что делает ТВ при опросе. */
export async function requestDisplay(
  token: string,
  headers: Record<string, string> = {},
) {
  return displayGet(
    new Request(`http://localhost/api/display/${token}`, { headers }),
    { params: Promise.resolve({ token }) },
  );
}

/**
 * Выпустить ссылку экрана мастером; возвращает токен. `days` не передан —
 * поведение прежнее (до отзыва); число задаёт срок для сценариев истечения.
 */
export async function issueDisplayToken(
  partyId: string,
  gmCookie: string,
  days?: number | null,
): Promise<string> {
  const body = days === undefined ? {} : { days };
  const response = await displayPost(json(body, { cookie: gmCookie }), {
    params: Promise.resolve({ id: partyId }),
  });
  if (response.status !== 200) {
    throw new Error(`display issue failed: ${response.status}`);
  }
  return (await response.json()).token as string;
}
