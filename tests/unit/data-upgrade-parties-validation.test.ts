import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import { normalizePartyRecord } from '@/lib/parties/record';

import {
  FIXED_CREATED,
  FIXED_UPDATED,
  makeChapter,
  makeLocation,
  makePartyV1,
  makePartyV2,
  makePartyV3,
  makePartyV4,
  makePartyV5,
  makeSceneV5,
  PARTY_ID,
  PARTY_SCENE_ID,
  readJsonFile,
  runUpgradeJson,
  snapshotTree,
} from '@tests/support/data-upgrade-fixtures';
import {
  expectNoopApply,
  expectNoopDryRun,
  expectRejectedApply,
  setupUpgradeHarness,
} from '@tests/support/data-upgrade-harness';

/**
 * Стол v5 как цель: no-op без `.bak`, ошибки версий выше/ниже/без версии и
 * валидация входа v1/v2/v3/v4/v5 (владелец-gm, invite/display, главы/локации,
 * холст, флаг видимости и размещение сцен). Конвертация v1/v2 → v5 — в
 * `data-upgrade-parties.test.ts`, v3 → v5 с холстом — в
 * `data-upgrade-party-canvas.test.ts`, v4 → v5 — в `v4 → v5` ниже.
 */

const { workspace, args, seedParty, seedScene } = setupUpgradeHarness();

function locationAt(
  chapterId: string,
  overrides: Record<string, unknown> = {},
) {
  return makeLocation(chapterId, overrides);
}

