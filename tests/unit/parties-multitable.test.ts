import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { withDataLock } from '@/lib/data-lock';
import { newUid } from '@/lib/ids';
import {
  replaceMemberGrants,
  revokePartyGrantsForCharacter,
} from '@/lib/parties/grants';
import { PARTY_LIMITS } from '@/lib/parties/limits';
import type { PartyRecordV1 } from '@/lib/parties/record';
import { readPartyRecord, updateParty } from '@/lib/parties/store';

import { removeDir, useTempDataDir } from '@tests/support';
import {
  createPartyWithPlayer,
  PARTY_TEST_NOW,
  PARTY_TEST_NOW_ISO,
  seedPartySheets,
} from '@tests/support/party-fixtures';

let dataDir: string;
let playerUid: string;

function makePartyWithPlayer(): Promise<PartyRecordV1> {
  return createPartyWithPlayer({ playerUid });
}

function grantTarget(
  party: PartyRecordV1,
  actorUid: string,
  grants: unknown,
  expectedGrantsRev = party.grantsRev,
) {
  return replaceMemberGrants({
    partyId: party.id,
    actorUid,
    grants,
    expectedGrantsRev,
    nowMs: PARTY_TEST_NOW,
  });
}

beforeEach(async () => {
  dataDir = useTempDataDir();
  playerUid = newUid();
  await seedPartySheets(playerUid);
});

afterEach(() => {
  removeDir(dataDir);
});

describe('multi-table', () => {
  it('не даёт привязать лист больше чем к 10 столам', async () => {
    const parties: PartyRecordV1[] = [];
    for (let index = 0; index < PARTY_LIMITS.tablesPerSheet; index += 1) {
      parties.push(await makePartyWithPlayer());
    }

    for (const party of parties) {
      const granted = await grantTarget(party, playerUid, [
        { characterId: 'char-a' },
      ]);
      expect(granted.ok).toBe(true);
    }

    const extra = await makePartyWithPlayer();
    expect(
      await grantTarget(extra, playerUid, [{ characterId: 'char-a' }]),
    ).toMatchObject({
      ok: false,
      status: 409,
      reason: 'grant_limit',
    });

    // Граница ровно на лимите: десятый стол разрешён, одиннадцатый — нет.
    const refreshed = (await readPartyRecord(parties[0].id))!;
    expect(refreshed.grants.filter((grant) => grant.active)).toHaveLength(1);
  });

  it('считает в лимите и неактивные привязки листа', async () => {
    // char-b нигде не будет активным (первым в списке идёт char-a), но
    // привязан к десяти столам — лимит про привязки, а не про активность.
    const parties: PartyRecordV1[] = [];
    for (let index = 0; index < PARTY_LIMITS.tablesPerSheet; index += 1) {
      parties.push(await makePartyWithPlayer());
    }
    for (const party of parties) {
      expect(
        (
          await grantTarget(party, playerUid, [
            { characterId: 'char-a' },
            { characterId: 'char-b' },
          ])
        ).ok,
      ).toBe(true);
    }

    const extra = await makePartyWithPlayer();
    expect(
      await grantTarget(extra, playerUid, [{ characterId: 'char-b' }]),
    ).toMatchObject({ ok: false, status: 409, reason: 'grant_limit' });
  });

  it('снятие гранта освобождает место в лимите', async () => {
    const parties: PartyRecordV1[] = [];
    for (let index = 0; index < PARTY_LIMITS.tablesPerSheet; index += 1) {
      parties.push(await makePartyWithPlayer());
    }
    for (const party of parties) {
      expect(
        (await grantTarget(party, playerUid, [{ characterId: 'char-a' }])).ok,
      ).toBe(true);
    }

    const extra = await makePartyWithPlayer();
    expect(
      (await grantTarget(extra, playerUid, [{ characterId: 'char-a' }])).ok,
    ).toBe(false);

    await revokePartyGrantsForCharacter(playerUid, 'char-a');
    expect(
      (await grantTarget(extra, playerUid, [{ characterId: 'char-a' }])).ok,
    ).toBe(true);
  });
});

describe('revokePartyGrantsForCharacter', () => {
  it('снимает активный грант и передаёт активность другому листу', async () => {
    const party = await makePartyWithPlayer();
    const granted = await grantTarget(party, playerUid, [
      { characterId: 'char-a' },
      { characterId: 'char-b' },
    ]);
    expect(granted.ok).toBe(true);
    if (!granted.ok) return;

    // Грант NPC мастера в той же партии не должен пострадать.
    const withNpc = (await updateParty(party.id, (current) => ({
      ...current,
      grants: [
        ...current.grants,
        {
          id: 'g_0000000000',
          memberId: current.members[0].id,
          characterId: 'gm-char',
          mode: 'sheet',
          permissions: {
            notes: true,
            sheetNotes: true,
            backstory: true,
            quests: true,
          },
          kind: 'npc',
          active: false,
          visibleToPlayers: true,
          updatedAt: PARTY_TEST_NOW_ISO,
        },
      ],
    })))!;

    expect(await revokePartyGrantsForCharacter(playerUid, 'char-a')).toBe(1);

    const stored = (await readPartyRecord(withNpc.id))!;
    expect(stored.grants.map((grant) => grant.characterId).sort()).toEqual([
      'char-b',
      'gm-char',
    ]);
    expect(
      stored.grants.find((grant) => grant.characterId === 'char-b')?.active,
    ).toBe(true);
  });

  it('безопасен внутри withDataLock (без повторного захвата)', async () => {
    const party = await makePartyWithPlayer();
    await grantTarget(party, playerUid, [{ characterId: 'char-a' }]);

    const removed = await withDataLock(() =>
      revokePartyGrantsForCharacter(playerUid, 'char-a', { locked: true }),
    );
    expect(removed).toBe(1);
    expect((await readPartyRecord(party.id))!.grants).toEqual([]);
  });
});
