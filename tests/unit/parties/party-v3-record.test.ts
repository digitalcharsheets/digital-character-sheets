import { describe, expect, it } from 'vitest';

import {
  createPartyRecord,
  normalizePartyRecord,
  normalizePartyRecordV3,
  PARTY_SCHEMA_VERSION,
  PARTY_SCHEMA_VERSION_V3,
  type PartyChapterRecord,
  type PartyLocationRecord,
} from '@/lib/parties';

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

function partyV3(overrides: Record<string, unknown> = {}) {
  return {
    ...baseParty(),
    v: 3,
    chapters: [CHAPTER],
    locations: [LOCATION],
    ...overrides,
  };
}

describe('PartyRecord v3: главы и локации', () => {
  it('читает v3 и сохраняет главы/локации; v2-рантайм остаётся', () => {
    expect(PARTY_SCHEMA_VERSION).toBe(2);
    expect(PARTY_SCHEMA_VERSION_V3).toBe(3);

    const v3 = normalizePartyRecordV3(partyV3());
    expect(v3).not.toBeNull();
    expect(v3).toMatchObject({
      v: 3,
      chapters: [CHAPTER],
      locations: [LOCATION],
    });
    expect(v3).not.toHaveProperty('folder');

    expect(normalizePartyRecord(partyV3())).toBeNull();
    expect(normalizePartyRecordV3(baseParty())).toBeNull();
    expect(normalizePartyRecord(baseParty())).not.toBeNull();
  });

  it('отбрасывает битые записи глав/локаций и дубли id', () => {
    const v3 = normalizePartyRecordV3(
      partyV3({
        chapters: [
          CHAPTER,
          { ...CHAPTER, name: 'Duplicate' },
          { id: 'bad', name: 'Broken' },
          null,
        ],
        locations: [
          LOCATION,
          { ...LOCATION, name: 'Duplicate' },
          { ...LOCATION, id: 'loc_0000000002', grid: { unit: 'm', size: 2 } },
          { id: 'loc_0000000003', chapterId: 'bad' },
        ],
      }),
    );
    expect(v3?.chapters).toEqual([CHAPTER]);
    expect(v3?.locations).toHaveLength(2);
    expect(v3?.locations[1].id).toBe('loc_0000000002');
    expect(v3?.locations[1].grid).toEqual({ unit: 'm', size: 2 });
  });

  it('требует массивы глав/локаций в v3', () => {
    expect(normalizePartyRecordV3(partyV3({ chapters: undefined }))).toBeNull();
    expect(normalizePartyRecordV3(partyV3({ locations: 'nope' }))).toBeNull();
    expect(normalizePartyRecordV3(partyV3({ chapters: [] }))).toMatchObject({
      chapters: [],
      locations: [LOCATION],
    });
  });

  it('allowlist: лишние поля главы/локации не сохраняются', () => {
    const v3 = normalizePartyRecordV3(
      partyV3({
        chapters: [{ ...CHAPTER, secret: 'x' }],
        locations: [{ ...LOCATION, extra: true }],
      }),
    );
    expect(v3?.chapters[0]).not.toHaveProperty('secret');
    expect(v3?.locations[0]).not.toHaveProperty('extra');
  });
});
