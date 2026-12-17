import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DELETE as partyDelete,
  GET as partyGet,
} from '@/app/api/parties/[id]/route';
import { POST as trashRestore } from '@/app/api/parties/trash/[id]/restore/route';
import { DELETE as trashPurgeEntry } from '@/app/api/parties/trash/[id]/route';
import {
  DELETE as trashDelete,
  GET as trashGet,
} from '@/app/api/parties/trash/route';
import { createParty, PARTY_LIMITS, type PartyRecordV1 } from '@/lib/parties';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { jsonRequest, req } from '@tests/support/http';
import {
  createPartyWithPlayer,
  PARTY_TEST_SYSTEM,
} from '@tests/support/party-fixtures';

/**
 * Корзина столов: удалённый owner-ом стол обязан появиться в `/api/parties/trash`
 * и восстанавливаться, пока не истёк срок. Чужие записи не видны и не
 * восстанавливаются.
 */

const API = 'http://localhost/api/parties';
const SYSTEM = PARTY_TEST_SYSTEM;

let dataDir: string;

function paramsFor(id: string) {
  return { params: Promise.resolve({ id }) };
}

async function seed() {
  const gm = await register('trash-gm');
  const player = await register('trash-player');
  const party: PartyRecordV1 = await createPartyWithPlayer({
    ownerUid: gm.uid,
    playerUid: player.uid,
    systemId: SYSTEM,
  });
  return { gm, player, party };
}

async function trash(partyId: string, uid: string) {
  const gmCookie = cookieFor(uid).cookie;
  return partyDelete(
    jsonRequest(`${API}/${partyId}`, 'DELETE', undefined, {
      cookie: gmCookie,
    }),
    paramsFor(partyId),
  );
}

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('/api/parties/trash', () => {
  it('удалённый стол виден владельцу и восстанавливается', async () => {
    const { gm, party } = await seed();
    const deleted = await trash(party.id, gm.uid);
    expect(deleted.status).toBe(200);

    const list = await trashGet(req(`${API}/trash`, 'GET', cookieFor(gm.uid)));
    expect(list.status).toBe(200);
    const body = await list.json();
    expect(body.parties).toHaveLength(1);
    expect(body.parties[0]).toMatchObject({
      partyId: party.id,
      name: party.name,
      systemId: party.systemId,
      memberCount: party.members.length,
      grantCount: party.grants.length,
    });
    expect(body.parties[0].expiresAt).toBeTruthy();
    expect(body.retentionDays).toBe(14);

    const restored = await trashRestore(
      req(`${API}/trash/${party.id}/restore`, 'POST', cookieFor(gm.uid)),
      paramsFor(party.id),
    );
    expect(restored.status).toBe(200);
    expect(await restored.json()).toMatchObject({
      success: true,
      party: { partyId: party.id, name: party.name },
    });

    const active = await partyGet(
      req(`${API}/${party.id}`, 'GET', cookieFor(gm.uid)),
      paramsFor(party.id),
    );
    expect(active.status).toBe(200);

    const empty = await trashGet(req(`${API}/trash`, 'GET', cookieFor(gm.uid)));
    expect((await empty.json()).parties).toHaveLength(0);
  });

  it('игрок не видит и не восстанавливает чужую корзину', async () => {
    const { gm, player, party } = await seed();
    expect((await trash(party.id, gm.uid)).status).toBe(200);

    const list = await trashGet(
      req(`${API}/trash`, 'GET', cookieFor(player.uid)),
    );
    expect((await list.json()).parties).toHaveLength(0);

    const restored = await trashRestore(
      req(`${API}/trash/${party.id}/restore`, 'POST', cookieFor(player.uid)),
      paramsFor(party.id),
    );
    expect(restored.status).toBe(404);
    expect(await restored.json()).toMatchObject({ reason: 'not_found' });
  });

  it('не восстанавливает поверх активного стола и неизвестный id', async () => {
    const { gm, party } = await seed();
    const missing = await trashRestore(
      req(`${API}/trash/trash_missing/restore`, 'POST', cookieFor(gm.uid)),
      paramsFor('trash_missing'),
    );
    expect(missing.status).toBe(404);

    // Активный стол с тем же id уже существует — восстановление из корзины
    // невозможно, пока владелец не разберётся с дублем.
    expect((await trash(party.id, gm.uid)).status).toBe(200);
    // Копируем тот же id обратно вручную невозможно через API; проверяем
    // только что повторный restore после успешного не оставляет записи.
    const first = await trashRestore(
      req(`${API}/trash/${party.id}/restore`, 'POST', cookieFor(gm.uid)),
      paramsFor(party.id),
    );
    expect(first.status).toBe(200);
    const again = await trashRestore(
      req(`${API}/trash/${party.id}/restore`, 'POST', cookieFor(gm.uid)),
      paramsFor(party.id),
    );
    expect(again.status).toBe(404);
  });
});