describe('v5 no-op, ошибки версий и валидация входа', () => {
  it('стол v5 — no-op: главы/локации с холстом и флагом и поля не меняются, .bak не создаётся', () => {
    const ownerUid = newUid();
    const chapter = makeChapter('Подземелье', 0);
    const party = makePartyV5({
      ownerUid,
      chapters: [chapter],
      locations: [locationAt(chapter.id, { cols: 72, rows: 48 })],
    });
    const file = seedParty(party);
    const before = snapshotTree(workspace.root);

    const dry = expectNoopDryRun(args('--dry-run'), workspace.root, before, {
      parties: { scanned: 1, changed: 0, unchanged: 1 },
    });
    expect(dry.json.noops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'party',
          path: `parties/${PARTY_ID}/party.json`,
          version: 5,
        }),
      ]),
    );

    expectNoopApply(args('--apply'), workspace.root, before);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
  });

  it('стол v4 → v5: локации получают visibleToPlayers: false, rev+1 и .bak', () => {
    const ownerUid = newUid();
    const chapter = makeChapter('Подземелье', 0);
    const party = makePartyV4({
      ownerUid,
      chapters: [chapter],
      locations: [locationAt(chapter.id, { cols: 72, rows: 48 })],
      rev: 6,
    });
    const file = seedParty(party);
    const original = readJsonFile<Record<string, any>>(file);

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(2);
    expect(dry.json.changes).toHaveLength(1);
    expect(dry.json.changes[0]).toMatchObject({
      kind: 'party',
      fromVersion: 4,
      toVersion: 5,
      details: {
        removedFields: [],
        invite: 'untouched',
        display: 'untouched',
        revFrom: 6,
        revTo: 7,
        chaptersCreated: 0,
        chaptersTotal: 1,
        locationsTotal: 1,
        locationsResized: 0,
        locationsVisibilitySet: 1,
      },
    });

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(5);
    expect(stored.rev).toBe(7);
    expect(stored.locations).toHaveLength(1);
    expect(stored.locations[0]).toMatchObject({
      id: 'loc_0000000001',
      cols: 72,
      rows: 48,
      visibleToPlayers: false,
    });
    // Остальные поля стола не меняются; сцены не трогаются.
    expect(stored.chapters).toEqual(original.chapters);
    expect(stored.members).toEqual(original.members);
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
    expect(normalizePartyRecord(stored)).not.toBeNull();

    const again = runUpgradeJson(args('--apply'));
    expect(again.status).toBe(0);
    expect(again.json.changes).toEqual([]);
  });

  it('v6/v0/без версии — ошибки без перезаписи', () => {
    const ownerUid = newUid();
    const base = makePartyV1({ ownerUid, invite: 'none', display: 'none' });
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...base, v: 6 }, 'новее поддерживаемой'],
      [{ ...base, v: 0 }, 'ниже входной'],
      [{ ...base, v: undefined }, 'отсутствует или нечисловая'],
      [{ ...base, v: 2.5 }, 'отсутствует или нечисловая'],
    ];
    for (const [party, expected] of cases) {
      const file = seedParty(party);
      const before = snapshotTree(workspace.root);
      const applied = expectRejectedApply(
        args('--apply'),
        workspace.root,
        before,
      );
      expect(applied.json.errors[0].message).toContain(expected);
      expect(readJsonFile(file).v).toBe(party.v);
    }
  });

  it('невалидный v1 (владелец не gm) — ошибка, файл не трогается', () => {
    const ownerUid = newUid();
    const party = makePartyV1({ ownerUid, invite: 'none', display: 'none' });
    party.members = [
      {
        id: 'm_0000000001',
        uid: ownerUid,
        role: 'player',
        displayName: 'GM',
        joinedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const file = seedParty(party);
    const before = snapshotTree(workspace.root);
    const applied = expectRejectedApply(
      args('--apply'),
      workspace.root,
      before,
    );
    expect(applied.json.errors[0].message).toContain('владелец не является gm');
    expect(path.basename(file)).toBe('party.json');
  });

  it('v2 с битым invite/display — ошибка валидации входа, файл не трогается', () => {
    const ownerUid = newUid();
    const party = makePartyV2({ ownerUid });
    party.invite = {
      hash: 'not-a-hash',
      createdAt: FIXED_CREATED,
      expiresAt: FIXED_UPDATED,
      uses: 0,
      maxUses: 50,
    };
    party.display = { hash: 'not-a-hash', createdAt: FIXED_CREATED };
    const file = seedParty(party);
    const before = snapshotTree(workspace.root);
    const applied = expectRejectedApply(
      args('--apply'),
      workspace.root,
      before,
    );
    expect(applied.json.errors[0].message).toContain('party.json v2 невалиден');
    expect(applied.json.errors[0].message).toContain('invite');
    expect(readJsonFile(file).v).toBe(2);
  });

  it('v3 с битыми главами/локациями — ошибка входа, файл не перезаписывается', () => {
    const ownerUid = newUid();
    const base = makePartyV3({ ownerUid });
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...base, chapters: 'nope' }, 'chapters не массив'],
      [
        { ...base, chapters: [makeChapter('Глава', 0, { id: 'bad' })] },
        'id невалиден',
      ],
      [
        {
          ...base,
          chapters: [makeChapter('Глава', 0), makeChapter('Глава', 1)],
        },
        'дублирующийся id',
      ],
      [{ ...base, locations: [{}] }, 'локация #1'],
      [{ ...base, locations: 'nope' }, 'locations не массив'],
    ];
    for (const [party, expected] of cases) {
      const file = seedParty(party);
      const before = snapshotTree(workspace.root);
      const applied = expectRejectedApply(
        args('--apply'),
        workspace.root,
        before,
      );
      expect(applied.json.errors[0].message).toContain(
        'party.json v3 невалиден',
      );
      expect(applied.json.errors[0].message).toContain(expected);
      expect(readJsonFile(file).v).toBe(3);
    }
  });

  it('v5 без visibleToPlayers или с нестроковым флагом — ошибка, файл не трогается', () => {
    const ownerUid = newUid();
    const chapter = makeChapter('Глава', 0);
    const base = makePartyV5({
      ownerUid,
      chapters: [chapter],
      locations: [locationAt(chapter.id)],
    });
    const missing = {
      ...base,
      locations: [{ ...(base.locations as Array<Record<string, unknown>>)[0] }],
    };
    delete (missing.locations[0] as Record<string, unknown>).visibleToPlayers;
    const cases: Array<[Record<string, unknown>, string]> = [
      [missing, 'visibleToPlayers должен быть boolean'],
      [
        {
          ...base,
          locations: [
            {
              ...(base.locations as Array<Record<string, unknown>>)[0],
              visibleToPlayers: 'yes',
            },
          ],
        },
        'visibleToPlayers должен быть boolean',
      ],
    ];
    for (const [party, expected] of cases) {
      const file = seedParty(party);
      const before = snapshotTree(workspace.root);
      const applied = expectRejectedApply(
        args('--apply'),
        workspace.root,
        before,
      );
      expect(applied.json.errors[0].message).toContain('party.json v5');
      expect(applied.json.errors[0].message).toContain(expected);
      expect(readJsonFile(file).v).toBe(5);
    }
  });

  it('v4 с битыми главами/локациями, холстом и сценой вне холста — ошибка', () => {
    const ownerUid = newUid();
    const chapter = makeChapter('Глава', 0);
    const base = makePartyV4({
      ownerUid,
      chapters: [chapter],
      locations: [locationAt(chapter.id)],
    });
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...base, chapters: 'nope' }, 'chapters не массив'],
      [
        {
          ...base,
          locations: [locationAt(chapter.id, { cols: undefined })],
        },
        'cols/rows холста',
      ],
      [
        {
          ...base,
          locations: [locationAt(chapter.id, { cols: 7 })],
        },
        'cols/rows холста',
      ],
      [
        {
          ...base,
          locations: [locationAt(chapter.id, { rows: 481 })],
        },
        'cols/rows холста',
      ],
    ];
    for (const [party, expected] of cases) {
      const file = seedParty(party);
      const before = snapshotTree(workspace.root);
      const applied = expectRejectedApply(
        args('--apply'),
        workspace.root,
        before,
      );
      expect(applied.json.errors[0].message).toContain('party.json v4');
      expect(applied.json.errors[0].message).toContain(expected);
      expect(readJsonFile(file).v).toBe(4);
    }

    // Сцена 24×16 в (30, 20) не влезает в холст 48×32: v4 не no-op, ошибка.
    const file = seedParty({
      ...base,
      locations: [
        locationAt(chapter.id, {
          scenes: [{ sceneId: PARTY_SCENE_ID, x: 30, y: 20 }],
        }),
      ],
    });
    seedScene(makeSceneV5({ id: PARTY_SCENE_ID }), PARTY_SCENE_ID);
    const before = snapshotTree(workspace.root);
    const applied = expectRejectedApply(
      args('--apply'),
      workspace.root,
      before,
    );
    expect(applied.json.errors[0].message).toContain('party.json v4');
    expect(applied.json.errors[0].message).toContain('не влезает в холст');
    expect(readJsonFile(file).v).toBe(4);
  });
});
