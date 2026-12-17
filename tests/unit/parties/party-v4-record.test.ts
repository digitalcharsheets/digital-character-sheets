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

function partyV4(overrides: Record<string, unknown> = {}) {
  return {
    ...baseParty(),
    chapters: [CHAPTER],
    locations: [LOCATION],
    ...overrides,
  };
}

describe('PartyRecord v4: главы, локации и холст', () => {
  it('читает v4 и сохраняет холст локации; v3 отклоняется', () => {
    expect(PARTY_SCHEMA_VERSION).toBe(4);

    const v4 = normalizePartyRecord(partyV4());
    expect(v4).not.toBeNull();
    expect(v4).toMatchObject({
      v: 4,
      chapters: [CHAPTER],
      locations: [LOCATION],
    });
    expect(v4?.locations[0]).toMatchObject({ cols: 48, rows: 32 });
    expect(v4).not.toHaveProperty('folder');
    expect(normalizePartyRecord({ ...baseParty(), v: 3 })).toBeNull();
    expect(normalizePartyRecord(partyV4({ v: 3 }))).toBeNull();
    expect(normalizePartyRecord(baseParty())).not.toBeNull();
  });

  it('отбрасывает битые записи глав/локаций, дубли id и плохой холст', () => {
    const v4 = normalizePartyRecord(
      partyV4({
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
    expect(v4?.chapters).toEqual([CHAPTER]);
    expect(v4?.locations).toHaveLength(2);
    expect(v4?.locations[1]).toMatchObject({
      id: 'loc_0000000002',
      cols: 72,
      rows: 48,
      grid: { unit: 'm', size: 2 },
    });
  });

  it('требует массивы глав/локаций в v4', () => {
    expect(normalizePartyRecord(partyV4({ chapters: undefined }))).toBeNull();
    expect(normalizePartyRecord(partyV4({ locations: 'nope' }))).toBeNull();
    expect(normalizePartyRecord(partyV4({ chapters: [] }))).toMatchObject({
      chapters: [],
      locations: [LOCATION],
    });
  });

  it('allowlist: лишние поля главы/локации не сохраняются', () => {
    const v4 = normalizePartyRecord(
      partyV4({
        chapters: [{ ...CHAPTER, secret: 'x' }],
        locations: [{ ...LOCATION, extra: true }],
      }),
    );
    expect(v4?.chapters[0]).not.toHaveProperty('secret');
    expect(v4?.locations[0]).not.toHaveProperty('extra');
  });
});
