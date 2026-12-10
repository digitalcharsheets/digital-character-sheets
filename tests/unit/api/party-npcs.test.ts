import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as rosterGet } from '@/app/api/parties/[id]/characters/route';
import { PUT as npcsPut } from '@/app/api/parties/[id]/npcs/route';
import type { PartyRecordV1 } from '@/lib/parties/record';
import { readPartyRecord, updateParty } from '@/lib/parties/store';
import { saveCharacterToServer } from '@/lib/server-storage';

import { makeCharacter, removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { jsonRequest, req } from '@tests/support/http';
import {
  createPartyWithPlayer,
  PARTY_TEST_SYSTEM,
} from '@tests/support/party-fixtures';

/**
 * NPC-листы мастера: отдельная коллекция грантов `kind: npc`, которой
 * управляет только owner-GM. Игрок видит NPC лишь при `visibleToPlayers`;
 * скрытый NPC остаётся в ростере мастера.
 */

const API = 'http://localhost/api/parties';
const SYSTEM = PARTY_TEST_SYSTEM;

let dataDir: string;

function npcsUrl(id: string): string {
  return `${API}/${id}/npcs`;
}

function paramsFor(id: string) {
  return { params: Promise.resolve({ id }) };
}

async function seed() {
  const gm = await register('npcs-gm');
  const player = await register('npcs-player');
  const party: PartyRecordV1 = await createPartyWithPlayer({
    ownerUid: gm.uid,
    playerUid: player.uid,
  });
  await saveCharacterToServer(
    gm.uid,
    makeCharacter(SYSTEM, { id: 'npc-a', name: 'Hidden ally' }),
  );
  await saveCharacterToServer(
    player.uid,
    makeCharacter(SYSTEM, { id: 'pc-a', name: 'Player sheet' }),
  );
  return { gm, player, party, gmCookie: cookieFor(gm.uid).cookie };
}

async function roster(partyId: string, uid: string) {
  const response = await rosterGet(
    req(`${API}/${partyId}/characters`, 'GET', cookieFor(uid)),
    paramsFor(partyId),
  );
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('PUT /api/parties/[id]/npcs', () => {
  it('мастер добавляет свой NPC, прячет и снова показывает его игроку', async () => {
    const { gm, player, party, gmCookie } = await seed();
    const url = npcsUrl(party.id);

    const created = await npcsPut(
      jsonRequest(
        url,
        'PUT',
        {
          npcs: [
            {
              characterId: 'npc-a',
              visibleToPlayers: true,
              mode: 'sheet',
            },
          ],
        },
        { cookie: gmCookie, 'if-match': `"${party.grantsRev}"` },
      ),
      paramsFor(party.id),
    );
    expect(created.status).toBe(200);
    const body = await created.json();
    expect(body.grantsRev).toBe(party.grantsRev + 1);
    expect(body.grants).toHaveLength(1);
    expect(body.grants[0]).toMatchObject({
      characterId: 'npc-a',
      kind: 'npc',
      visibleToPlayers: true,
      active: false,
    });

    const gmRoster = await roster(party.id, gm.uid);
    expect(gmRoster.body.characters).toHaveLength(1);
    const playerRoster = await roster(party.id, player.uid);
    expect(playerRoster.body.characters).toHaveLength(1);

    const current = (await readPartyRecord(party.id))!;
    const hidden = await npcsPut(
      jsonRequest(
        url,
        'PUT',
        { npcs: [{ characterId: 'npc-a', visibleToPlayers: false }] },
        { cookie: gmCookie, 'if-match': `"${current.grantsRev}"` },
      ),
      paramsFor(party.id),
    );
    expect(hidden.status).toBe(200);

    expect((await roster(party.id, gm.uid)).body.characters).toHaveLength(1);
    expect((await roster(party.id, player.uid)).body.characters).toHaveLength(
      0,
    );

    const shown = await npcsPut(
      jsonRequest(
        url,
        'PUT',
        { npcs: [{ characterId: 'npc-a', visibleToPlayers: true }] },
        {
          cookie: gmCookie,
          'if-match': `"${(await readPartyRecord(party.id))!.grantsRev}"`,
        },
      ),
      paramsFor(party.id),
    );
    expect(shown.status).toBe(200);
    expect((await roster(party.id, player.uid)).body.characters).toHaveLength(
      1,
    );
  });

  it('режим NPC сохраняется: игрок видит сводку, а не полный лист', async () => {
    const { gm, player, party, gmCookie } = await seed();
    const url = npcsUrl(party.id);

    const created = await npcsPut(
      jsonRequest(
        url,
        'PUT',
        {
          npcs: [
            {
              characterId: 'npc-a',
              visibleToPlayers: true,
              mode: 'summary',
              permissions: {
                notes: false,
                sheetNotes: false,
                backstory: false,
                quests: false,
              },
            },
          ],
        },
        { cookie: gmCookie, 'if-match': `"${party.grantsRev}"` },
      ),
      paramsFor(party.id),
    );
    expect(created.status).toBe(200);

    const gmRoster = await roster(party.id, gm.uid);
    expect(gmRoster.body.characters[0]).toMatchObject({
      kind: 'npc',
      mode: 'summary',
      characterName: 'Hidden ally',
    });
    // Игрок получает визитку с режимом summary: полный лист API не отдаст.
    const playerRoster = await roster(party.id, player.uid);
    expect(playerRoster.body.characters[0]).toMatchObject({
      kind: 'npc',
      mode: 'summary',
      available: true,
    });
  });

  it('чужой лист не становится NPC, игрок не управляет NPC', async () => {
    const { player, party, gmCookie } = await seed();
    const url = npcsUrl(party.id);

    const foreign = await npcsPut(
      jsonRequest(
        url,
        'PUT',
        { npcs: [{ characterId: 'pc-a' }] },
        { cookie: gmCookie, 'if-match': `"${party.grantsRev}"` },
      ),
      paramsFor(party.id),
    );
    expect(foreign.status).toBe(403);
    expect(await foreign.json()).toMatchObject({
      reason: 'not_character_owner',
    });

    const denied = await npcsPut(
      jsonRequest(
        url,
        'PUT',
        { npcs: [{ characterId: 'npc-a' }] },
        {
          cookie: cookieFor(player.uid).cookie,
          'if-match': `"${party.grantsRev}"`,
        },
      ),
      paramsFor(party.id),
    );
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ reason: 'gm_required' });
  });

  it('требует If-Match и не пишет в архивный стол', async () => {
    const { party, gmCookie } = await seed();
    const url = npcsUrl(party.id);

    const missing = await npcsPut(
      jsonRequest(url, 'PUT', { npcs: [] }, { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(missing.status).toBe(428);

    await updateParty(party.id, (record) => ({
      ...record,
      archivedAt: new Date().toISOString(),
      archivedBy: record.ownerUid,
    }));
    const archivedRev = (await readPartyRecord(party.id))!.grantsRev;
    const archived = await npcsPut(
      jsonRequest(
        url,
        'PUT',
        { npcs: [{ characterId: 'npc-a' }] },
        { cookie: gmCookie, 'if-match': `"${archivedRev}"` },
      ),
      paramsFor(party.id),
    );
    expect(archived.status).toBe(403);
    expect(await archived.json()).toMatchObject({ reason: 'party_archived' });
  });
});
