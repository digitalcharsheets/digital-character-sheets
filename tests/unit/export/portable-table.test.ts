/**
 * Переносимый стол: sanitizer владельца (без uid/участников/инвайта) и разбор
 * импортируемого стола (strict-валидация, warnings вместо тихой потери).
 */

import { describe, expect, it } from 'vitest';

import type { PartyRecordV1 } from '@/lib/parties';
import {
  parsePortableTable,
  toPortableTable,
  type PortableTableSource,
} from '@/lib/portable-table';
import {
  DEFAULT_SHARE_PERMISSIONS,
  type SharePermissions,
} from '@/lib/share-permissions';

import { makePortableTable } from '@tests/support/table-fixtures';

const OWNER_UID = '11111111-1111-4111-8111-111111111111';
const PLAYER_UID = '22222222-2222-4222-8222-222222222222';
const OWNER_MEMBER = 'm_0123456789';
const PLAYER_MEMBER = 'm_ABCDEFGHJK';
const INVITE_HASH = 'a'.repeat(64);

const permissions: SharePermissions = { ...DEFAULT_SHARE_PERMISSIONS };

function source(overrides: Partial<PartyRecordV1> = {}): PortableTableSource {
  const party: PartyRecordV1 = {
    v: 5,
    id: 'p_0123456789',
    name: 'Стол мастера',
    description: 'Кампания',
    systemId: 'test-system',
    ownerUid: OWNER_UID,
    createdAt: '2026-05-12T18:00:00.000Z',
    updatedAt: '2026-05-12T18:00:00.000Z',
    rev: 3,
    grantsRev: 2,
    scenesRev: 0,
    members: [
      {
        id: OWNER_MEMBER,
        uid: OWNER_UID,
        role: 'gm',
        displayName: 'Master',
        joinedAt: '2026-05-12T18:00:00.000Z',
      },
      {
        id: PLAYER_MEMBER,
        uid: PLAYER_UID,
        role: 'player',
        displayName: 'Player',
        joinedAt: '2026-05-12T18:00:00.000Z',
      },
    ],
    grants: [
      {
        id: 'g_0123456789',
        memberId: OWNER_MEMBER,
        characterId: 'char-a',
        mode: 'sheet',
        permissions,
        kind: 'pc',
        active: true,
        visibleToPlayers: false,
        updatedAt: '2026-05-12T18:00:00.000Z',
      },
      {
        id: 'g_ABCDEFGHJK',
        memberId: OWNER_MEMBER,
        characterId: 'char-npc',
        mode: 'summary',
        permissions,
        kind: 'npc',
        active: false,
        visibleToPlayers: true,
        updatedAt: '2026-05-12T18:00:00.000Z',
      },
      {
        // Чужой грант: в файл владельца попасть не должен.
        id: 'g_012345678A',
        memberId: PLAYER_MEMBER,
        characterId: 'char-b',
        mode: 'sheet',
        permissions,
        kind: 'pc',
        active: true,
        visibleToPlayers: false,
        updatedAt: '2026-05-12T18:00:00.000Z',
      },
    ],
    invite: {
      hash: INVITE_HASH,
      createdAt: '2026-05-12T18:00:00.000Z',
      expiresAt: '2026-05-19T18:00:00.000Z',
      uses: 0,
      maxUses: 5,
    },
    settings: {
      playersSeeRoster: false,
      playersSeeOtherCharacters: false,
      playersSeeHandouts: true,
      playersSeeJournal: true,
      defaultGrant: { mode: 'summary', permissions },
    },
    archivedAt: '2026-06-01T12:00:00.000Z',
    archivedBy: OWNER_UID,
    chapters: [],
    locations: [],
    ...overrides,
  };

  return {
    party,
    ownerUid: OWNER_UID,
    notes: [
      {
        id: 'n_0123456789',
        title: 'Подготовка',
        body: 'Секрет',
        kind: 'note',
        tag: 'prep',
        createdAt: '2026-05-12T18:00:00.000Z',
        updatedAt: '2026-05-12T18:00:00.000Z',
        rev: 1,
      },
    ],
    shared: [
      {
        id: 's_0123456789',
        title: 'Раздатка',
        body: 'Игрокам',
        kind: 'handout',
        visibility: 'all',
        createdAt: '2026-05-12T18:00:00.000Z',
        updatedAt: '2026-05-12T18:00:00.000Z',
        rev: 1,
      },
      {
        id: 's_ABCDEFGHJK',
        title: 'Только для игрока',
        body: 'Личное',
        kind: 'note',
        visibility: [PLAYER_MEMBER],
        createdAt: '2026-05-12T18:00:00.000Z',
        updatedAt: '2026-05-12T18:00:00.000Z',
        rev: 1,
      },
    ],
    journal: [
      {
        id: 's_JKMN012345',
        title: 'Сессия 1',
        date: '2026-11-01',
        recap: 'Играли',
        gmNotes: 'GM secret',
        attendance: [OWNER_MEMBER, PLAYER_MEMBER],
        xp: 100,
        loot: 'Меч',
        updatedAt: '2026-05-12T18:00:00.000Z',
        rev: 1,
      },
      {
        id: 's_JKMN01234A',
        title: 'Сессия 2',
        date: '2026-11-08',
        recap: 'Без мастера',
        attendance: [PLAYER_MEMBER],
        updatedAt: '2026-05-12T18:00:00.000Z',
        rev: 1,
      },
    ],
  };
}

