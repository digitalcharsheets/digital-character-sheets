/**
 * GET /api/export?tableId= — owner-only переносимый стол: без uid, участников,
 * чужих грантов и invite hash; участник получает 403, не-участник — 404.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as exportGet } from '@/app/api/export/route';
import { createNote, createSession, createShared } from '@/lib/parties/docs';
import type { PartyRecordV1 } from '@/lib/parties/record';
import { createParty, updateParty } from '@/lib/parties/store';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';
import { resetWriteSeqGuard } from '@/lib/server-storage';
import { DEFAULT_SHARE_PERMISSIONS } from '@/lib/share-permissions';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { req } from '@tests/support/http';
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';
import { archiveAs, setupParty } from '@tests/support/party-http';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  resetWriteSeqGuard();
  resetAuthRateLimits();
});

afterEach(() => {
  removeDir(dataDir);
  resetWriteSeqGuard();
});

const OWNER_GRANT_ID = 'g_0123456789';
const PLAYER_GRANT_ID = 'g_ABCDEFGHJK';

function memberOf(party: PartyRecordV1, uid: string) {
  const member = party.members.find((entry) => entry.uid === uid);
  if (!member) throw new Error(`нет участника ${uid} в фикстуре стола`);
  return member;
}

/** Стол с документами и двумя грантами: владельца (виден) и игрока (нет). */
async function seedTable(prefix: string) {
  const setup = await setupParty(prefix);
  const owner = memberOf(setup.party, setup.gm.uid);
  const player = memberOf(setup.party, setup.player.uid);
  const updatedAt = setup.party.updatedAt;

  await updateParty(setup.party.id, (current) => ({
    ...current,
    grants: [
      {
        id: OWNER_GRANT_ID,
        memberId: owner.id,
        characterId: 'gm-sheet',
        mode: 'summary',
        permissions: { ...DEFAULT_SHARE_PERMISSIONS },
        kind: 'npc',
        active: false,
        visibleToPlayers: true,
        updatedAt,
      },
      {
        id: PLAYER_GRANT_ID,
        memberId: player.id,
        characterId: 'player-sheet',
        mode: 'sheet',
        permissions: { ...DEFAULT_SHARE_PERMISSIONS },
        kind: 'pc',
        active: true,
        visibleToPlayers: false,
        updatedAt,
      },
    ],
  }));

  await createNote(setup.party, setup.gm.uid, {
    title: 'Подготовка',
    body: 'Секрет мастера',
    tag: 'prep',
  });
  await createShared(setup.party, setup.gm.uid, {
    title: 'Только игроку',
    body: 'Раздатка',
    kind: 'note',
    visibility: [player.id],
  });
  await createSession(setup.party, setup.gm.uid, {
    title: 'Сессия 1',
    date: '2026-11-01',
    recap: 'Играли',
    gmNotes: 'GM only',
    attendance: [owner.id, player.id],
    xp: 100,
  });

  return { ...setup, owner, player };
}

function exportUrl(partyId: string) {
  return `http://localhost/api/export?tableId=${encodeURIComponent(partyId)}`;
}

