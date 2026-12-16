/**
 * Архив стола через API: owner-only archive/restore, разделение списков
 * `GET /api/parties` и «?archived=1», метка `archivedBy` не покидает сервер,
 * архив не путается с корзиной. Домен вынесен из `parties.test.ts`, чтобы не
 * превышать лимит раскладки тестов и не смешивать CRUD с жизненным циклом.
 */

import fs from 'fs';
import path from 'path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as archiveRoute } from '@/app/api/parties/[id]/archive/route';
import {
  GET as partyGet,
  PATCH as partyPatch,
} from '@/app/api/parties/[id]/route';
import { DELETE as archiveClearRoute } from '@/app/api/parties/archive/route';
import { GET as partiesGet } from '@/app/api/parties/route';
import { createParty, readPartyRecord } from '@/lib/parties';
import { getPartyDir, getPartyTrashDir } from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { jsonRequest, req } from '@tests/support/http';
import {
  createPartyWithPlayer,
  PARTY_TEST_SYSTEM,
} from '@tests/support/party-fixtures';
import {
  archiveAs,
  deleteAs,
  paramsFor,
  PARTY_API,
  partyTrashEntries,
  partyUrl,
  restoreAs,
  setupParty,
} from '@tests/support/party-http';

const DAY_MS = 24 * 60 * 60 * 1000;

let dataDir: string;

/** Список `?archived` отдаёт только id: остальное проверяют другие тесты. */
async function listIds(cookie: string, query = ''): Promise<string[]> {
  const response = await partiesGet(
    req(`${PARTY_API}${query}`, 'GET', { cookie }),
  );
  expect(response.status).toBe(200);
  const body = await response.json();
  return body.parties.map((item: { id: string }) => item.id);
}

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('POST /api/parties/[id]/archive', () => {
  it('владелец архивирует: активный список скрывает, ?archived=1 показывает', async () => {
    const { gm, party, gmCookie, playerCookie } = await setupParty('archive');
    const active = await createParty({
      name: 'Активный стол',
      systemId: PARTY_TEST_SYSTEM,
      ownerUid: gm.uid,
      ownerDisplayName: gm.displayName,
    });
    const before = await readPartyRecord(party.id);
    if (!before) throw new Error('партия исчезла до архива');

    const response = await archiveAs(gmCookie, party.id);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      success: true,
      party: { id: party.id, role: 'gm' },
    });
    expect(body.party.archivedAt).toBeTypeOf('string');
    expect(body.party.rev).toBe(before.rev + 1);

    const stored = await readPartyRecord(party.id);
    expect(stored?.archivedAt).toBe(body.party.archivedAt);
    expect(stored?.archivedBy).toBe(gm.uid);

    // Мастер видит активный стол и не видит архивный в обычном списке.
    expect(await listIds(gmCookie)).toEqual([active.id]);
    expect(await listIds(gmCookie, '?archived=1')).toEqual([party.id]);
    // Игрок не участник активного стола: его активный список пуст, архив — тот.
    expect(await listIds(playerCookie)).toEqual([]);
    expect(await listIds(playerCookie, '?archived=1')).toEqual([party.id]);

    const detail = await partyGet(
      req(partyUrl(party.id), 'GET', { cookie: playerCookie }),
      paramsFor(party.id),
    );
    expect(detail.status).toBe(200);
    expect((await detail.json()).party.archivedAt).toBe(body.party.archivedAt);
  });

  it('повторные archive/restore — 409, восстановление снимает метку', async () => {
    const { gm, party, gmCookie } = await setupParty('archive');

    const notArchived = await restoreAs(gmCookie, party.id);
    expect(notArchived.status).toBe(409);
    expect(await notArchived.json()).toMatchObject({
      success: false,
      reason: 'party_not_archived',
    });

    expect((await archiveAs(gmCookie, party.id)).status).toBe(200);
    const again = await archiveAs(gmCookie, party.id);
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({
      reason: 'party_already_archived',
    });

    const archived = await readPartyRecord(party.id);
    expect(archived?.archivedBy).toBe(gm.uid);

    const restored = await restoreAs(gmCookie, party.id);
    expect(restored.status).toBe(200);
    const body = await restored.json();
    expect(body.party.archivedAt).toBeNull();
    expect(body.party.rev).toBe((archived?.rev ?? 0) + 1);

    const stored = await readPartyRecord(party.id);
    expect(stored?.archivedAt).toBeUndefined();
    expect(stored?.archivedBy).toBeUndefined();
  });

  it('игрок получает 403 gm_required, посторонний — 404 not_found', async () => {
    const { party, gmCookie, playerCookie } = await setupParty('archive');
    const stranger = await register('archive-stranger');
    const strangerCookie = cookieFor(stranger.uid).cookie;

    const playerArchive = await archiveAs(playerCookie, party.id);
    expect(playerArchive.status).toBe(403);
    expect(await playerArchive.json()).toMatchObject({ reason: 'gm_required' });

    const strangerArchive = await archiveAs(strangerCookie, party.id);
    expect(strangerArchive.status).toBe(404);
    expect(await strangerArchive.json()).toMatchObject({ reason: 'not_found' });

    expect((await archiveAs(gmCookie, party.id)).status).toBe(200);

    const playerRestore = await restoreAs(playerCookie, party.id);
    expect(playerRestore.status).toBe(403);
    expect(await playerRestore.json()).toMatchObject({ reason: 'gm_required' });

    const strangerRestore = await restoreAs(strangerCookie, party.id);
    expect(strangerRestore.status).toBe(404);
    expect(await strangerRestore.json()).toMatchObject({ reason: 'not_found' });

    const anonymous = await archiveRoute(
      req(partyUrl(party.id, '/archive'), 'POST'),
      paramsFor(party.id),
    );
    expect(anonymous.status).toBe(401);

    expect((await readPartyRecord(party.id))?.archivedAt).toBeTypeOf('string');
  });

  it('архив — не корзина: каталог остаётся, мутации 403 party_archived', async () => {
    const { party, gmCookie, playerCookie } = await setupParty('archive');
    expect((await archiveAs(gmCookie, party.id)).status).toBe(200);

    const partyDir = getPartyDir(party.id);
    if (!partyDir) throw new Error('неожиданный id партии');
    expect(fs.existsSync(partyDir)).toBe(true);
    expect(fs.existsSync(getPartyTrashDir())).toBe(false);

    // Участники по-прежнему читают карточку, но не пишут.
    for (const cookie of [gmCookie, playerCookie]) {
      const detail = await partyGet(
        req(partyUrl(party.id), 'GET', { cookie }),
        paramsFor(party.id),
      );
      expect(detail.status).toBe(200);
    }

    const patch = await partyPatch(
      jsonRequest(
        partyUrl(party.id),
        'PATCH',
        { name: 'После архива' },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(patch.status).toBe(403);
    expect(await patch.json()).toMatchObject({ reason: 'party_archived' });
  });
});

