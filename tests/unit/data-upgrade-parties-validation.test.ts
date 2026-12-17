import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';

import {
  FIXED_CREATED,
  FIXED_UPDATED,
  makeChapter,
  makeLocation,
  makePartyV1,
  makePartyV2,
  makePartyV3,
  makePartyV4,
  makeSceneV5,
  PARTY_ID,
  PARTY_SCENE_ID,
  readJsonFile,
  snapshotTree,
} from '@tests/support/data-upgrade-fixtures';
import {
  expectNoopApply,
  expectNoopDryRun,
  expectRejectedApply,
  setupUpgradeHarness,
} from '@tests/support/data-upgrade-harness';

/**
 * Стол v4 как цель: no-op без `.bak`, ошибки версий выше/ниже/без версии и
 * валидация входа v1/v2/v3/v4 (владелец-gm, invite/display, главы/локации,
 * холст и размещение сцен). Конвертация v1/v2 → v4 — в
 * `data-upgrade-parties.test.ts`, v3 → v4 с холстом — в
 * `data-upgrade-party-canvas.test.ts`.
 */

const { workspace, args, seedParty, seedScene } = setupUpgradeHarness();

function locationAt(
  chapterId: string,
  overrides: Record<string, unknown> = {},
) {
  return makeLocation(chapterId, overrides);
}

describe('v4 no-op, ошибки версий и валидация входа', () => {
  it('стол v4 — no-op: главы/локации с холстом и поля не меняются, .bak не создаётся', () => {
    const ownerUid = newUid();
    const chapter = makeChapter('Подземелье', 0);
    const party = makePartyV4({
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
          version: 4,
        }),
      ]),
    );

    expectNoopApply(args('--apply'), workspace.root, before);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
  });

  it('v5/v0/без версии — ошибки без перезаписи', () => {
    const ownerUid = newUid();
    const base = makePartyV1({ ownerUid, invite: 'none', display: 'none' });
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...base, v: 5 }, 'новее поддерживаемой'],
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
