import fs from 'fs';
import path from 'path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import {
  assertPartyDirFits,
  createParty,
  createPartyRecord,
  listPartyRecords,
  PARTY_LIMITS,
  partyDirBytes,
  readPartyRecord,
  updateParty,
  type PartyRecordV1,
} from '@/lib/parties';
import {
  getDataDir,
  getPartiesDir,
  getPartyDir,
  getPartyFile,
} from '@/lib/storage';
import { newMemberId, newPartyId } from '@/lib/storage/shared';

import { readJson, removeDir, useTempDataDir } from '@tests/support';

const NOW = Date.parse('2026-05-12T18:00:00.000Z');
const NOW_ISO = new Date(NOW).toISOString();
/** Не настоящая редакция: запись партии не знает игр, id проверяется как строка. */
const SYSTEM_ID = 'test-system';

let dataDir: string;
let ownerUid: string;

function rawRecord(uid = ownerUid, name = 'Каликс'): PartyRecordV1 {
  return createPartyRecord({
    name,
    systemId: SYSTEM_ID,
    ownerUid: uid,
    ownerDisplayName: 'Master',
    nowMs: NOW,
  });
}

function writeRecord(record: PartyRecordV1): void {
  const dir = getPartyDir(record.id);
  const file = getPartyFile(record.id);
  if (!dir || !file) throw new Error('unexpected party id');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(record));
}

function addMember(party: PartyRecordV1, displayName: string): PartyRecordV1 {
  return {
    ...party,
    members: [
      ...party.members,
      {
        id: newMemberId(),
        uid: newUid(),
        role: 'player',
        displayName,
        joinedAt: NOW_ISO,
      },
    ],
  };
}

