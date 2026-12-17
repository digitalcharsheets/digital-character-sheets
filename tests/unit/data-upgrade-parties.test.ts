import crypto from 'node:crypto';
import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import { normalizePartyRecord } from '@/lib/parties/record';

import {
  derivedDisplayHash,
  derivedInviteHash,
  INVITE_KEY_BASE64,
  makePartyV1,
  makePartyV2,
  PARTY_ID,
  partyPath,
  readJsonFile,
  runUpgradeJson,
} from '@tests/support/data-upgrade-fixtures';
import { setupUpgradeHarness } from '@tests/support/data-upgrade-harness';

/**
 * Стол 1/2 → 4 без сцен: `initiative` удаляется у v1, производные
 * invite/display (по re-деривации от ключа инстанса) сохраняются, старые
 * случайные и битые очищаются; у v2 записи invite/display не пересчитываются;
 * `chapters`/`locations` добавляются (без сцен — пустые), `rev+1`, `updatedAt`,
 * `.bak`. Результат проходит normalizePartyRecord. Главы из папок сцен — в
 * `data-upgrade-chapters.test.ts`, v3 → v4 с холстом — в
 * `data-upgrade-party-canvas.test.ts`, v4 no-op и валидация входа — в
 * `data-upgrade-parties-validation.test.ts`.
 */

const { workspace, args, seedParty } = setupUpgradeHarness();

/** Общие проверки стола, мигрированного без сцен: главы и локации пусты. */
function expectEmptyChaptersParty(
  file: string,
  original: Record<string, any>,
): Record<string, any> {
  const stored = readJsonFile<Record<string, any>>(file);
  expect(stored.v).toBe(4);
  expect(stored.rev).toBe(8);
  expect(stored.chapters).toEqual([]);
  expect(stored.locations).toEqual([]);
  expect(stored.invite).toEqual(original.invite);
  expect(stored.display).toEqual(original.display);
  expect(Date.parse(stored.updatedAt)).toBeGreaterThan(
    Date.parse(original.updatedAt),
  );
  return stored;
}

/** Сид v1/v2-стола и apply без ключа: для записей, не требующих ключа. */
function seedAndRunWithoutKey(party: Record<string, unknown>) {
  const file = seedParty(party);
  const original = readJsonFile<Record<string, any>>(file);
  const run = runUpgradeJson(args('--apply', false));
  const change = run.json.changes.find(
    (item: { kind: string }) => item.kind === 'party',
  );
  return { file, original, run, change };
}

const CHANGED_PARTY_FIELDS = [
  'id',
  'name',
  'description',
  'systemId',
  'ownerUid',
  'createdAt',
  'grantsRev',
  'scenesRev',
  'activeSceneId',
  'sceneOrder',
  'members',
  'grants',
  'settings',
];

describe('производные invite/display сохраняются', () => {
  it('apply: v1 → v4, initiative удалён, главы пусты, записи и остальные поля сохранены', async () => {
    const ownerUid = newUid();
    const playerUid = newUid();
    const party = makePartyV1({
      ownerUid,
      playerUid,
      invite: 'derived',
      display: 'derived',
    });
    party.customFutureField = { keep: true };
    const file = seedParty(party);
    const original = readJsonFile<Record<string, any>>(file);

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    const change = run.json.changes.find(
      (item: { kind: string }) => item.kind === 'party',
    );
    expect(change).toMatchObject({
      kind: 'party',
      path: `parties/${PARTY_ID}/party.json`,
      fromVersion: 1,
      toVersion: 4,
      applied: true,
      trash: false,
    });
    expect(change.details).toMatchObject({
      removedFields: ['initiative'],
      invite: 'kept',
      display: 'kept',
      revFrom: 7,
      revTo: 8,
      chaptersCreated: 0,
      chaptersTotal: 0,
      backup: `parties/${PARTY_ID}/party.json.bak`,
    });

    const stored = expectEmptyChaptersParty(file, original);
    expect(stored.initiative).toBeUndefined();
    for (const key of [...CHANGED_PARTY_FIELDS, 'customFutureField']) {
      expect(stored[key]).toEqual(original[key]);
    }

    // Результат валиден для рантайма.
    const parsed = normalizePartyRecord(stored);
    expect(parsed).not.toBeNull();
    expect(parsed?.v).toBe(4);
    expect(parsed?.invite).toEqual(original.invite);
    expect(parsed?.display).toEqual(original.display);
    expect(parsed?.members).toHaveLength(2);
    expect(parsed?.grants).toHaveLength(1);
    expect(parsed?.chapters).toEqual([]);
    expect(parsed?.locations).toEqual([]);

    // .bak — исходный v1; отчёт не печатает хэши/содержимое.
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
    expect(run.stdout).not.toContain(original.invite.hash);
    expect(run.stdout).not.toContain(original.display.hash);

    // Re-деривация скрипта совпадает с формулами рантайма.
    process.env.DCS_INVITE_KEY = INVITE_KEY_BASE64;
    try {
      const { deriveInviteCode, hashInviteCode } =
        await import('@/lib/parties/invite-crypto');
      const { deriveDisplayToken } = await import('@/lib/display/link');
      const code = await deriveInviteCode(PARTY_ID, original.invite.createdAt);
      expect(await hashInviteCode(code)).toBe(original.invite.hash);
      const token = await deriveDisplayToken(
        PARTY_ID,
        original.display.createdAt,
      );
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      expect(tokenHash).toBe(original.display.hash);
      expect(derivedInviteHash(PARTY_ID, original.invite.createdAt)).toBe(
        original.invite.hash,
      );
      expect(derivedDisplayHash(PARTY_ID, original.display.createdAt)).toBe(
        original.display.hash,
      );
    } finally {
      delete process.env.DCS_INVITE_KEY;
    }
  });
});

