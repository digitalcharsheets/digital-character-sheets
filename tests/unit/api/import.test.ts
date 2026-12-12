/**
 * POST /api/import: полный round-trip 4.0 — новые id, карта старых id для
 * грантов, восстановление документов/журнала, повторный импорт = копия,
 * per-table без листов даёт warning, старый 3.0 продолжает работать.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as exportGet } from '@/app/api/export/route';
import { POST as importPost } from '@/app/api/import/route';
import { buildBackupExport, buildTableExport } from '@/lib/export-utils';
import { setModuleEnabled, setModuleStatus } from '@/lib/game-catalog';
import { createNote, createSession, createShared } from '@/lib/parties/docs';
import {
  createPartyScene,
  getPartyScene,
  listPartyScenes,
  updatePartyScene,
} from '@/lib/parties/scenes';
import { createParty, readPartyRecord, updateParty } from '@/lib/parties/store';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';
import {
  resetWriteSeqGuard,
  saveCharacterToServer,
} from '@/lib/server-storage';
import { DEFAULT_SHARE_PERMISSIONS } from '@/lib/share-permissions';

import { makeCharacter, removeDir, useTempDataDir } from '@tests/support';
import { registerAs } from '@tests/support/api-auth';
import { jsonRequest, req } from '@tests/support/http';
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';
import { makeShape, makeToken } from '@tests/support/party-scenes';
import { makePortableTable } from '@tests/support/table-fixtures';

const IMPORT_URL = 'http://localhost/api/import';
const EXPORT_URL = 'http://localhost/api/export';
const date = new Date('2026-12-10T00:00:00.000Z');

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

/** Стол владельца с грантом на его лист, заметкой, раздаткой и журналом. */
async function seedOwnerData(uid: string) {
  await saveCharacterToServer(
    uid,
    makeCharacter(PARTY_TEST_SYSTEM, { id: 'char-a', name: 'Мастер' }),
  );
  const party = await createParty({
    name: 'Стол мастера',
    description: 'Кампания',
    systemId: PARTY_TEST_SYSTEM,
    ownerUid: uid,
    ownerDisplayName: 'Master',
  });
  const owner = party.members[0];
  await updateParty(party.id, (current) => ({
    ...current,
    grants: [
      {
        id: 'g_0123456789',
        memberId: owner.id,
        characterId: 'char-a',
        mode: 'summary',
        permissions: { ...DEFAULT_SHARE_PERMISSIONS },
        kind: 'npc',
        active: false,
        visibleToPlayers: true,
        updatedAt: current.updatedAt,
      },
    ],
  }));
  await createNote(party, uid, {
    title: 'Подготовка',
    body: 'Секрет',
    tag: 'prep',
  });
  await createShared(party, uid, {
    title: 'Раздатка',
    body: 'Игрокам',
    kind: 'handout',
    visibility: 'all',
  });
  await createSession(party, uid, {
    title: 'Сессия 1',
    date: '2026-12-01',
    recap: 'Играли',
    gmNotes: 'Только мастеру',
    attendance: [owner.id],
    xp: 150,
  });
  return party;
}

async function exportAs(cookie: string, query: string) {
  const res = await exportGet(req(`${EXPORT_URL}${query}`, 'GET', { cookie }));
  expect(res.status).toBe(200);
  return res.json();
}

function importAs(cookie: string, payload: unknown) {
  return importPost(jsonRequest(IMPORT_URL, 'POST', payload, { cookie }));
}

