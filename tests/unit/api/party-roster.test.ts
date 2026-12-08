import fs from 'fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as partyCharacterGet } from '@/app/api/parties/[id]/characters/[memberId]/[characterId]/route';
import { GET as rosterGet } from '@/app/api/parties/[id]/characters/route';
import { replaceMemberGrants } from '@/lib/parties/grants';
import { newGrantId } from '@/lib/parties/ids';
import { readPartyRecord, updateParty } from '@/lib/parties/store';
import { saveCharacterToServer } from '@/lib/server-storage';
import { DEFAULT_SHARE_PERMISSIONS } from '@/lib/share-permissions';

import {
  makeCharacter,
  readJson,
  removeDir,
  userPaths,
  useTempDataDir,
} from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { req } from '@tests/support/http';
import {
  addPartyPlayer,
  createPartyWithPlayer,
  PARTY_TEST_SYSTEM,
} from '@tests/support/party-fixtures';

const API = 'http://localhost/api/parties';
const NOW_ISO = new Date('2026-05-12T18:00:00.000Z').toISOString();

let dataDir: string;

interface RosterResponse {
  success: boolean;
  members: Array<{ id: string; displayName: string; role: string }>;
  characters: Array<{
    memberId: string;
    characterId: string;
    characterName: string | null;
    kind: string;
    active: boolean;
    available: boolean;
    memberName: string;
    mode: string;
  }>;
}

function paramsFor(id: string) {
  return { params: Promise.resolve({ id }) };
}

function characterParams(id: string, memberId: string, characterId: string) {
  return { params: Promise.resolve({ id, memberId, characterId }) };
}

async function setupParty() {
  const gm = await register('roster-gm');
  const playerA = await register('roster-a');
  const playerB = await register('roster-b');
  const party = await createPartyWithPlayer({
    ownerUid: gm.uid,
    playerUid: playerA.uid,
  });
  await addPartyPlayer(party.id, playerB.uid, playerB.displayName);

  await saveCharacterToServer(
    playerA.uid,
    makeCharacter(PARTY_TEST_SYSTEM, { id: 'char-a', name: 'A' }),
  );
  await saveCharacterToServer(
    playerB.uid,
    makeCharacter(PARTY_TEST_SYSTEM, { id: 'char-b', name: 'B' }),
  );
  await saveCharacterToServer(
    gm.uid,
    makeCharacter(PARTY_TEST_SYSTEM, { id: 'char-gm', name: 'NPC' }),
  );
  await saveCharacterToServer(
    gm.uid,
    makeCharacter(PARTY_TEST_SYSTEM, { id: 'char-secret', name: 'Secret' }),
  );

  const current = (await readPartyRecord(party.id))!;
  const memberA = current.members.find((member) => member.uid === playerA.uid)!;
  const memberB = current.members.find((member) => member.uid === playerB.uid)!;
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
    grants: [{ characterId: 'char-b' }],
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
        updatedAt: NOW_ISO,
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
        updatedAt: NOW_ISO,
      },
    ],
  }));

  return { gm, playerA, playerB, party, memberA, memberB, memberGm };
}

async function getRoster(id: string, uid: string) {
  const response = await rosterGet(
    req(`${API}/${id}/characters`, 'GET', {
      cookie: cookieFor(uid).cookie,
    }),
    paramsFor(id),
  );
  return { response, body: (await response.json()) as RosterResponse };
}

