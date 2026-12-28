import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { updateCharacterOnServer } from '@/lib/characters';
import {
  createNote,
  createPartyScene,
  createShared,
  readPartyRecord,
  updateParty,
  updatePartyScene,
} from '@/lib/parties';

import { useTempDataDir } from '@tests/support';
import { nextEventWithin } from '@tests/support/display-sse';
import { issueDisplayToken } from '@tests/support/party-display-grants';
import { PARTY_TEST_NOW_ISO } from '@tests/support/party-fixtures';
import { expectPartyReady, setupPartySse } from '@tests/support/party-sse';

let fixture: Awaited<ReturnType<typeof setupPartySse>>;

beforeEach(async () => {
  fixture = await setupPartySse('party-sse', useTempDataDir());
});

afterEach(async () => {
  await fixture.cleanup();
});

describe('GET /api/parties/<id>/events: темы и права', () => {
  it('заметки мастера получает только мастер и без payload', async () => {
    const gm = await fixture.open('gm');
    const player = await fixture.open('playerA');
    await expectPartyReady(gm.probe);
    await expectPartyReady(player.probe);

    const party = (await readPartyRecord(fixture.setup.party.id))!;
    await createNote(party, fixture.setup.gm.uid, {
      title: 'Тайна',
      body: 'Культ следит',
    });

    expect(await gm.probe!.nextEvent()).toEqual({
      event: 'changed',
      data: '{"topics":["party.notes"],"revisions":{"party.notes":1}}',
    });
    expect(await nextEventWithin(player.probe!, 200)).toBeNull();
  });

  it('скрытый NPC не будит игрока, видимый NPC будит', async () => {
    const gm = await fixture.open('gm');
    const player = await fixture.open('playerA');
    await expectPartyReady(gm.probe);
    await expectPartyReady(player.probe);

    await updateCharacterOnServer(fixture.setup.gm.uid, 'char-secret', {
      name: 'Шаман Новый',
    });
    expect(await gm.probe!.nextEvent()).toEqual({
      event: 'changed',
      data: '{"topics":["party.roster"]}',
    });
    expect(await nextEventWithin(player.probe!, 200)).toBeNull();

    const playerAgain = await fixture.open('playerA');
    await expectPartyReady(playerAgain.probe);
    await updateCharacterOnServer(fixture.setup.gm.uid, 'char-gm', {
      name: 'Гарпия B',
    });
    expect(await gm.probe!.nextEvent()).toEqual({
      event: 'changed',
      data: '{"topics":["party.roster"]}',
    });
    expect(await playerAgain.probe!.nextEvent()).toEqual({
      event: 'changed',
      data: '{"topics":["party.roster"]}',
    });
  });

  it('контент скрытой сцены получает мастер, игрок — нет', async () => {
    const party = (await readPartyRecord(fixture.setup.party.id))!;
    const scene = await createPartyScene(party, fixture.setup.gm.uid, {
      name: 'Скрытая',
    });
    const gm = await fixture.open('gm');
    const player = await fixture.open('playerA');
    await expectPartyReady(gm.probe);
    await expectPartyReady(player.probe);

    const fresh = (await readPartyRecord(fixture.setup.party.id))!;
    const updated = await updatePartyScene(
      fresh,
      fixture.setup.gm.uid,
      scene.id,
      { name: 'Скрытая 2' },
      1,
    );
    expect(updated.name).toBe('Скрытая 2');
    expect((await readPartyRecord(fixture.setup.party.id))!.scenesRev).toBe(
      fresh.scenesRev,
    );
    expect(await gm.probe!.nextEvent()).toEqual({
      event: 'changed',
      data: JSON.stringify({
        topics: [`scene:${scene.id}`],
        revisions: { [`scene:${scene.id}`]: 2 },
      }),
    });
    expect(await nextEventWithin(player.probe!, 200)).toBeNull();
  });
  it('скрытый грант не будит игрока, а раскрытый — будит', async () => {
    const gm = await fixture.open('gm');
    const player = await fixture.open('playerA');
    await expectPartyReady(gm.probe);
    await expectPartyReady(player.probe);

    const party = (await readPartyRecord(fixture.setup.party.id))!;
    const hidden = party.grants.find(
      (grant) => grant.characterId === 'char-secret',
    )!;
    await updateParty(fixture.setup.party.id, (current) => ({
      ...current,
      grants: current.grants.map((grant) =>
        grant.id === hidden.id
          ? {
              ...grant,
              permissions: {
                ...grant.permissions,
                notes: !grant.permissions.notes,
              },
              updatedAt: PARTY_TEST_NOW_ISO,
            }
          : grant,
      ),
      grantsRev: current.grantsRev + 1,
    }));
    expect((await gm.probe!.nextEvent())?.event).toBe('changed');
    expect(await nextEventWithin(player.probe!, 200)).toBeNull();

    const playerAgain = await fixture.open('playerA');
    await expectPartyReady(playerAgain.probe);
    await updateParty(fixture.setup.party.id, (current) => ({
      ...current,
      grants: current.grants.map((grant) =>
        grant.id === hidden.id
          ? {
              ...grant,
              visibleToPlayers: true,
              updatedAt: PARTY_TEST_NOW_ISO,
            }
          : grant,
      ),
      grantsRev: current.grantsRev + 1,
    }));
    expect((await gm.probe!.nextEvent())?.event).toBe('changed');
    const revealed = await playerAgain.probe!.nextEvent();
    expect(revealed?.event).toBe('changed');
    expect(
      (JSON.parse(revealed!.data!) as { topics: string[] }).topics,
    ).toEqual(expect.arrayContaining(['party.meta', 'party.roster']));
  });

  it('выключение раздаток снимает тему у игрока', async () => {
    const player = await fixture.open('playerA');
    await expectPartyReady(player.probe);

    await updateParty(fixture.setup.party.id, (current) => ({
      ...current,
      settings: { ...current.settings, playersSeeHandouts: false },
    }));
    const changed = await player.probe!.nextEvent();
    expect(changed?.event).toBe('changed');
    const payload = JSON.parse(changed!.data!) as { topics: string[] };
    expect(payload.topics).toContain('party.meta');
    expect(payload.topics).not.toContain('party.handouts');

    const party = (await readPartyRecord(fixture.setup.party.id))!;
    await createShared(party, fixture.setup.gm.uid, {
      title: 'Раздатка',
      body: 'Только для тех, кому открыто',
      kind: 'handout',
      visibility: 'all',
    });
    expect(await nextEventWithin(player.probe!, 200)).toBeNull();
  });
  it('ссылка экрана и раскрытие сцены приходят обеим ролям', async () => {
    const party = (await readPartyRecord(fixture.setup.party.id))!;
    const scene = await createPartyScene(party, fixture.setup.gm.uid, {
      name: 'Позже видимая',
    });
    const gm = await fixture.open('gm');
    const player = await fixture.open('playerA');
    await expectPartyReady(gm.probe);
    await expectPartyReady(player.probe);

    await issueDisplayToken(fixture.setup.party.id, fixture.cookie('gm'));
    for (const stream of [gm, player]) {
      expect(await stream.probe!.nextEvent()).toEqual({
        event: 'changed',
        data: '{"topics":["party.display"]}',
      });
    }

    const fresh = (await readPartyRecord(fixture.setup.party.id))!;
    await updatePartyScene(
      fresh,
      fixture.setup.gm.uid,
      scene.id,
      { visibleToPlayers: true },
      1,
    );
    for (const stream of [gm, player]) {
      const changed = await stream.probe!.nextEvent();
      expect(changed?.event).toBe('changed');
      const payload = JSON.parse(changed!.data!) as {
        topics: string[];
        revisions: Record<string, number>;
      };
      expect(payload.topics).toEqual(
        expect.arrayContaining(['party.scenes', `scene:${scene.id}`]),
      );
      expect(payload.revisions[`scene:${scene.id}`]).toBe(2);
    }
    expect((await readPartyRecord(fixture.setup.party.id))!.scenesRev).toBe(
      fresh.scenesRev,
    );
  });
});