describe('POST /api/import', () => {
  it('без сессии — 401, битый конверт — 400', async () => {
    const noSession = await importPost(jsonRequest(IMPORT_URL, 'POST', {}));
    expect(noSession.status).toBe(401);

    const owner = await registerAs('imp-invalid');
    const bad = await importAs(owner.cookie, { metadata: {} });
    expect(bad.status).toBe(400);
  });

  it('полный бэкап: новые id, гранты по карте, документы и журнал', async () => {
    const owner = await registerAs('imp-owner');
    const party = await seedOwnerData(owner.uid);
    const character = await exportAs(owner.cookie, '?characterId=char-a');
    const table = await exportAs(owner.cookie, `?tableId=${party.id}`);

    const backup = buildBackupExport([character], {
      account: 'imp-owner',
      tables: [table],
      now: date,
    });

    const second = await registerAs('imp-second');
    const res = await importAs(second.cookie, backup);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.success).toBe(true);
    expect(body.kind).toBe('backup');
    expect(body.characters).toHaveLength(1);
    expect(body.tables).toHaveLength(1);
    expect(body.warnings).toEqual([{ code: 'copy_on_repeat' }]);

    const newCharacter = body.characters[0];
    expect(newCharacter.id).not.toBe('char-a');
    const newTable = body.tables[0];
    expect(newTable.id).not.toBe(party.id);

    // Импортированный стол у второго аккаунта: грант ссылается на новый лист.
    const imported = await exportAs(second.cookie, `?tableId=${newTable.id}`);
    expect(imported.grants).toEqual([
      expect.objectContaining({
        characterRef: newCharacter.id,
        mode: 'summary',
        kind: 'npc',
        visibleToPlayers: true,
      }),
    ]);
    expect(imported.notes[0].title).toBe('Подготовка');
    expect(imported.shared[0].title).toBe('Раздатка');
    expect(imported.journal[0].gmNotes).toBe('Только мастеру');
    expect(imported.journal[0].attended).toBe(true);
    expect(imported.journal[0].xp).toBe(150);

    const raw = JSON.stringify(imported);
    expect(raw).not.toContain(owner.uid);
    expect(raw).not.toContain(second.uid);
    expect(raw).not.toMatch(/"m_[0-9A-Z]{10}"/);
    expect(raw).not.toContain('invite');
  });

  it('повторный импорт создаёт копию, а не merge', async () => {
    const owner = await registerAs('imp-repeat');
    const party = await seedOwnerData(owner.uid);
    const table = await exportAs(owner.cookie, `?tableId=${party.id}`);

    const second = await registerAs('imp-repeat-second');
    const payload = buildTableExport(table, date);
    const first = await (await importAs(second.cookie, payload)).json();
    const again = await (await importAs(second.cookie, payload)).json();

    expect(first.tables).toHaveLength(1);
    expect(again.tables).toHaveLength(1);
    expect(again.tables[0].id).not.toBe(first.tables[0].id);
  });

  it('per-table без листов: стол создан, грант не восстановлен с warning', async () => {
    const owner = await registerAs('imp-single');
    const party = await seedOwnerData(owner.uid);
    const table = await exportAs(owner.cookie, `?tableId=${party.id}`);

    const second = await registerAs('imp-single-second');
    const res = await importAs(second.cookie, buildTableExport(table, date));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.characters).toEqual([]);
    expect(body.tables).toHaveLength(1);
    expect(body.warnings).toContainEqual({
      code: 'grants_unresolved',
      params: { name: 'Стол мастера', count: 1 },
    });
  });

  it('старый 3.0-конверт с листом продолжает импортироваться', async () => {
    const second = await registerAs('imp-legacy');
    const payload = {
      metadata: {
        appName: 'Digital Character Sheets',
        format: 'dcs-export',
        version: '3.0',
        kind: 'character',
        exportDate: date.toISOString(),
        characterCount: 1,
      },
      character: makeCharacter(PARTY_TEST_SYSTEM, { name: 'Старый лист' }),
    };

    const res = await importAs(second.cookie, payload);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.characters).toHaveLength(1);
    expect(body.tables).toEqual([]);
  });

  it('слишком большой стол — 413, а не усечение', async () => {
    const user = await registerAs('imp-large');
    const bigDoc = { title: 'Огромная заметка', body: 'x'.repeat(50_000) };
    const table = makePortableTable({
      grants: [],
      notes: Array.from({ length: 100 }, (_, index) => ({
        ...bigDoc,
        title: `Заметка ${index + 1}`,
      })),
      shared: Array.from({ length: 100 }, (_, index) => ({
        ...bigDoc,
        title: `Раздатка ${index + 1}`,
        kind: 'handout' as const,
        visibility: 'all' as const,
      })),
    });

    const res = await importAs(user.cookie, buildTableExport(table, date));
    expect(res.status).toBe(413);
    expect((await res.json()).reason).toBe('payload_too_large');
  });
});

