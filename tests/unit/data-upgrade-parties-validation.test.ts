import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';

import {
  FIXED_CREATED,
  FIXED_UPDATED,
  makeChapter,
  makePartyV1,
  makePartyV2,
  makePartyV3,
  PARTY_ID,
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
 * Стол v3 как цель: no-op без `.bak`, ошибки версий выше/ниже/без версии и
 * валидация входа v1/v2/v3 (владелец-gm, invite/display, главы/локации).
 * Конвертация v1/v2 → v3 — в `data-upgrade-parties.test.ts`.
 */

const { workspace, args, seedParty } = setupUpgradeHarness();

describe('v3 no-op, ошибки версий и валидация входа', () => {
  it('стол v3 — no-op: главы/локации и поля не меняются, .bak не создаётся', () => {
    const ownerUid = newUid();
    const party = makePartyV3({
      ownerUid,
      chapters: [makeChapter('Подземелье', 0)],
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
          version: 3,
        }),
      ]),
    );

    expectNoopApply(args('--apply'), workspace.root, before);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
  });

  it('v4/v0/без версии — ошибки без перезаписи', () => {
    const ownerUid = newUid();
    const base = makePartyV1({ ownerUid, invite: 'none', display: 'none' });
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...base, v: 4 }, 'новее поддерживаемой'],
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

  it('v3 с битыми главами/локациями — ошибка, файл не перезаписывается', () => {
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
});