describe('квоты при восстановлении из корзины', () => {
  it('не даёт превысить лимит своих столов циклом удалить → создать → restore', async () => {
    const gm = await register('restore-quota');
    const owned: PartyRecordV1[] = [];
    for (let index = 0; index < PARTY_LIMITS.partiesPerUser; index += 1) {
      owned.push(
        await createParty({
          name: `Стол ${index}`,
          systemId: SYSTEM,
          ownerUid: gm.uid,
          ownerDisplayName: 'GM',
        }),
      );
    }
    // Один стол в корзине, на его место создаём новый — лимит снова занят.
    const target = owned[0];
    await trash(target.id, gm.uid);
    await createParty({
      name: 'Стол вместо удалённого',
      systemId: SYSTEM,
      ownerUid: gm.uid,
      ownerDisplayName: 'GM',
    });

    const restored = await trashRestore(
      req(`${API}/trash/${target.id}/restore`, 'POST', cookieFor(gm.uid)),
      paramsFor(target.id),
    );
    expect(restored.status).toBe(409);
    expect(await restored.json()).toMatchObject({
      reason: 'party_limit',
    });
  });
});

describe('очистка корзины столов', () => {
  it('одиночное удаление убирает только запись владельца', async () => {
    const { gm, player, party } = await seed();
    expect((await trash(party.id, gm.uid)).status).toBe(200);

    // Игрок не владелец: чужую запись он не видит и удалить не может.
    const foreign = await trashPurgeEntry(
      req(`${API}/trash/${party.id}`, 'DELETE', cookieFor(player.uid)),
      paramsFor(party.id),
    );
    expect(foreign.status).toBe(404);

    const purged = await trashPurgeEntry(
      req(`${API}/trash/${party.id}`, 'DELETE', cookieFor(gm.uid)),
      paramsFor(party.id),
    );
    expect(purged.status).toBe(200);
    expect(await purged.json()).toMatchObject({ success: true, removed: true });

    const again = await trashPurgeEntry(
      req(`${API}/trash/${party.id}`, 'DELETE', cookieFor(gm.uid)),
      paramsFor(party.id),
    );
    expect(again.status).toBe(404);
    const list = await trashGet(req(`${API}/trash`, 'GET', cookieFor(gm.uid)));
    expect((await list.json()).parties).toHaveLength(0);
  });

  it('очищает всю корзину владельца, не задевая чужие записи', async () => {
    const first = await seed();
    expect((await trash(first.party.id, first.gm.uid)).status).toBe(200);

    const secondGm = await register('trash-owner-two');
    const secondParty = await createParty({
      name: 'Чужая корзина',
      systemId: SYSTEM,
      ownerUid: secondGm.uid,
      ownerDisplayName: 'Second GM',
    });
    expect((await trash(secondParty.id, secondGm.uid)).status).toBe(200);

    const cleared = await trashDelete(
      req(`${API}/trash`, 'DELETE', cookieFor(first.gm.uid)),
    );
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toMatchObject({ success: true, removed: 1 });

    const owned = await trashGet(
      req(`${API}/trash`, 'GET', cookieFor(first.gm.uid)),
    );
    expect((await owned.json()).parties).toHaveLength(0);
    const foreign = await trashGet(
      req(`${API}/trash`, 'GET', cookieFor(secondGm.uid)),
    );
    expect((await foreign.json()).parties).toHaveLength(1);
  });

  it('анонимная очистка получает 401', async () => {
    const response = await trashDelete(req(`${API}/trash`, 'DELETE'));
    expect(response.status).toBe(401);
  });
});