describe('каталог редакций при импорте стола', () => {
  it('стол отключённого плагина не создаётся', async () => {
    const owner = await registerAs('imp-disabled');
    const party = await seedOwnerData(owner.uid);
    const table = await exportAs(owner.cookie, `?tableId=${party.id}`);
    await setModuleEnabled(PARTY_TEST_SYSTEM, false);

    const second = await registerAs('imp-disabled-second');
    const body = await (
      await importAs(second.cookie, buildTableExport(table, date))
    ).json();

    expect(body.tables).toEqual([]);
    expect(body.warnings).toContainEqual({
      code: 'table_module_disabled',
      params: { name: 'Стол мастера' },
    });
  });

  it('стол скрытой редакции не создаётся для обычной роли', async () => {
    const owner = await registerAs('imp-hidden');
    const party = await seedOwnerData(owner.uid);
    const table = await exportAs(owner.cookie, `?tableId=${party.id}`);
    await setModuleStatus(PARTY_TEST_SYSTEM, 'hidden');

    const second = await registerAs('imp-hidden-second');
    const body = await (
      await importAs(second.cookie, buildTableExport(table, date))
    ).json();

    expect(body.tables).toEqual([]);
    expect(body.warnings).toContainEqual({
      code: 'table_module_forbidden',
      params: { name: 'Стол мастера' },
    });
  });

  it('неизвестная редакция не создаёт стол', async () => {
    const owner = await registerAs('imp-unknown');
    const party = await seedOwnerData(owner.uid);
    const table = await exportAs(owner.cookie, `?tableId=${party.id}`);
    const payload = buildBackupExport([], { tables: [table], now: date });
    payload.tables[0].systemId = 'missing-plugin';

    const second = await registerAs('imp-unknown-second');
    const body = await (await importAs(second.cookie, payload)).json();

    expect(body.tables).toEqual([]);
    expect(body.warnings).toContainEqual({
      code: 'table_invalid',
      params: { name: 'Стол мастера' },
    });
  });
});

describe('сцены в полном бэкапе', () => {
  it('переносит сцены, папку, активную и мапит NPC-токен на новый лист', async () => {
    const owner = await registerAs('imp-scenes');
    const party = await seedOwnerData(owner.uid);
    const scene = await createPartyScene(party, owner.uid, {
      name: 'Мост',
      grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
      background: 'stone-dark',
    });
    await updatePartyScene(
      party,
      owner.uid,
      scene.id,
      {
        primitives: [makeShape('sp_0123456789', 'floor')],
        tokens: [
          {
            ...makeToken('tk_0123456789'),
            kind: 'npc',
            characterId: 'char-a',
            memberId: undefined,
          },
        ],
        visibleToPlayers: true,
        folder: 'Акт I',
      },
      scene.rev,
    );

    const character = await exportAs(owner.cookie, '?characterId=char-a');
    const table = await exportAs(owner.cookie, `?tableId=${party.id}`);
    expect(table.scenes).toHaveLength(1);
    const backup = buildBackupExport([character], {
      tables: [table],
      now: date,
    });

    const second = await registerAs('imp-scenes-second');
    const body = await (await importAs(second.cookie, backup)).json();
    expect(body.tables).toHaveLength(1);
    const importedParty = (await readPartyRecord(body.tables[0].id))!;
    const list = await listPartyScenes(importedParty, second.uid);
    expect(list.scenes).toHaveLength(1);
    expect(importedParty.activeSceneId).toBe(list.scenes[0].id);

    const detail = await getPartyScene(
      importedParty,
      second.uid,
      list.scenes[0].id,
    );
    expect(detail.primitives).toHaveLength(1);
    expect(detail.visibleToPlayers).toBe(true);
    expect(detail.folder).toBe('Акт I');
    expect(detail.tokens[0]).toMatchObject({
      kind: 'npc',
      characterId: body.characters[0].id,
    });
  });
});