async function getCharacter(
  id: string,
  uid: string,
  memberId: string,
  characterId: string,
) {
  const response = await partyCharacterGet(
    req(`${API}/${id}/characters/${memberId}/${characterId}`, 'GET', {
      cookie: cookieFor(uid).cookie,
    }),
    characterParams(id, memberId, characterId),
  );
  return { response, body: await response.json() };
}

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('GET /api/parties/[id]/characters', () => {
  it('мастер видит все визитки, игрок — свои и видимых NPC', async () => {
    const { gm, playerA, playerB, party, memberA, memberGm } =
      await setupParty();

    const gmRoster = await getRoster(party.id, gm.uid);
    expect(gmRoster.response.status).toBe(200);
    expect(gmRoster.body.members).toHaveLength(3);
    expect(gmRoster.body.characters).toHaveLength(4);
    expect(JSON.stringify(gmRoster.body)).not.toContain(gm.uid);
    expect(JSON.stringify(gmRoster.body)).not.toContain(playerA.uid);
    expect(JSON.stringify(gmRoster.body)).not.toContain(playerB.uid);

    const playerRoster = await getRoster(party.id, playerA.uid);
    expect(playerRoster.response.status).toBe(200);
    expect(playerRoster.body.members).toHaveLength(3);
    expect(
      playerRoster.body.characters.map((entry) => entry.characterId).sort(),
    ).toEqual(['char-a', 'char-gm']);
    expect(playerRoster.body.characters).not.toContainEqual(
      expect.objectContaining({
        memberId: memberGm.id,
        characterId: 'char-secret',
      }),
    );

    // Игрок не получает флаг чужого листа и не видит чужую визитку.
    expect(
      playerRoster.body.characters.some(
        (entry) => entry.characterId === 'char-b',
      ),
    ).toBe(false);
    expect(
      playerRoster.body.characters.find(
        (entry) => entry.characterId === 'char-a',
      ),
    ).toMatchObject({ memberId: memberA.id, active: true, available: true });
  });

  it('скрывает состав при playersSeeRoster=false, но оставляет себя', async () => {
    const { playerA, party } = await setupParty();
    await updateParty(party.id, (record) => ({
      ...record,
      settings: { ...record.settings, playersSeeRoster: false },
    }));

    const roster = await getRoster(party.id, playerA.uid);
    expect(roster.body.members).toHaveLength(1);
    expect(roster.body.members[0].id).toBeTruthy();
  });
});

describe('GET /api/parties/[id]/characters/[memberId]/[characterId]', () => {
  it('отдаёт свой лист и вырезает закрытые разделы', async () => {
    const { playerA, party, memberA } = await setupParty();
    const { response, body } = await getCharacter(
      party.id,
      playerA.uid,
      memberA.id,
      'char-a',
    );
    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      success: true,
      mode: 'sheet',
      permissions: { notes: false },
    });
    expect(body.character.id).toBe('char-a');
    expect(body.character).not.toHaveProperty('notes');
    expect(body.character).not.toHaveProperty('userId');
    expect(JSON.stringify(body)).not.toContain(playerA.uid);
  });

  it('не отдаёт чужой PC и скрытый NPC', async () => {
    const { playerA, party, memberB, memberGm } = await setupParty();

    const foreign = await getCharacter(
      party.id,
      playerA.uid,
      memberB.id,
      'char-b',
    );
    expect(foreign.response.status).toBe(404);

    const hiddenNpc = await getCharacter(
      party.id,
      playerA.uid,
      memberGm.id,
      'char-secret',
    );
    expect(hiddenNpc.response.status).toBe(404);

    const visibleNpc = await getCharacter(
      party.id,
      playerA.uid,
      memberGm.id,
      'char-gm',
    );
    expect(visibleNpc.response.status).toBe(200);
  });

  it('mode summary закрывает полный лист, blocked owner — 403', async () => {
    const { gm, playerA, playerB, party, memberA, memberB } =
      await setupParty();

    const before = (await readPartyRecord(party.id))!;
    await replaceMemberGrants({
      partyId: party.id,
      actorUid: playerA.uid,
      grants: [{ characterId: 'char-a', mode: 'summary' }],
      expectedGrantsRev: before.grantsRev,
    });

    const summary = await getCharacter(
      party.id,
      playerA.uid,
      memberA.id,
      'char-a',
    );
    expect(summary.response.status).toBe(403);
    expect(summary.body).toMatchObject({ reason: 'summary_only' });

    // Блокировка владельца закрывает его лист даже мастеру.
    const file = userPaths(dataDir, playerB.uid).userFile;
    fs.writeFileSync(
      file,
      JSON.stringify({ ...readJson(file), isBlocked: true }),
    );
    const blocked = await getCharacter(party.id, gm.uid, memberB.id, 'char-b');
    expect(blocked.response.status).toBe(403);
    expect(blocked.body).toMatchObject({ reason: 'owner_unavailable' });
  });
});