describe('не-производные invite/display очищаются', () => {
  it('старые случайные записи: invite → null, display удалён, rev+1, .bak', () => {
    const ownerUid = newUid();
    const party = makePartyV1({
      ownerUid,
      invite: 'random',
      display: 'random',
    });
    const file = seedParty(party);
    const original = readJsonFile<Record<string, any>>(file);
    const oldInviteHash = original.invite.hash;
    const oldDisplayHash = original.display.hash;

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    const change = run.json.changes.find(
      (item: { kind: string }) => item.kind === 'party',
    );
    expect(change).toMatchObject({
      fromVersion: 1,
      toVersion: 4,
    });
    expect(change.details).toMatchObject({
      removedFields: ['initiative'],
      invite: 'cleared',
      display: 'cleared',
      revFrom: 7,
      revTo: 8,
    });
    expect(run.json.counts).toMatchObject({
      invitesCleared: 1,
      displaysCleared: 1,
    });
    expect(
      (run.json.warnings as Array<{ message: string }>).some((warning) =>
        warning.message.includes('ключ не подтверждён'),
      ),
    ).toBe(true);

    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(4);
    expect(stored.rev).toBe(8);
    expect(stored.initiative).toBeUndefined();
    expect(stored.invite).toBeNull();
    expect(stored.display).toBeUndefined();
    expect(stored.chapters).toEqual([]);
    expect(stored.locations).toEqual([]);
    const raw = fs.readFileSync(file, 'utf8');
    expect(raw).not.toContain(oldInviteHash);
    expect(raw).not.toContain(oldDisplayHash);
    expect(stored.members).toEqual(original.members);
    expect(stored.grants).toEqual(original.grants);
    expect(stored.settings).toEqual(original.settings);
    expect(stored.scenesRev).toBe(original.scenesRev);
    expect(stored.activeSceneId).toBe(original.activeSceneId);

    const parsed = normalizePartyRecord(stored);
    expect(parsed).not.toBeNull();
    expect(parsed?.invite).toBeNull();
    expect(parsed?.display).toBeUndefined();
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
  });

  it('смешанные записи: каждый вид классифицируется независимо', () => {
    const ownerUid = newUid();
    const derivedInviteOnly = makePartyV1({
      id: 'p_0000000003',
      ownerUid,
      invite: 'derived',
      display: 'random',
      init: false,
    });
    const derivedDisplayOnly = makePartyV1({
      id: 'p_0000000004',
      ownerUid,
      invite: 'random',
      display: 'derived',
      init: false,
    });
    seedParty(derivedInviteOnly, 'p_0000000003');
    seedParty(derivedDisplayOnly, 'p_0000000004');

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    const byPath = new Map(
      (run.json.changes as Array<Record<string, any>>).map((change) => [
        change.path,
        change,
      ]),
    );
    expect(
      byPath.get('parties/p_0000000003/party.json')?.details,
    ).toMatchObject({
      invite: 'kept',
      display: 'cleared',
    });
    expect(
      byPath.get('parties/p_0000000004/party.json')?.details,
    ).toMatchObject({
      invite: 'cleared',
      display: 'kept',
    });

    const first = readJsonFile<Record<string, any>>(
      partyPath(workspace.dataDir, 'p_0000000003'),
    );
    expect(first.invite).toEqual(derivedInviteOnly.invite);
    expect(first.display).toBeUndefined();
    expect(first.v).toBe(4);

    const second = readJsonFile<Record<string, any>>(
      partyPath(workspace.dataDir, 'p_0000000004'),
    );
    expect(second.invite).toBeNull();
    expect(second.display).toEqual(derivedDisplayOnly.display);
    expect(second.v).toBe(4);
  });

  it('битые записи очищаются без ключа (они не могут быть производными)', () => {
    const ownerUid = newUid();
    const party = makePartyV1({
      ownerUid,
      invite: 'malformed',
      display: 'malformed',
      init: false,
    });
    const { file, original, run, change } = seedAndRunWithoutKey(party);
    expect(run.status).toBe(0);
    expect(run.json.inviteKey.source).toBe('none');
    expect(change.details).toMatchObject({
      invite: 'cleared',
      display: 'cleared',
      revFrom: 7,
      revTo: 8,
    });
    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(4);
    expect(stored.invite).toBeNull();
    expect(stored.display).toBeUndefined();
    expect(normalizePartyRecord(stored)).not.toBeNull();
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
  });
});

describe('v2 → v4 без сцен', () => {
  it('v2 → v4: главы/локации добавляются, invite/display не пересчитываются, ключ не нужен', () => {
    const ownerUid = newUid();
    const party = makePartyV2({
      ownerUid,
      invite: 'random',
      display: 'random',
    });
    const { file, original, run, change } = seedAndRunWithoutKey(party);
    expect(run.status).toBe(0);
    expect(run.json.inviteKey.source).toBe('none');
    expect(change).toMatchObject({
      kind: 'party',
      fromVersion: 2,
      toVersion: 4,
      applied: true,
    });
    expect(change.details).toMatchObject({
      removedFields: [],
      invite: 'untouched',
      display: 'untouched',
      revFrom: 7,
      revTo: 8,
      chaptersCreated: 0,
      chaptersTotal: 0,
      backup: `parties/${PARTY_ID}/party.json.bak`,
    });

    // v2 — уже baseline-формат: записи не очищаются и не пересчитываются.
    const stored = expectEmptyChaptersParty(file, original);
    for (const key of CHANGED_PARTY_FIELDS) {
      expect(stored[key]).toEqual(original[key]);
    }
    expect(normalizePartyRecord(stored)).not.toBeNull();
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
  });
});
