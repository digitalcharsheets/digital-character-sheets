import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import { canReadCharacter } from '@/lib/parties/access';
import {
  parseIncomingGrants,
  replaceMemberGrants,
  type ReplaceGrantsOutcome,
} from '@/lib/parties/grants';
import type { PartyRecordV1 } from '@/lib/parties/record';
import { readPartyRecord, updateParty } from '@/lib/parties/store';
import { saveCharacterToServer } from '@/lib/server-storage';

import { makeCharacter, removeDir, useTempDataDir } from '@tests/support';
import {
  createPartyWithPlayer,
  PARTY_TEST_NOW,
  PARTY_TEST_NOW_ISO,
  PARTY_TEST_SYSTEM,
  seedPartySheets,
} from '@tests/support/party-fixtures';

const DEFAULT_GRANT = {
  mode: 'sheet' as const,
  permissions: {
    notes: true,
    sheetNotes: true,
    backstory: true,
    quests: true,
  },
};

let dataDir: string;
let ownerUid: string;
let playerUid: string;

function makePartyWithPlayer(
  systemId = PARTY_TEST_SYSTEM,
): Promise<PartyRecordV1> {
  return createPartyWithPlayer({ ownerUid, playerUid, systemId });
}

function replace(
  party: PartyRecordV1,
  grants: unknown,
  expectedGrantsRev = party.grantsRev,
): Promise<ReplaceGrantsOutcome> {
  return replaceMemberGrants({
    partyId: party.id,
    actorUid: playerUid,
    grants,
    expectedGrantsRev,
    nowMs: PARTY_TEST_NOW,
  });
}

beforeEach(async () => {
  dataDir = useTempDataDir();
  ownerUid = newUid();
  playerUid = newUid();
  await seedPartySheets(playerUid);
});

afterEach(() => {
  removeDir(dataDir);
});

describe('parseIncomingGrants', () => {
  it('берёт умолчания стола и отвергает лишний ключ прав', () => {
    const parsed = parseIncomingGrants(
      [{ characterId: 'char-a' }],
      DEFAULT_GRANT,
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.grants[0]).toEqual({
      characterId: 'char-a',
      mode: 'sheet',
      permissions: DEFAULT_GRANT.permissions,
    });

    expect(
      parseIncomingGrants(
        [{ characterId: 'char-a', permissions: { nope: true } }],
        DEFAULT_GRANT,
      ),
    ).toMatchObject({ ok: false, status: 400, reason: 'invalid_payload' });
    expect(parseIncomingGrants('nope', DEFAULT_GRANT)).toMatchObject({
      ok: false,
      status: 400,
    });
  });
});

describe('replaceMemberGrants', () => {
  it('создаёт PC-гранты, сохраняет активного и id между правками', async () => {
    const party = await makePartyWithPlayer();

    const first = await replace(party, [
      { characterId: 'char-a' },
      {
        characterId: 'char-b',
        mode: 'summary',
        permissions: { notes: false },
      },
    ]);
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    expect(first.party.grants).toHaveLength(2);
    const grantA = first.party.grants.find((g) => g.characterId === 'char-a')!;
    const grantB = first.party.grants.find((g) => g.characterId === 'char-b')!;
    expect(grantA).toMatchObject({
      active: true,
      kind: 'pc',
      mode: 'sheet',
      visibleToPlayers: false,
    });
    expect(grantB).toMatchObject({ active: false, mode: 'summary' });
    expect(grantB.permissions).toMatchObject({ notes: false, quests: true });
    expect(first.grantsRev).toBe(party.grantsRev + 1);

    // Порядок в теле поменялся: активным остаётся прежний персонаж, а id
    // грантов не пересоздаются.
    const second = await replace(
      first.party,
      [{ characterId: 'char-b' }, { characterId: 'char-a' }],
      first.grantsRev,
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(
      second.party.grants.find((g) => g.characterId === 'char-a'),
    ).toMatchObject({ id: grantA.id, active: true });
    expect(
      second.party.grants.find((g) => g.characterId === 'char-b'),
    ).toMatchObject({ id: grantB.id, active: false });
  });

  it('возвращает 409 grants_conflict и не теряет текущие права', async () => {
    const party = await makePartyWithPlayer();
    const first = await replace(party, [{ characterId: 'char-a' }]);
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const conflict = await replace(
      first.party,
      [{ characterId: 'char-b' }],
      party.grantsRev,
    );
    expect(conflict).toMatchObject({
      ok: false,
      status: 409,
      reason: 'grants_conflict',
      grantsRev: first.grantsRev,
    });

    const stored = (await readPartyRecord(party.id))!;
    expect(stored.grantsRev).toBe(first.grantsRev);
    expect(stored.grants.map((g) => g.characterId)).toEqual(['char-a']);
  });

  it('не даёт выдать чужой лист и лист другой редакции', async () => {
    const party = await makePartyWithPlayer();
    await saveCharacterToServer(
      ownerUid,
      makeCharacter(PARTY_TEST_SYSTEM, { id: 'gm-char' }),
    );

    expect(await replace(party, [{ characterId: 'gm-char' }])).toMatchObject({
      ok: false,
      status: 403,
      reason: 'not_character_owner',
    });

    const otherEdition = await makePartyWithPlayer('test-other-edition');
    expect(
      await replace(otherEdition, [{ characterId: 'char-a' }]),
    ).toMatchObject({
      ok: false,
      status: 400,
      reason: 'system_mismatch',
    });
  });

  it('отвергает дубль, грант GM и архивный стол', async () => {
    const party = await makePartyWithPlayer();
    expect(
      await replace(party, [
        { characterId: 'char-a' },
        { characterId: 'char-a' },
      ]),
    ).toMatchObject({ ok: false, status: 409, reason: 'grant_exists' });

    const gmAttempt = await replaceMemberGrants({
      partyId: party.id,
      actorUid: ownerUid,
      grants: [],
      expectedGrantsRev: party.grantsRev,
    });
    expect(gmAttempt).toMatchObject({
      ok: false,
      status: 403,
      reason: 'gm_grants_forbidden',
    });

    const archived = (await updateParty(party.id, (current) => ({
      ...current,
      archivedAt: PARTY_TEST_NOW_ISO,
      archivedBy: ownerUid,
    })))!;
    expect(await replace(archived, [])).toMatchObject({
      ok: false,
      status: 403,
      reason: 'party_archived',
    });
  });

  it('снимает доступ пустым списком и не пускает постороннего', async () => {
    const party = await makePartyWithPlayer();
    const granted = await replace(party, [{ characterId: 'char-a' }]);
    expect(granted.ok).toBe(true);
    if (!granted.ok) return;
    expect(
      canReadCharacter(
        granted.party,
        playerUid,
        granted.party.members[1].id,
        'char-a',
      ),
    ).not.toBeNull();

    const cleared = await replace(granted.party, [], granted.grantsRev);
    expect(cleared.ok).toBe(true);
    if (!cleared.ok) return;
    expect(cleared.party.grants).toEqual([]);

    const stranger = await replaceMemberGrants({
      partyId: party.id,
      actorUid: newUid(),
      grants: [],
      expectedGrantsRev: cleared.grantsRev,
    });
    expect(stranger).toMatchObject({
      ok: false,
      status: 404,
      reason: 'not_found',
    });
  });
});