describe('toPortableTable', () => {
  it('отдаёт только личные данные владельца', () => {
    const table = toPortableTable(source());

    expect(table.name).toBe('Стол мастера');
    expect(table.systemId).toBe('test-system');
    expect(table.settings).toEqual({
      playersSeeRoster: false,
      playersSeeOtherCharacters: false,
      playersSeeHandouts: true,
      playersSeeJournal: true,
      defaultGrant: { mode: 'summary', permissions },
    });
    // Только гранты владельца: чужой грант на char-b не попадает.
    expect(table.grants.map((grant) => grant.characterRef)).toEqual([
      'char-a',
      'char-npc',
    ]);
    // Видимость: список member ids схлопывается в семантику.
    expect(table.shared?.map((doc) => doc.visibility)).toEqual([
      'all',
      'restricted',
    ]);
    // Участие владельца, а не список участников.
    expect(table.journal?.map((session) => session.attended)).toEqual([
      true,
      false,
    ]);
    expect(table.archivedAt).toBe('2026-06-01T12:00:00.000Z');

    const json = JSON.stringify(table);
    expect(json).not.toContain(OWNER_UID);
    expect(json).not.toContain(PLAYER_UID);
    expect(json).not.toContain(OWNER_MEMBER);
    expect(json).not.toContain(PLAYER_MEMBER);
    expect(json).not.toContain(INVITE_HASH);
    expect(json).not.toContain('archivedBy');
    expect(json).not.toContain('invite');
    expect(json).not.toContain('userId');
  });

  it('не-владелец не получает даже частичный файл', () => {
    expect(() =>
      toPortableTable({ ...source(), ownerUid: PLAYER_UID }),
    ).toThrow(/owner/i);
    expect(() =>
      toPortableTable({
        ...source(),
        ownerUid: '33333333-3333-4333-8333-333333333333',
      }),
    ).toThrow(/owner/i);
  });

  it('не отдаёт пустые разделы собранными в null', () => {
    const table = toPortableTable({
      ...source(),
      notes: [],
      shared: [],
      journal: [],
    });
    expect('notes' in table).toBe(false);
    expect('shared' in table).toBe(false);
    expect('journal' in table).toBe(false);
  });
});

