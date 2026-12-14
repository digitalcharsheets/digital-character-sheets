import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';

import {
  createUpgradeWorkspace,
  makeDocsFile,
  makeInvitesFile,
  makePartyV2,
  makeSharesFile,
  PARTY_ID,
  partyPath,
  removeWorkspace,
  runUpgradeJson,
  snapshotTree,
  writeJsonFile,
  type UpgradeWorkspace,
} from '@tests/support/data-upgrade-fixtures';

/**
 * `shares.json`, docs (`notes/shared/journal`) и named invites (`invites.json`)
 * остаются v1: скрипт только проверяет структуру и версию, файлы не
 * переписывает; версии > 1 и битые файлы — ошибка без записи.
 */

let workspace: UpgradeWorkspace;

beforeEach(() => {
  workspace = createUpgradeWorkspace();
  writeJsonFile(
    partyPath(workspace.dataDir, PARTY_ID),
    makePartyV2({ ownerUid: newUid(), invite: 'none', display: 'none' }),
  );
});

afterEach(() => {
  removeWorkspace(workspace.root);
});

const args = (mode: '--apply' | '--dry-run') => [
  mode,
  '--data-dir',
  workspace.dataDir,
];

function seedAll(): { shares: string; notes: string; invites: string } {
  const uid = newUid();
  const shares = path.join(workspace.dataDir, 'shares.json');
  writeJsonFile(shares, makeSharesFile(uid));
  const notes = partyPath(workspace.dataDir, PARTY_ID, 'notes.json');
  writeJsonFile(notes, makeDocsFile());
  const shared = partyPath(workspace.dataDir, PARTY_ID, 'shared.json');
  writeJsonFile(shared, makeDocsFile());
  const journal = partyPath(workspace.dataDir, PARTY_ID, 'journal.json');
  writeJsonFile(journal, makeDocsFile());
  const invites = partyPath(workspace.dataDir, PARTY_ID, 'invites.json');
  writeJsonFile(invites, makeInvitesFile());
  return { shares, notes, invites };
}

describe('v1: только проверка и отчёт', () => {
  it('dry-run: exit 0, файлы не меняются, счётчики checked/unchanged', () => {
    const files = seedAll();
    const before = snapshotTree(workspace.root);
    const run = runUpgradeJson(args('--dry-run'));
    expect(run.status).toBe(0);
    expect(run.json.ok).toBe(true);
    expect(run.json.changes).toEqual([]);
    expect(run.json.counts).toMatchObject({
      docs: { checked: 3, unchanged: 3 },
      invites: { checked: 1, unchanged: 1 },
      shares: { checked: 1, unchanged: 1 },
      parties: { scanned: 1, changed: 0, unchanged: 1 },
    });
    expect(snapshotTree(workspace.root)).toEqual(before);
    for (const file of Object.values(files)) {
      expect(fs.existsSync(file)).toBe(true);
    }
  });

  it('apply: файлы не переписываются, бэкап не нужен', () => {
    seedAll();
    const before = snapshotTree(workspace.root);
    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    expect(run.json.backup).toBeNull();
    expect(run.json.counts.applied).toBe(0);
    expect(run.json.errors).toEqual([]);
    expect(snapshotTree(workspace.root)).toEqual(before);
    expect(fs.readdirSync(workspace.root)).toEqual(['data']);
  });
});

describe('ошибки версий и структуры', () => {
  it('shares.json версии 2 — ошибка, файл не переписывается', () => {
    const uid = newUid();
    const file = path.join(workspace.dataDir, 'shares.json');
    writeJsonFile(file, { ...makeSharesFile(uid), version: 2 });
    const before = snapshotTree(workspace.root);
    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('новее поддерживаемой');
    expect(run.json.errors[0].path).toBe('shares.json');
    expect(run.json.backup).toBeNull();
    expect(snapshotTree(workspace.root)).toEqual(before);
  });

  it('shares.json без версии/с чужой версией и битые записи — ошибка', () => {
    const uid = newUid();
    const file = path.join(workspace.dataDir, 'shares.json');
    for (const [data, expected] of [
      [{ shares: {} }, 'не поддерживается'],
      [{ version: '1', shares: {} }, 'не поддерживается'],
      [
        { ...makeSharesFile(uid), shares: { 'not-hex': { uid } } },
        'невалидных записей',
      ],
      [{ ...makeSharesFile(uid), shares: [] }, 'shares не объект'],
    ] as Array<[Record<string, unknown>, string]>) {
      writeJsonFile(file, data);
      const before = snapshotTree(workspace.root);
      const run = runUpgradeJson(args('--dry-run'));
      expect(run.status).toBe(1);
      expect(run.json.errors[0].message).toContain(expected);
      expect(snapshotTree(workspace.root)).toEqual(before);
    }
  });

  it('docs v2 и invites v2 — ошибка, файлы не трогаются', () => {
    const notes = partyPath(workspace.dataDir, PARTY_ID, 'notes.json');
    writeJsonFile(notes, { ...makeDocsFile(), v: 2 });
    const invites = partyPath(workspace.dataDir, PARTY_ID, 'invites.json');
    writeJsonFile(invites, { ...makeInvitesFile(), v: 2 });
    const before = snapshotTree(workspace.root);
    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(1);
    const messages = (run.json.errors as Array<{ message: string }>)
      .map((error) => error.message)
      .join('\n');
    expect(messages).toContain('notes.json');
    expect(messages).toContain('invites.json');
    expect(messages).toContain('новее поддерживаемой');
    expect(snapshotTree(workspace.root)).toEqual(before);
  });

  it('docs v1 с невалидной структурой и битый JSON — ошибка', () => {
    const shared = partyPath(workspace.dataDir, PARTY_ID, 'shared.json');
    writeJsonFile(shared, {
      v: 1,
      rev: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const run = runUpgradeJson(args('--dry-run'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('невалидную структуру');

    writeJsonFile(shared, makeDocsFile());
    const journal = partyPath(workspace.dataDir, PARTY_ID, 'journal.json');
    fs.writeFileSync(journal, '{broken');
    const broken = runUpgradeJson(args('--dry-run'));
    expect(broken.status).toBe(1);
    expect(
      (broken.json.errors as Array<{ message: string }>).some((error) =>
        error.message.includes('валидным JSON'),
      ),
    ).toBe(true);
  });

  it('named invites v1 с не-массивом invites — ошибка', () => {
    const invites = partyPath(workspace.dataDir, PARTY_ID, 'invites.json');
    writeJsonFile(invites, { v: 1, invites: {} });
    const run = runUpgradeJson(args('--dry-run'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('invites не массив');
  });
});
