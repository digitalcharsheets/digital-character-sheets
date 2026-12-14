import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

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
  setupUpgradeWorkspace,
  snapshotTree,
  upgradeArgs,
  writeJsonFile,
} from '@tests/support/data-upgrade-fixtures';

/**
 * Стол 1 → 2: `initiative` удаляется, производные invite/display (по
 * re-деривации от ключа инстанса) сохраняются, старые случайные и битые
 * очищаются; `rev+1`, `updatedAt`, `.bak`; v2 — no-op; более новые версии —
 * ошибка. Результат проходит normalizePartyRecord.
 */

const { workspace } = setupUpgradeWorkspace();
const args = (mode: '--apply' | '--dry-run', key = true) =>
  upgradeArgs(workspace.dataDir, mode, { key });

function seedParty(
  party: Record<string, unknown>,
  partyId = party.id as string,
): string {
  const file = partyPath(workspace.dataDir, partyId);
  writeJsonFile(file, party);
  return file;
}

describe('производные invite/display сохраняются', () => {
  it('apply: v1 → v2, initiative удалён, записи и остальные поля сохранены', async () => {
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
      toVersion: 2,
      applied: true,
      trash: false,
    });
    expect(change.details).toMatchObject({
      removedFields: ['initiative'],
      invite: 'kept',
      display: 'kept',
      revFrom: 7,
      revTo: 8,
      backup: `parties/${PARTY_ID}/party.json.bak`,
    });

    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(2);
    expect(stored.rev).toBe(8);
    expect(stored.initiative).toBeUndefined();
    expect(stored.invite).toEqual(original.invite);
    expect(stored.display).toEqual(original.display);
    expect(Date.parse(stored.updatedAt)).toBeGreaterThan(
      Date.parse(original.updatedAt),
    );
    for (const key of [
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
      'customFutureField',
    ]) {
      expect(stored[key]).toEqual(original[key]);
    }

    // Результат валиден для рантайма.
    const parsed = normalizePartyRecord(stored);
    expect(parsed).not.toBeNull();
    expect(parsed?.v).toBe(2);
    expect(parsed?.invite).toEqual(original.invite);
    expect(parsed?.display).toEqual(original.display);
    expect(parsed?.members).toHaveLength(2);
    expect(parsed?.grants).toHaveLength(1);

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
    expect(stored.v).toBe(2);
    expect(stored.rev).toBe(8);
    expect(stored.initiative).toBeUndefined();
    expect(stored.invite).toBeNull();
    expect(stored.display).toBeUndefined();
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
    expect(first.v).toBe(2);

    const second = readJsonFile<Record<string, any>>(
      partyPath(workspace.dataDir, 'p_0000000004'),
    );
    expect(second.invite).toBeNull();
    expect(second.display).toEqual(derivedDisplayOnly.display);
    expect(second.v).toBe(2);
  });

  it('битые записи очищаются без ключа (они не могут быть производными)', () => {
    const ownerUid = newUid();
    const party = makePartyV1({
      ownerUid,
      invite: 'malformed',
      display: 'malformed',
      init: false,
    });
    const file = seedParty(party);
    const original = readJsonFile<Record<string, any>>(file);

    const run = runUpgradeJson(args('--apply', false));
    expect(run.status).toBe(0);
    expect(run.json.inviteKey.source).toBe('none');
    const change = run.json.changes.find(
      (item: { kind: string }) => item.kind === 'party',
    );
    expect(change.details).toMatchObject({
      invite: 'cleared',
      display: 'cleared',
      revFrom: 7,
      revTo: 8,
    });
    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(2);
    expect(stored.invite).toBeNull();
    expect(stored.display).toBeUndefined();
    expect(normalizePartyRecord(stored)).not.toBeNull();
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
  });
});

describe('v2 no-op и ошибки', () => {
  it('стол v2 — no-op: файл не меняется, очистка не выполняется, .bak не создаётся', () => {
    const ownerUid = newUid();
    const party = makePartyV2({
      ownerUid,
      invite: 'random',
      display: 'random',
    });
    const file = seedParty(party);
    const before = snapshotTree(workspace.root);

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(0);
    expect(dry.json.changes).toEqual([]);
    expect(dry.json.counts.parties).toMatchObject({
      scanned: 1,
      changed: 0,
      unchanged: 1,
    });
    expect(snapshotTree(workspace.root)).toEqual(before);

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.changes).toEqual([]);
    expect(applied.json.backup).toBeNull();
    expect(snapshotTree(workspace.root)).toEqual(before);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
  });

  it('v3 и v0/без версии — ошибки без перезаписи', () => {
    const ownerUid = newUid();
    const base = makePartyV1({ ownerUid, invite: 'none', display: 'none' });
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...base, v: 3 }, 'новее поддерживаемой'],
      [{ ...base, v: 0 }, 'ниже входной'],
      [{ ...base, v: undefined }, 'отсутствует или нечисловая'],
    ];
    for (const [party, expected] of cases) {
      const file = seedParty(party);
      const before = snapshotTree(workspace.root);
      const run = runUpgradeJson(args('--apply'));
      expect(run.status).toBe(1);
      expect(run.json.errors[0].message).toContain(expected);
      expect(snapshotTree(workspace.root)).toEqual(before);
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
    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('владелец не является gm');
    expect(snapshotTree(workspace.root)).toEqual(before);
    expect(path.basename(file)).toBe('party.json');
  });
});
