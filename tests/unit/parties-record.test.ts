import path from 'path';

import { describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import {
  createPartyRecord,
  normalizePartyRecord,
  PartyValidationError,
  type PartyRecordV1,
} from '@/lib/parties';
import { getPartiesDir, getPartyDir, getPartyFile } from '@/lib/storage';
import {
  isGrantId,
  isMemberId,
  isPartyId,
  newGrantId,
  newMemberId,
  newPartyId,
} from '@/lib/storage/shared';

const NOW = Date.parse('2026-05-12T18:00:00.000Z');
const NOW_ISO = new Date(NOW).toISOString();
/** Не настоящая редакция: запись партии не знает игр, id проверяется как строка. */
const SYSTEM_ID = 'test-system';

function rawRecord(): PartyRecordV1 {
  return createPartyRecord({
    name: 'Каликс',
    systemId: SYSTEM_ID,
    ownerUid: newUid(),
    ownerDisplayName: 'Master',
    nowMs: NOW,
  });
}

describe('идентификаторы партии', () => {
  it('выдаёт Crockford base32 с префиксами и отвергает чужие id', () => {
    const partyId = newPartyId();
    expect(partyId).toMatch(/^p_[0-9A-HJKMNP-TV-Z]{10}$/);
    expect(isPartyId(partyId)).toBe(true);
    expect(isPartyId(partyId.slice(0, -1))).toBe(false);
    expect(isPartyId('p_lower00000')).toBe(false);
    expect(isPartyId('../party')).toBe(false);

    expect(isMemberId(newMemberId())).toBe(true);
    expect(isGrantId(newGrantId())).toBe(true);
    expect(isMemberId(newGrantId())).toBe(false);
  });

  it('не пускает небезопасный id в путь', () => {
    expect(getPartyDir('../users')).toBeNull();
    expect(getPartyFile('p_000000000')).toBeNull();
    expect(getPartyFile('p_0000000000/../user')).toBeNull();
    const file = getPartyFile(newPartyId());
    expect(file).toBeTruthy();
    expect(file!.startsWith(path.join(getPartiesDir(), path.sep))).toBe(true);
  });
});

describe('createPartyRecord', () => {
  it('валидирует имя, описание, редакцию и владельца', () => {
    const base = {
      name: 'Стол',
      systemId: SYSTEM_ID,
      ownerUid: newUid(),
      ownerDisplayName: 'Master',
    };
    expect(() => createPartyRecord({ ...base, name: '   ' })).toThrow(
      /invalid_name/,
    );
    expect(() => createPartyRecord({ ...base, name: 'x'.repeat(81) })).toThrow(
      /invalid_name/,
    );
    expect(() =>
      createPartyRecord({ ...base, description: 'x'.repeat(501) }),
    ).toThrow(/invalid_description/);
    expect(() => createPartyRecord({ ...base, systemId: '' })).toThrow(
      /invalid_system/,
    );
    expect(() => createPartyRecord({ ...base, ownerUid: 'nope' })).toThrow(
      /invalid_owner/,
    );
    expect(() =>
      createPartyRecord({
        ...base,
        settings: { defaultGrant: { permissions: { nope: true } } },
      }),
    ).toThrow(PartyValidationError);
  });

  it('начинает версии с единицы и создаёт владельца-gm', () => {
    const party = rawRecord();
    expect(party.v).toBe(5);
    expect(party.rev).toBe(1);
    expect(party.grantsRev).toBe(1);
    expect(party.members).toHaveLength(1);
    expect(party.members[0]).toMatchObject({ role: 'gm' });
    expect(party.members[0].uid).toBe(party.ownerUid);
    expect(party.members[0].id).not.toBe(party.ownerUid);
  });
});

describe('normalizePartyRecord', () => {
  it('отбрасывает битые и дублирующиеся гранты, оставляя один active', () => {
    const created = rawRecord();
    const memberId = created.members[0].id;
    const base = {
      memberId,
      characterId: 'char-a',
      mode: 'sheet',
      permissions: { notes: false },
      kind: 'pc',
      active: false,
      visibleToPlayers: false,
      updatedAt: NOW_ISO,
    };
    const raw = {
      ...JSON.parse(JSON.stringify(created)),
      extra: 'должно исчезнуть',
      grants: [
        { ...base, id: newGrantId(), active: true },
        // дубль пары (member, character) — отбрасывается
        { ...base, id: newGrantId() },
        // ссылка на несуществующего участника — отбрасывается
        { ...base, id: newGrantId(), memberId: 'm_0000000000' },
        // второй active у участника снимается
        {
          ...base,
          id: newGrantId(),
          characterId: 'char-c',
          active: true,
        },
      ],
    };

    const normalized = normalizePartyRecord(raw)!;
    expect(normalized).not.toHaveProperty('extra');
    expect(normalized.grants).toHaveLength(2);
    expect(normalized.grants[0]).toMatchObject({
      characterId: 'char-a',
      active: true,
    });
    expect(normalized.grants[1]).toMatchObject({
      characterId: 'char-c',
      active: false,
    });
    expect(normalized.grants[0].permissions).toMatchObject({
      notes: false,
      quests: true,
    });
  });

  it('требует gm-владельца и терпит отсутствующее описание', () => {
    const created = rawRecord();
    const raw = JSON.parse(JSON.stringify(created));
    delete raw.description;
    raw.members = [
      {
        ...raw.members[0],
        uid: newUid(),
        role: 'player',
      },
    ];
    expect(normalizePartyRecord(raw)).toBeNull();

    const valid = JSON.parse(JSON.stringify(created));
    delete valid.description;
    const normalized = normalizePartyRecord(valid)!;
    expect(normalized.description).toBe('');
  });

  it('принимает только текущую версию записи', () => {
    const created = rawRecord();
    expect(normalizePartyRecord(JSON.parse(JSON.stringify(created)))).not.toBe(
      null,
    );

    const previous = JSON.parse(JSON.stringify(created));
    previous.v = 1;
    expect(normalizePartyRecord(previous)).toBeNull();

    // v4 (0.57) без флага видимости локаций и v3 (0.52) без холста рантайм
    // не читает: только data:upgrade.
    const v4 = JSON.parse(JSON.stringify(created));
    v4.v = 4;
    expect(normalizePartyRecord(v4)).toBeNull();
    const v3 = JSON.parse(JSON.stringify(created));
    v3.v = 3;
    expect(normalizePartyRecord(v3)).toBeNull();

    const future = JSON.parse(JSON.stringify(created));
    future.v = 6;
    expect(normalizePartyRecord(future)).toBeNull();
  });

  it('не сохраняет удалённые поля и читает необязательные с дефолтами', () => {
    const created = rawRecord();
    const raw = JSON.parse(JSON.stringify(created));
    raw.initiative = {
      round: 2,
      turnTokenId: null,
      entries: [{ tokenId: 'tk_0123456789', value: 15 }],
    };
    delete raw.scenesRev;

    const normalized = normalizePartyRecord(raw)!;
    expect(normalized).not.toHaveProperty('initiative');
    expect(normalized.scenesRev).toBe(0);
  });
});

describe('настройки видимости', () => {
  it('новые поля имеют дефолты и читаются из записей без части полей', () => {
    const created = rawRecord();
    expect(created.settings).toMatchObject({
      playersSeeRoster: true,
      playersSeeOtherCharacters: false,
      playersSeeHandouts: true,
      playersSeeJournal: true,
    });

    // Запись без части полей настроек: чтение не падает и подставляет
    // безопасные значения — чужие персонажи скрыты, раздатки и журнал видны.
    const old = JSON.parse(JSON.stringify(created));
    delete old.settings.playersSeeOtherCharacters;
    delete old.settings.playersSeeHandouts;
    delete old.settings.playersSeeJournal;
    expect(normalizePartyRecord(old)!.settings).toMatchObject({
      playersSeeRoster: true,
      playersSeeOtherCharacters: false,
      playersSeeHandouts: true,
      playersSeeJournal: true,
    });
    // P0-009: запись без поля defaultGrant получает безопасный «всё снято»,
    // а не полный доступ.
    const noGrant = JSON.parse(JSON.stringify(created));
    delete noGrant.settings.defaultGrant;
    expect(normalizePartyRecord(noGrant)!.settings.defaultGrant).toEqual({
      mode: 'sheet',
      permissions: {
        notes: false,
        sheetNotes: false,
        backstory: false,
        quests: false,
      },
    });
  });

  it('строгий разбор тела PATCH отклоняет не-булевы значения', () => {
    const base = {
      name: 'Стол',
      systemId: SYSTEM_ID,
      ownerUid: newUid(),
      ownerDisplayName: 'Master',
    };
    expect(() =>
      createPartyRecord({
        ...base,
        settings: { playersSeeHandouts: 'yes' },
      }),
    ).toThrow(PartyValidationError);
    expect(() =>
      createPartyRecord({
        ...base,
        settings: { playersSeeOtherCharacters: 1 },
      }),
    ).toThrow(PartyValidationError);

    // Явные true/false сохраняются, отсутствующие — дефолты.
    const record = createPartyRecord({
      ...base,
      settings: { playersSeeOtherCharacters: true, playersSeeJournal: false },
    });
    expect(record.settings).toMatchObject({
      playersSeeRoster: true,
      playersSeeOtherCharacters: true,
      playersSeeHandouts: true,
      playersSeeJournal: false,
    });
  });
});