describe('parsePortableTable', () => {
  it('round-trip: собранный стол разбирается обратно без потерь', () => {
    const table = makePortableTable();
    const parsed = parsePortableTable(JSON.parse(JSON.stringify(table)));
    expect(parsed.ok).toBe(true);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.table).toEqual(table);
  });

  it('отбрасывает неизвестные поля с warning, а не молча', () => {
    const parsed = parsePortableTable({
      ...makePortableTable(),
      ownerUid: OWNER_UID,
    });
    expect(parsed.ok).toBe(true);
    expect(parsed.warnings).toEqual([
      { code: 'unknown_field', params: { field: 'ownerUid' } },
    ]);
  });

  it('сцены разбираются, а не отбрасываются с warning', () => {
    const parsed = parsePortableTable({
      ...makePortableTable(),
      scenes: [
        {
          name: 'Мост',
          grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
          background: 'stone-dark',
          texture: 'off',
          primitives: [],
          tokens: [],
          visibleToPlayers: true,
        },
      ],
    });
    expect(parsed.ok).toBe(true);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.table!.scenes).toHaveLength(1);
    expect(parsed.table!.scenes![0]).toMatchObject({
      name: 'Мост',
      visibleToPlayers: true,
    });
  });

  it('не принимает member ids в visibility', () => {
    const parsed = parsePortableTable({
      ...makePortableTable(),
      shared: [
        {
          title: 'Раздатка',
          body: 'Игрокам',
          kind: 'handout',
          visibility: [PLAYER_MEMBER],
        },
      ],
    });
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.join(' ')).toContain('visibility');
  });

  it('отвергает битые режимы, даты и слишком длинные документы', () => {
    const badMode = parsePortableTable({
      ...makePortableTable(),
      grants: [
        {
          ...makePortableTable().grants[0],
          mode: 'full',
        },
      ],
    });
    expect(badMode.ok).toBe(false);
    expect(badMode.errors.join(' ')).toContain('mode');

    const badDate = parsePortableTable({
      ...makePortableTable(),
      journal: [
        { title: 'Сессия', date: '01.11.2026', recap: '', attended: false },
      ],
    });
    expect(badDate.ok).toBe(false);
    expect(badDate.errors.join(' ')).toContain('date');

    const longTitle = parsePortableTable({
      ...makePortableTable(),
      notes: [{ title: 'x'.repeat(121), body: '' }],
    });
    expect(longTitle.ok).toBe(false);
    expect(longTitle.errors.join(' ')).toContain('title');
  });

  it('отвергает стол без имени и неизвестную редакцию', () => {
    const noName = parsePortableTable({ ...makePortableTable(), name: '  ' });
    expect(noName.ok).toBe(false);

    const noSystem = parsePortableTable({
      ...makePortableTable(),
      systemId: '',
    });
    expect(noSystem.ok).toBe(false);
  });

  it('не принимает чужие типы вместо объекта', () => {
    expect(parsePortableTable([]).ok).toBe(false);
    expect(parsePortableTable('table').ok).toBe(false);
    expect(parsePortableTable(null).ok).toBe(false);
  });
});

describe('настройки стола в файле 5.2', () => {
  it('переносит все четыре флага и не расширяет видимость при импорте', () => {
    const table = toPortableTable(
      source({
        settings: {
          playersSeeRoster: false,
          playersSeeOtherCharacters: true,
          playersSeeHandouts: false,
          playersSeeJournal: false,
          defaultGrant: { mode: 'summary', permissions },
        },
      }) as never,
    );
    const json = JSON.parse(JSON.stringify(table));
    const parsed = parsePortableTable(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.table!.settings).toEqual({
      playersSeeRoster: false,
      playersSeeOtherCharacters: true,
      playersSeeHandouts: false,
      playersSeeJournal: false,
      defaultGrant: { mode: 'summary', permissions },
    });
  });

  it('без флагов берёт серверные дефолты', () => {
    const parsed = parsePortableTable({
      name: 'Стол',
      description: '',
      systemId: 'test-system',
      settings: { playersSeeRoster: true },
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.table!.settings).toMatchObject({
      playersSeeOtherCharacters: false,
      playersSeeHandouts: true,
      playersSeeJournal: true,
    });
  });
});
