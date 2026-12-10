import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newGrantId } from '@/lib/parties/ids';
import type { PartyRecordV1 } from '@/lib/parties/record';
import { buildPartyRoster } from '@/lib/parties/roster';
import { updateParty } from '@/lib/parties/store';
import { saveCharacterToServer } from '@/lib/server-storage';
import { DEFAULT_SHARE_PERMISSIONS } from '@/lib/share-permissions';

import { makeCharacter, removeDir, useTempDataDir } from '@tests/support';
import { register } from '@tests/support/character-flows';
import {
  addPartyPlayer,
  createPartyWithPlayer,
  PARTY_TEST_SYSTEM,
} from '@tests/support/party-fixtures';

/**
 * Ростер под настройками видимости: чужие PC скрыты по умолчанию, при
 * `playersSeeOtherCharacters` показываются витриной (`mode: summary`) и только
 * при видимом составе. Мастер видит всё как выдано.
 */

const SYSTEM = PARTY_TEST_SYSTEM;
let dataDir: string;

function grant(
  memberId: string,
  characterId: string,
  kind: 'pc' | 'npc',
  extra: { visibleToPlayers?: boolean } = {},
) {
  return {
    id: newGrantId(),
    memberId,
    characterId,
    mode: 'sheet' as const,
    permissions: { ...DEFAULT_SHARE_PERMISSIONS },
    kind,
    active: kind === 'pc',
    visibleToPlayers: extra.visibleToPlayers ?? false,
    updatedAt: new Date().toISOString(),
  };
}

async function seed() {
  const gm = await register('roster-gm');
  const playerA = await register('roster-a');
  const playerB = await register('roster-b');
  let party: PartyRecordV1 = await createPartyWithPlayer({
    ownerUid: gm.uid,
    playerUid: playerA.uid,
    playerDisplayName: 'Player A',
  });
  party = await addPartyPlayer(party.id, playerB.uid, 'Player B');

  for (const [uid, id] of [
    [playerA.uid, 'char-a'],
    [playerB.uid, 'char-b'],
    [gm.uid, 'char-npc'],
  ] as const) {
    await saveCharacterToServer(uid, makeCharacter(SYSTEM, { id, name: id }));
  }

  const memberA = party.members.find((member) => member.uid === playerA.uid)!;
  const memberB = party.members.find((member) => member.uid === playerB.uid)!;
  const memberGm = party.members.find((member) => member.uid === gm.uid)!;
  party = (await updateParty(party.id, (current) => ({
    ...current,
    grants: [
      grant(memberA.id, 'char-a', 'pc'),
      grant(memberB.id, 'char-b', 'pc'),
      grant(memberGm.id, 'char-npc', 'npc', { visibleToPlayers: true }),
    ],
    grantsRev: current.grantsRev + 1,
  })))!;

  return { gm, playerA, playerB, party };
}

function viewer(party: PartyRecordV1, uid: string) {
  return party.members.find((member) => member.uid === uid)!;
}

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('buildPartyRoster и playersSeeOtherCharacters', () => {
  it('по умолчанию чужой PC скрыт, свой и видимый NPC — видны', async () => {
    const { playerA, party } = await seed();
    const roster = await buildPartyRoster(
      party,
      viewer(party, playerA.uid),
      playerA.uid,
    );
    expect(roster.characters.map((entry) => entry.characterName)).toEqual([
      'char-a',
      'char-npc',
    ]);
  });

  it('включённый флаг показывает чужой PC только витриной', async () => {
    const { playerA, party } = await seed();
    const changed = (await updateParty(party.id, (current) => ({
      ...current,
      settings: { ...current.settings, playersSeeOtherCharacters: true },
    })))!;
    const roster = await buildPartyRoster(
      changed,
      viewer(changed, playerA.uid),
      playerA.uid,
    );
    const foreign = roster.characters.find(
      (entry) => entry.characterName === 'char-b',
    );
    expect(foreign).toMatchObject({ mode: 'summary', kind: 'pc' });
    // Свой лист не понижается до визитки.
    expect(
      roster.characters.find((entry) => entry.characterName === 'char-a'),
    ).toMatchObject({ mode: 'sheet' });
  });

  it('при скрытом составе чужие PC не показываются даже с флагом', async () => {
    const { playerA, party } = await seed();
    const changed = (await updateParty(party.id, (current) => ({
      ...current,
      settings: {
        ...current.settings,
        playersSeeRoster: false,
        playersSeeOtherCharacters: true,
      },
    })))!;
    const roster = await buildPartyRoster(
      changed,
      viewer(changed, playerA.uid),
      playerA.uid,
    );
    expect(
      roster.characters.some((entry) => entry.characterName === 'char-b'),
    ).toBe(false);
  });

  it('мастер видит все гранты в их режимах', async () => {
    const { gm, party } = await seed();
    const roster = await buildPartyRoster(party, viewer(party, gm.uid), gm.uid);
    expect(roster.characters).toHaveLength(3);
    expect(roster.characters.every((entry) => entry.mode === 'sheet')).toBe(
      true,
    );
  });
});