beforeEach(() => {
  dataDir = useTempDataDir();
  ownerUid = newUid();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('createParty', () => {
  it('создаёт party.json с владельцем-gm и настройками по умолчанию', async () => {
    const party = await createParty({
      name: '  Каликс  ',
      description: 'Нижний улей',
      systemId: SYSTEM_ID,
      ownerUid,
      ownerDisplayName: 'Master',
      nowMs: NOW,
    });

    expect(party.id).toMatch(/^p_/);
    expect(party.name).toBe('Каликс');
    expect(party.v).toBe(4);
    expect(party.rev).toBe(1);
    expect(party.grantsRev).toBe(1);
    expect(party.settings.playersSeeRoster).toBe(true);
    expect(party.settings.defaultGrant.mode).toBe('sheet');
    // P0-009: реальный defaultGrant нового стола — все четыре раздела сняты.
    expect(party.settings.defaultGrant.permissions).toEqual({
      notes: false,
      sheetNotes: false,
      backstory: false,
      quests: false,
    });
    expect(party.grants).toEqual([]);
    expect(party.invite).toBeNull();
    expect(party.members).toHaveLength(1);
    expect(party.members[0]).toMatchObject({
      uid: ownerUid,
      role: 'gm',
      displayName: 'Master',
    });

    const file = getPartyFile(party.id)!;
    expect(readJson<PartyRecordV1>(file)).toMatchObject({
      v: 4,
      id: party.id,
      ownerUid,
      rev: 1,
    });
    expect(await readPartyRecord(party.id)).toEqual(party);

    // uid владельца остаётся только в записи на диске, но не в id участника.
    expect(party.members[0].id).not.toBe(ownerUid);
    const listed = await listPartyRecords();
    expect(listed.map((item) => item.id)).toEqual([party.id]);
  });

  it('принимает строгие настройки стола', async () => {
    const party = await createParty({
      name: 'Стол',
      systemId: SYSTEM_ID,
      ownerUid,
      ownerDisplayName: 'Master',
      settings: {
        playersSeeRoster: false,
        defaultGrant: {
          mode: 'summary',
          permissions: { notes: false },
        },
      },
      nowMs: NOW,
    });
    expect(party.settings.playersSeeRoster).toBe(false);
    expect(party.settings.defaultGrant.mode).toBe('summary');
    expect(party.settings.defaultGrant.permissions).toMatchObject({
      notes: false,
      sheetNotes: true,
      backstory: true,
      quests: true,
    });
  });
});

describe('updateParty', () => {
  it('поднимает rev, пишет .bak и не даёт менять владельца', async () => {
    const created = await createParty({
      name: 'Стол',
      systemId: SYSTEM_ID,
      ownerUid,
      ownerDisplayName: 'Master',
      nowMs: NOW,
    });
    const file = getPartyFile(created.id)!;

    const first = await updateParty(
      created.id,
      (party) => ({ ...party, name: 'Новое имя' }),
      { nowMs: NOW + 1000 },
    );
    expect(first!.rev).toBe(2);
    expect(first!.updatedAt).toBe(new Date(NOW + 1000).toISOString());
    expect(first!.createdAt).toBe(created.createdAt);
    expect(readJson<PartyRecordV1>(`${file}.bak`).rev).toBe(1);

    const second = await updateParty(
      created.id,
      (party) => ({ ...party, description: 'Описание' }),
      { nowMs: NOW + 2000 },
    );
    expect(second!.rev).toBe(3);
    expect(readJson<PartyRecordV1>(`${file}.bak`).rev).toBe(2);

    await expect(
      updateParty(created.id, (party) => ({ ...party, ownerUid: newUid() })),
    ).rejects.toMatchObject({ code: 'invalid_record' });
  });

  it('возвращает null для несуществующей партии и ничего не пишет', async () => {
    const missing = newPartyId();
    expect(
      await updateParty(missing, (party) => ({ ...party, name: 'x' })),
    ).toBeNull();
    expect(fs.existsSync(getPartiesDir())).toBe(false);
  });

  it('сериализует одновременные правки одной партии', async () => {
    const created = await createParty({
      name: 'Стол',
      systemId: SYSTEM_ID,
      ownerUid,
      ownerDisplayName: 'Master',
      nowMs: NOW,
    });

    await Promise.all([
      updateParty(created.id, (party) => addMember(party, 'Первый')),
      updateParty(created.id, (party) => addMember(party, 'Второй')),
    ]);

    const stored = (await readPartyRecord(created.id))!;
    expect(stored.rev).toBe(3);
    expect(stored.members.map((member) => member.displayName)).toEqual([
      'Master',
      'Первый',
      'Второй',
    ]);
  });

  it('видит внешнюю правку и сбрасывает кэш после своей записи', async () => {
    const created = await createParty({
      name: 'Стол',
      systemId: SYSTEM_ID,
      ownerUid,
      ownerDisplayName: 'Master',
      nowMs: NOW,
    });
    expect((await readPartyRecord(created.id))!.name).toBe('Стол');

    // Внешний редактор пишет в тот же файл: подпись (size) меняется.
    const file = getPartyFile(created.id)!;
    fs.writeFileSync(
      file,
      JSON.stringify({ ...created, name: 'Имя извне, длиннее прежнего' }),
    );
    expect((await readPartyRecord(created.id))!.name).toBe(
      'Имя извне, длиннее прежнего',
    );

    await updateParty(created.id, (party) => ({ ...party, name: 'Своё' }));
    expect((await readPartyRecord(created.id))!.name).toBe('Своё');
  });
});

describe('битые файлы', () => {
  it('карантинит неразобранный party.json один раз и не скрывает другие', async () => {
    const broken = rawRecord();
    const healthy = rawRecord(ownerUid, 'Целый');
    writeRecord(broken);
    writeRecord(healthy);
    fs.writeFileSync(getPartyFile(broken.id)!, '{"v":2,');

    expect(await readPartyRecord(broken.id)).toBeNull();
    expect((await listPartyRecords()).map((party) => party.id)).toEqual([
      healthy.id,
    ]);

    const quarantineDir = path.join(getDataDir(), '.quarantine', 'parties');
    const copies = fs.readdirSync(quarantineDir);
    expect(
      copies.filter((name) => name.startsWith(`${broken.id}-`)),
    ).toHaveLength(1);
    const report = fs
      .readFileSync(
        path.join(getDataDir(), '.quarantine', 'report.jsonl'),
        'utf8',
      )
      .trim()
      .split('\n');
    expect(report).toHaveLength(1);
    expect(JSON.parse(report[0])).toMatchObject({
      kind: 'party',
      id: broken.id,
    });

    // Повторное чтение не плодит копии, оригинал остаётся на месте.
    expect(await readPartyRecord(broken.id)).toBeNull();
    expect(fs.readdirSync(quarantineDir)).toHaveLength(1);
    expect(fs.existsSync(getPartyFile(broken.id)!)).toBe(true);
  });

  it('не карантинит более новую версию записи', async () => {
    const created = await createParty({
      name: 'Стол',
      systemId: SYSTEM_ID,
      ownerUid,
      ownerDisplayName: 'Master',
      nowMs: NOW,
    });
    fs.writeFileSync(
      getPartyFile(created.id)!,
      JSON.stringify({ ...created, v: 5 }),
    );

    expect(await readPartyRecord(created.id)).toBeNull();
    expect(fs.existsSync(path.join(getDataDir(), '.quarantine'))).toBe(false);
  });

  it('отправляет в карантин запись прежней версии (v3 без холста)', async () => {
    const created = await createParty({
      name: 'Стол',
      systemId: SYSTEM_ID,
      ownerUid,
      ownerDisplayName: 'Master',
      nowMs: NOW,
    });
    fs.writeFileSync(
      getPartyFile(created.id)!,
      JSON.stringify({ ...created, v: 3 }),
    );

    expect(await readPartyRecord(created.id)).toBeNull();
    const quarantineDir = path.join(getDataDir(), '.quarantine', 'parties');
    expect(
      fs
        .readdirSync(quarantineDir)
        .some((name) => name.startsWith(`${created.id}-`)),
    ).toBe(true);
  });
});

describe('лимиты', () => {
  it('не даёт создать 21-ю партию владельца', async () => {
    for (let index = 0; index < 20; index += 1) {
      writeRecord(
        createPartyRecord({
          name: `Стол ${index}`,
          systemId: SYSTEM_ID,
          ownerUid,
          ownerDisplayName: 'Master',
          nowMs: NOW,
        }),
      );
    }

    await expect(
      createParty({
        name: 'Лишний',
        systemId: SYSTEM_ID,
        ownerUid,
        ownerDisplayName: 'Master',
      }),
    ).rejects.toMatchObject({ code: 'party_limit' });
  });

  it('не даёт превысить 50 членств в чужих столах', async () => {
    for (let index = 0; index < 50; index += 1) {
      const record = createPartyRecord({
        name: `Чужой ${index}`,
        systemId: SYSTEM_ID,
        ownerUid: newUid(),
        ownerDisplayName: 'Other GM',
        nowMs: NOW,
      });
      record.members.push({
        id: newMemberId(),
        uid: ownerUid,
        role: 'player',
        displayName: 'Player',
        joinedAt: NOW_ISO,
      });
      writeRecord(record);
    }

    await expect(
      createParty({
        name: 'Свой',
        systemId: SYSTEM_ID,
        ownerUid,
        ownerDisplayName: 'Master',
      }),
    ).rejects.toMatchObject({ code: 'membership_limit' });
  });
});

describe('квота каталога партии', () => {
  it('считает все файлы каталога, а не только party.json', async () => {
    const party = await createParty({
      name: 'Квота',
      systemId: SYSTEM_ID,
      ownerUid,
      ownerDisplayName: 'Master',
    });
    const dir = getPartyDir(party.id)!;
    fs.mkdirSync(path.join(dir, 'scenes'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'scenes', 'sc_0123456789.json'),
      'x'.repeat(4096),
    );

    const total = await partyDirBytes(party.id);
    expect(total).toBeGreaterThanOrEqual(4096);
    await expect(assertPartyDirFits(party.id, 0)).resolves.toBeUndefined();
    await expect(
      assertPartyDirFits(party.id, PARTY_LIMITS.partyDirBytes),
    ).rejects.toMatchObject({ code: 'record_too_large' });
  });
});
