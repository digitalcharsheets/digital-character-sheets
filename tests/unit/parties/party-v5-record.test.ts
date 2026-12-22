import { describe, expect, it } from 'vitest';

import {
  createPartyRecord,
  normalizePartyRecord,
  PARTY_SCHEMA_VERSION,
  type PartyChapterRecord,
  type PartyLocationRecord,
} from '@/lib/parties';
import { DEFAULT_LOCATION_CANVAS } from '@/lib/parties/shared';

const CHAPTER: PartyChapterRecord = {
  id: 'ch_0000000001',
  name: 'Chapter 1',
  order: 0,
  createdAt: '2026-12-16T00:00:00.000Z',
  updatedAt: '2026-12-16T00:00:00.000Z',
};

const LOCATION: PartyLocationRecord = {
  id: 'loc_0000000001',
  chapterId: CHAPTER.id,
  name: 'Harbour',
  order: 0,
  ...DEFAULT_LOCATION_CANVAS,
  grid: { unit: 'ft', size: 5 },
  background: 'stone-dark',
  visibleToPlayers: false,
  scenes: [{ sceneId: 'sc_AAAAAAAAAA', x: 0, y: 0 }],
  createdAt: '2026-12-16T00:00:00.000Z',
  updatedAt: '2026-12-16T00:00:00.000Z',
};

function baseParty() {
  return createPartyRecord({
    name: 'Table',
    systemId: 'test-system',
    ownerUid: '00000000-0000-4000-8000-000000000001',
    ownerDisplayName: 'GM',
  });
}

function partyV5(overrides: Record<string, unknown> = {}) {
  return {
    ...baseParty(),
    chapters: [CHAPTER],
    locations: [LOCATION],
    ...overrides,
  };
}

describe('PartyRecord v5: главы, локации, холст и видимость', () => {
  it('читает v5 и сохраняет холст и флаг видимости; v4/v3 отклоняются', () => {
    expect(PARTY_SCHEMA_VERSION).toBe(5);

    const v5 = normalizePartyRecord(partyV5());
    expect(v5).not.toBeNull();
    expect(v5).toMatchObject({
      v: 5,
      chapters: [CHAPTER],
      locations: [LOCATION],
    });
    expect(v5?.locations[0]).toMatchObject({
      cols: 48,
      rows: 32,
      visibleToPlayers: false,
    });
    expect(v5).not.toHaveProperty('folder');
    expect(normalizePartyRecord({ ...baseParty(), v: 3 })).toBeNull();
    expect(normalizePartyRecord(partyV5({ v: 3 }))).toBeNull();
    expect(normalizePartyRecord(partyV5({ v: 4 }))).toBeNull();
    expect(normalizePartyRecord(baseParty())).not.toBeNull();
  });

  it('отбрасывает битые записи глав/локаций, дубли id и плохой холст', () => {
    const v5 = normalizePartyRecord(
      partyV5({
        chapters: [
          CHAPTER,
          { ...CHAPTER, name: 'Duplicate' },
          { id: 'bad', name: 'Broken' },
          null,
        ],
        locations: [
          LOCATION,
          { ...LOCATION, name: 'Duplicate' },
          {
            ...LOCATION,
            id: 'loc_0000000002',
            grid: { unit: 'm', size: 2 },
            cols: 72,
            rows: 48,
          },
          { ...LOCATION, id: 'loc_0000000003', cols: undefined },
          { ...LOCATION, id: 'loc_0000000004', rows: 7 },
          { ...LOCATION, id: 'loc_0000000005', cols: 481 },
          { ...LOCATION, id: 'loc_0000000006', cols: 48.5 },
          { id: 'loc_0000000007', chapterId: 'bad' },
        ],
      }),
    );
    expect(v5?.chapters).toEqual([CHAPTER]);
    expect(v5?.locations).toHaveLength(2);
    expect(v5?.locations[1]).toMatchObject({
      id: 'loc_0000000002',
      cols: 72,
      rows: 48,
      grid: { unit: 'm', size: 2 },
    });
  });

  it('требует массивы глав/локаций в v5', () => {
    expect(normalizePartyRecord(partyV5({ chapters: undefined }))).toBeNull();
    expect(normalizePartyRecord(partyV5({ locations: 'nope' }))).toBeNull();
    expect(normalizePartyRecord(partyV5({ chapters: [] }))).toMatchObject({
      chapters: [],
      locations: [LOCATION],
    });
  });

  it('allowlist: лишние поля главы/локации не сохраняются', () => {
    const v5 = normalizePartyRecord(
      partyV5({
        chapters: [{ ...CHAPTER, secret: 'x' }],
        locations: [{ ...LOCATION, extra: true }],
      }),
    );
    expect(v5?.chapters[0]).not.toHaveProperty('secret');
    expect(v5?.locations[0]).not.toHaveProperty('extra');
  });

  it('флаг видимости: true сохраняется, отсутствие/не-boolean читается как false', () => {
    const shown = normalizePartyRecord(
      partyV5({ locations: [{ ...LOCATION, visibleToPlayers: true }] }),
    );
    expect(shown?.locations[0]?.visibleToPlayers).toBe(true);
    const missing = normalizePartyRecord(
      partyV5({ locations: [{ ...LOCATION, visibleToPlayers: undefined }] }),
    );
    expect(missing?.locations[0]?.visibleToPlayers).toBe(false);
    const broken = normalizePartyRecord(
      partyV5({ locations: [{ ...LOCATION, visibleToPlayers: 'yes' }] }),
    );
    expect(broken?.locations[0]?.visibleToPlayers).toBe(false);
  });
});