describe('DELETE /api/parties/archive', () => {
  it('очищает только свои архивные столы и уводит их в корзину', async () => {
    const gm = await register('clear-gm');
    const player = await register('clear-player');
    const gmCookie = cookieFor(gm.uid).cookie;
    const playerCookie = cookieFor(player.uid).cookie;

    const ownArchived = await createPartyWithPlayer({
      ownerUid: gm.uid,
      playerUid: player.uid,
      name: 'Мой архив',
    });
    const active = await createParty({
      name: 'Активный стол',
      systemId: PARTY_TEST_SYSTEM,
      ownerUid: gm.uid,
      ownerDisplayName: gm.displayName,
    });
    // Чужой архив, где gm — только игрок: очистка не должна его трогать.
    const foreignArchived = await createPartyWithPlayer({
      ownerUid: player.uid,
      playerUid: gm.uid,
      name: 'Чужой архив',
    });
    expect((await archiveAs(gmCookie, ownArchived.id)).status).toBe(200);
    expect((await archiveAs(playerCookie, foreignArchived.id)).status).toBe(
      200,
    );

    const response = await archiveClearRoute(
      req(`${PARTY_API}/archive`, 'DELETE', { cookie: gmCookie }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, removed: 1 });

    expect(await readPartyRecord(ownArchived.id)).toBeNull();
    expect(partyTrashEntries(ownArchived.id)).toHaveLength(1);
    expect(await readPartyRecord(active.id)).not.toBeNull();

    const foreign = await readPartyRecord(foreignArchived.id);
    expect(foreign?.archivedAt).toBeTypeOf('string');
    expect(await listIds(gmCookie, '?archived=1')).toEqual([
      foreignArchived.id,
    ]);
  });

  it('анонимная очистка получает 401', async () => {
    const response = await archiveClearRoute(
      req(`${PARTY_API}/archive`, 'DELETE'),
    );
    expect(response.status).toBe(401);
  });
});

describe('DELETE архивного стола', () => {
  it('уводит каталог в .trash/parties с meta.json на 14 дней', async () => {
    const { party, gmCookie } = await setupParty('archive');
    expect((await archiveAs(gmCookie, party.id)).status).toBe(200);

    const deleted = await deleteAs(gmCookie, party.id);
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toMatchObject({
      success: true,
      restoreDays: 14,
    });

    expect(await readPartyRecord(party.id)).toBeNull();
    const entries = partyTrashEntries(party.id);
    expect(entries).toHaveLength(1);
    expect(entries[0].startsWith(`${party.id}-`)).toBe(true);

    const meta = JSON.parse(
      fs.readFileSync(
        path.join(getPartyTrashDir(), entries[0], 'meta.json'),
        'utf8',
      ),
    ) as Record<string, unknown>;
    expect(meta).toMatchObject({
      version: 1,
      kind: 'party',
      partyId: party.id,
    });
    expect(meta.deletedAt).toBeTypeOf('string');
    expect(meta.expiresAt).toBeTypeOf('string');
    expect(
      Date.parse(meta.expiresAt as string) -
        Date.parse(meta.deletedAt as string),
    ).toBe(14 * DAY_MS);

    const gone = await partyGet(
      req(partyUrl(party.id), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(gone.status).toBe(404);
  });
});

describe('archivedBy остаётся на сервере', () => {
  it('uid и archivedBy не попадают ни в один ответ', async () => {
    const { gm, player, party, gmCookie } = await setupParty('archive');

    const archived = await archiveAs(gmCookie, party.id);
    expect(archived.status).toBe(200);
    const bodies: string[] = [await archived.text()];

    const archivedList = await partiesGet(
      req(`${PARTY_API}?archived=1`, 'GET', { cookie: gmCookie }),
    );
    bodies.push(await archivedList.text());

    const detail = await partyGet(
      req(partyUrl(party.id), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    bodies.push(await detail.text());

    const restored = await restoreAs(gmCookie, party.id);
    expect(restored.status).toBe(200);
    bodies.push(await restored.text());

    for (const raw of bodies) {
      expect(raw).not.toContain('archivedBy');
      expect(raw).not.toContain(gm.uid);
      expect(raw).not.toContain(player.uid);
    }
  });
});
