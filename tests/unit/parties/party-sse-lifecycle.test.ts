import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { updateUserByAdmin } from '@/lib/admin';
import { deleteUserAccount, updateUserProfile } from '@/lib/identity';
import { deleteParty, readPartyRecord, removePartyMember } from '@/lib/parties';

import { useTempDataDir } from '@tests/support';
import { seedAdmin } from '@tests/support/admin-flows';
import { cookieFor, PASSWORD, register } from '@tests/support/character-flows';
import { nextEventWithin } from '@tests/support/display-sse';
import {
  expectPartyReady,
  openPartySse,
  setupPartySse,
} from '@tests/support/party-sse';

let fixture: Awaited<ReturnType<typeof setupPartySse>>;

beforeEach(async () => {
  fixture = await setupPartySse('party-sse-life', useTempDataDir());
});

afterEach(async () => {
  await fixture.cleanup();
});

async function statusFor(
  cookie: string | undefined,
  partyId: string,
  ip: string,
): Promise<number> {
  const opened = await openPartySse({ cookie, partyId, ip });
  const status = opened.response.status;
  await opened.close();
  return status;
}

describe('GET /api/parties/<id>/events: доступ и жизненный цикл', () => {
  it('без сессии 401, неверный id 400, не участник 404', async () => {
    const partyId = fixture.setup.party.id;
    expect(await statusFor(undefined, partyId, '203.0.113.200')).toBe(401);
    expect(
      await statusFor(fixture.cookie('gm'), 'not-a-party', '203.0.113.201'),
    ).toBe(400);

    const outsider = await register('party-sse-outsider');
    expect(
      await statusFor(cookieFor(outsider.uid).cookie, partyId, '203.0.113.202'),
    ).toBe(404);
  });

  it('удалённый участник получает gone, мастер — только инвалидацию', async () => {
    const gm = await fixture.open('gm');
    const playerB = await fixture.open('playerB');
    await expectPartyReady(gm.probe);
    await expectPartyReady(playerB.probe);

    const party = (await readPartyRecord(fixture.setup.party.id))!;
    const target = party.members.find(
      (member) => member.uid === fixture.setup.playerB.uid,
    )!;
    const result = await removePartyMember(
      fixture.setup.party.id,
      fixture.setup.gm.uid,
      target.id,
    );
    expect(result.ok).toBe(true);

    expect(await playerB.probe!.nextEvent()).toEqual({
      event: 'gone',
      data: '{}',
    });
    expect(await playerB.probe!.nextEvent()).toBeNull();
    const changed = await gm.probe!.nextEvent();
    expect(changed?.event).toBe('changed');
    const payload = JSON.parse(changed!.data!) as { topics: string[] };
    expect(payload.topics).toEqual(
      expect.arrayContaining(['party.meta', 'party.roster']),
    );
  });

  it('удаление стола закрывает оба потока и больше не открывается', async () => {
    const gm = await fixture.open('gm');
    const player = await fixture.open('playerA');
    await expectPartyReady(gm.probe);
    await expectPartyReady(player.probe);

    const result = await deleteParty(
      fixture.setup.party.id,
      fixture.setup.gm.uid,
    );
    expect(result.ok).toBe(true);
    for (const stream of [gm, player]) {
      expect(await stream.probe!.nextEvent()).toEqual({
        event: 'gone',
        data: '{}',
      });
      expect(await stream.probe!.nextEvent()).toBeNull();
    }
    expect(
      await statusFor(
        fixture.cookie('playerA'),
        fixture.setup.party.id,
        '203.0.113.210',
      ),
    ).toBe(404);
  });

  it('блокировка аккаунта закрывает поток, повторное открытие — 401', async () => {
    const player = await fixture.open('playerA');
    await expectPartyReady(player.probe);
    const admin = await seedAdmin('party-sse-admin');
    const blocked = await updateUserByAdmin(
      admin.uid,
      fixture.setup.playerA.uid,
      { isBlocked: true },
    );
    expect(blocked.success).toBe(true);

    expect(await player.probe!.nextEvent()).toEqual({
      event: 'gone',
      data: '{}',
    });
    expect(await player.probe!.nextEvent()).toBeNull();
    expect(
      await statusFor(
        fixture.cookie('playerA'),
        fixture.setup.party.id,
        '203.0.113.211',
      ),
    ).toBe(401);
  });

  it('удаление аккаунта закрывает поток, старый cookie даёт 401', async () => {
    const playerB = await fixture.open('playerB');
    await expectPartyReady(playerB.probe);
    const deleted = await deleteUserAccount(
      fixture.setup.playerB.uid,
      PASSWORD,
      undefined,
      { secondFactorAlreadyVerified: true },
    );
    expect(deleted.success).toBe(true);

    expect(await playerB.probe!.nextEvent()).toEqual({
      event: 'gone',
      data: '{}',
    });
    expect(await playerB.probe!.nextEvent()).toBeNull();
    expect(
      await statusFor(
        fixture.cookie('playerB'),
        fixture.setup.party.id,
        '203.0.113.212',
      ),
    ).toBe(401);
  });

  it('переименование участника будит мета- и ростер-темы', async () => {
    const gm = await fixture.open('gm');
    const player = await fixture.open('playerA');
    await expectPartyReady(gm.probe);
    await expectPartyReady(player.probe);

    const renamed = await updateUserProfile(
      fixture.setup.playerA.uid,
      fixture.setup.playerA.username,
      'Кай Новый',
    );
    expect(renamed.success).toBe(true);
    for (const stream of [gm, player]) {
      const changed = await stream.probe!.nextEvent();
      expect(changed?.event).toBe('changed');
      const payload = JSON.parse(changed!.data!) as { topics: string[] };
      expect(payload.topics).toEqual(
        expect.arrayContaining(['party.meta', 'party.roster']),
      );
    }
    expect(await nextEventWithin(player.probe!, 100)).toBeNull();
  });
});