describe('/api/export?tableId=', () => {
  it('без сессии — 401, битый id — 400', async () => {
    const noSession = await exportGet(req(exportUrl('p_0123456789')));
    expect(noSession.status).toBe(401);

    const badId = await exportGet(
      req(exportUrl('../etc/passwd'), 'GET', await registration()),
    );
    expect(badId.status).toBe(400);
  });

  it('владелец получает стол без uid, участников и чужих грантов', async () => {
    const seeded = await seedTable('exp-owner');
    const res = await exportGet(
      req(exportUrl(seeded.party.id), 'GET', { cookie: seeded.gmCookie }),
    );
    expect(res.status).toBe(200);

    const table = (await res.json()) as Record<string, unknown>;
    expect(table.name).toBe(seeded.party.name);
    expect(table.systemId).toBe(seeded.party.systemId);

    const grants = table.grants as Array<{ characterRef: string }>;
    expect(grants.map((grant) => grant.characterRef)).toEqual(['gm-sheet']);

    const notes = table.notes as Array<{ title: string }>;
    expect(notes[0].title).toBe('Подготовка');
    const shared = table.shared as Array<{ visibility: string }>;
    expect(shared[0].visibility).toBe('restricted');
    const journal = table.journal as Array<{
      gmNotes?: string;
      attended: boolean;
    }>;
    expect(journal[0].gmNotes).toBe('GM only');
    expect(journal[0].attended).toBe(true);

    const json = JSON.stringify(table);
    expect(json).not.toContain(seeded.gm.uid);
    expect(json).not.toContain(seeded.player.uid);
    expect(json).not.toContain(seeded.owner.id);
    expect(json).not.toContain(seeded.player.id);
    expect(json).not.toMatch(/"m_[0-9A-Z]{10}"/);
    expect(json).not.toMatch(/"g_[0-9A-Z]{10}"/);
    expect(json).not.toContain('invite');
    expect(json).not.toContain('hash');
    expect(json).not.toContain('ownerUid');
    expect(json).not.toContain('archivedBy');
  });

  it('участник без владения — 403, не-участник — 404', async () => {
    const seeded = await seedTable('exp-access');

    const player = await exportGet(
      req(exportUrl(seeded.party.id), 'GET', { cookie: seeded.playerCookie }),
    );
    expect(player.status).toBe(403);
    expect((await player.json()).reason).toBe('gm_required');

    const outsider = await register('exp-outsider');
    const stranger = await exportGet(
      req(exportUrl(seeded.party.id), 'GET', cookieFor(outsider.uid)),
    );
    expect(stranger.status).toBe(404);
    expect((await stranger.json()).reason).toBe('not_found');
  });

  it('?tables=1 отдаёт только owner-столы', async () => {
    const seeded = await seedTable('exp-list');
    await createParty({
      name: 'Второй стол',
      systemId: PARTY_TEST_SYSTEM,
      ownerUid: seeded.gm.uid,
      ownerDisplayName: 'Master',
    });

    const owner = await exportGet(
      req('http://localhost/api/export?tables=1', 'GET', {
        cookie: seeded.gmCookie,
      }),
    );
    expect(owner.status).toBe(200);
    const tables = (await owner.json()) as Array<{ name: string }>;
    expect(tables).toHaveLength(2);
    const raw = JSON.stringify(tables);
    expect(raw).not.toContain(seeded.gm.uid);
    expect(raw).not.toContain(seeded.player.uid);
    expect(raw).not.toMatch(/"m_[0-9A-Z]{10}"/);

    // Игрок владеет только чужим членством: его бэкап пуст, а не 403.
    const player = await exportGet(
      req('http://localhost/api/export?tables=1', 'GET', {
        cookie: seeded.playerCookie,
      }),
    );
    expect(player.status).toBe(200);
    expect(await player.json()).toEqual([]);
  });

  it('?tables=1 без сессии — 401', async () => {
    const res = await exportGet(req('http://localhost/api/export?tables=1'));
    expect(res.status).toBe(401);
  });

  it('архивный стол экспортируется владельцем с archivedAt', async () => {
    const seeded = await seedTable('exp-archive');
    const archived = await archiveAs(seeded.gmCookie, seeded.party.id);
    expect(archived.status).toBe(200);

    const res = await exportGet(
      req(exportUrl(seeded.party.id), 'GET', { cookie: seeded.gmCookie }),
    );
    expect(res.status).toBe(200);
    const table = (await res.json()) as { archivedAt?: string };
    expect(typeof table.archivedAt).toBe('string');
  });
});

/** Сессия нужна только для проверки id: регистрируем отдельный аккаунт. */
async function registration(): Promise<Record<string, string>> {
  const user = await register('exp-invalid');
  return cookieFor(user.uid);
}
