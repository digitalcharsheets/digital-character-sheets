import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { listPluginManifests } from '@/games/plugin-manifests';
import {
  assertDataBaseline,
  DataBaselineError,
} from '@/lib/data-baseline/preflight';
import { getDataBaselineVersions } from '@/lib/data-baseline/versions';

import { removeDir, useTempDataDir } from '@tests/support';
import { writeDataFile } from '@tests/support/preflight-fixtures';

let dataDir = '';
let write: (relativePath: string, content: unknown) => string;

type DataBaselineReport = Awaited<ReturnType<typeof assertDataBaseline>>;
type DataBaselineViolation = DataBaselineReport['violations'][number];

/**
 * Отчёт preflight без исключения: `assertDataBaseline` — публичная точка
 * старта, тесты читают её отчёт и через ошибку, чтобы не заводить второй
 * тест-символ в публичном модуле.
 */
async function preflight(
  options: Parameters<typeof assertDataBaseline>[0] = {},
): Promise<DataBaselineReport> {
  try {
    return await assertDataBaseline(options);
  } catch (error) {
    if (error instanceof DataBaselineError) return error.report;
    throw error;
  }
}

const manifests = listPluginManifests();
const baseline = getDataBaselineVersions();

const OLD_PROFILE_VERSION = 8;

beforeEach(() => {
  dataDir = useTempDataDir();
  write = (relativePath, content) =>
    writeDataFile(dataDir, relativePath, content);
});

afterEach(() => {
  delete process.env.DCS_DATA_DIR;
  removeDir(dataDir);
});

function byPath(
  report: DataBaselineReport,
): Map<string, DataBaselineViolation> {
  return new Map(
    report.violations.map((violation) => [violation.path, violation]),
  );
}

describe('data baseline: версии и обход', () => {
  it('берёт версии листов из манифестов, остальное — из схем', () => {
    expect(baseline.profile).toBe(9);
    expect(baseline.scene).toBe(3);
    expect(baseline.party).toBe(2);
    expect(manifests.length).toBeGreaterThan(0);
    expect(baseline.characters).toEqual(
      Object.fromEntries(
        manifests.map((manifest) => [manifest.id, manifest.schemaVersion]),
      ),
    );
    expect(
      manifests.map((manifest) => manifest.schemaVersion).sort((a, b) => a - b),
    ).toEqual([4, 5, 9, 11]);
  });

  it('пустой и ещё не созданный data-dir стартуют', async () => {
    const empty = await preflight();
    expect(empty.ok).toBe(true);
    expect(empty.violations).toEqual([]);
    expect(empty.checked).toEqual({
      profiles: 0,
      characters: 0,
      scenes: 0,
      parties: 0,
    });

    const missingDir = path.join(dataDir, 'nested', 'missing');
    const missing = await preflight({ dataDir: missingDir });
    expect(missing.ok).toBe(true);
    expect(fs.existsSync(missingDir)).toBe(false);
    await expect(
      assertDataBaseline({ dataDir: missingDir }),
    ).resolves.toMatchObject({
      ok: true,
    });
  });

  it('принимает текущие версии в рабочих и .trash-каталогах', async () => {
    write('users/u1/user.json', { schemaVersion: baseline.profile });
    write('.trash/users/u1-20260101/user.json', {
      schemaVersion: baseline.profile,
    });
    for (const manifest of manifests) {
      for (const root of ['users/u1', '.trash/users/u1-20260101']) {
        for (const dir of ['characters', 'archive', 'trash']) {
          write(`${root}/${dir}/${manifest.id}.json`, {
            systemId: manifest.id,
            schemaVersion: manifest.schemaVersion,
          });
        }
      }
    }
    for (const root of [
      'parties/p_0123456789',
      '.trash/parties/p_0123456789-20260101',
    ]) {
      write(`${root}/party.json`, { v: baseline.party });
      write(`${root}/scenes/sc_0123456789.json`, { v: baseline.scene });
    }

    const report = await preflight();
    expect(report.ok).toBe(true);
    expect(report.violations).toEqual([]);
    expect(report.checked).toEqual({
      profiles: 2,
      characters: manifests.length * 6,
      scenes: 2,
      parties: 2,
    });
  });

  it('ловит старые версии каждого типа с путём, типом и версией', async () => {
    write('users/u1/user.json', { schemaVersion: OLD_PROFILE_VERSION });
    const oldSheetVersions = manifests.map(
      (manifest) => manifest.schemaVersion - 1,
    );
    manifests.forEach((manifest, index) => {
      write(`users/u1/characters/old-${index}.json`, {
        systemId: manifest.id,
        schemaVersion: oldSheetVersions[index],
      });
    });
    write('parties/p_0123456789/scenes/sc_old1.json', { v: 1 });
    write('parties/p_0123456789/scenes/sc_old2.json', { v: 2 });
    write('parties/p_0123456789/party.json', { v: 1 });

    const report = await preflight();
    expect(report.ok).toBe(false);
    const found = byPath(report);
    expect(found.get('users/u1/user.json')).toMatchObject({
      kind: 'profile',
      reason: 'older',
      version: OLD_PROFILE_VERSION,
      expected: baseline.profile,
    });
    manifests.forEach((manifest, index) => {
      expect(found.get(`users/u1/characters/old-${index}.json`)).toMatchObject({
        kind: 'character',
        reason: 'older',
        version: oldSheetVersions[index],
        expected: manifest.schemaVersion,
        systemId: manifest.id,
      });
    });
    for (const [sceneId, version] of [
      ['sc_old1', 1],
      ['sc_old2', 2],
    ] as const) {
      expect(
        found.get(`parties/p_0123456789/scenes/${sceneId}.json`),
      ).toMatchObject({
        kind: 'scene',
        reason: 'older',
        version,
        expected: baseline.scene,
      });
    }
    expect(found.get('parties/p_0123456789/party.json')).toMatchObject({
      kind: 'party',
      reason: 'older',
      version: 1,
      expected: baseline.party,
    });
    expect(report.violations).toHaveLength(1 + manifests.length + 2 + 1);
    expect(report.checked).toEqual({
      profiles: 1,
      characters: manifests.length,
      scenes: 2,
      parties: 1,
    });
    expect([...oldSheetVersions].sort((a, b) => a - b)).toEqual([3, 4, 8, 10]);
  });

  it('отказывает на версиях новее поддерживаемой', async () => {
    write('users/u1/user.json', { schemaVersion: baseline.profile + 1 });
    manifests.forEach((manifest, index) => {
      write(`users/u1/characters/new-${index}.json`, {
        systemId: manifest.id,
        schemaVersion: manifest.schemaVersion + 1,
      });
    });
    write('parties/p_0123456789/party.json', { v: baseline.party + 1 });
    write('parties/p_0123456789/scenes/sc_new.json', {
      v: baseline.scene + 1,
    });

    const report = await preflight();
    expect(report.ok).toBe(false);
    expect(report.violations).toHaveLength(1 + manifests.length + 1 + 1);
    for (const violation of report.violations) {
      expect(violation.reason).toBe('newer');
    }
  });

  it('ловит отсутствующую, нечисловую и нецелую версию', async () => {
    write('users/u1/user.json', { schemaVersion: '9' });
    write('users/u2/user.json', {});
    write('users/u3/characters/str.json', {
      systemId: manifests[0].id,
      schemaVersion: String(manifests[0].schemaVersion),
    });
    write('users/u3/characters/missing.json', {
      systemId: manifests[0].id,
    });
    write('users/u3/characters/float.json', {
      systemId: manifests[0].id,
      schemaVersion: manifests[0].schemaVersion + 0.5,
    });
    write('parties/p_0123456789/party.json', { v: '2' });
    write('parties/p_0123456789/scenes/sc_str.json', { v: true });

    const report = await preflight();
    expect(report.ok).toBe(false);
    const found = byPath(report);
    expect(found.get('users/u1/user.json')).toMatchObject({
      kind: 'profile',
      reason: 'invalid_version',
      version: null,
    });
    expect(found.get('users/u2/user.json')).toMatchObject({
      kind: 'profile',
      reason: 'missing_version',
      version: null,
    });
    expect(found.get('users/u3/characters/str.json')).toMatchObject({
      kind: 'character',
      reason: 'invalid_version',
      version: null,
      expected: manifests[0].schemaVersion,
    });
    expect(found.get('users/u3/characters/missing.json')).toMatchObject({
      kind: 'character',
      reason: 'missing_version',
      expected: manifests[0].schemaVersion,
    });
    expect(found.get('users/u3/characters/float.json')).toMatchObject({
      kind: 'character',
      reason: 'invalid_version',
    });
    expect(found.get('parties/p_0123456789/party.json')).toMatchObject({
      kind: 'party',
      reason: 'invalid_version',
    });
    expect(found.get('parties/p_0123456789/scenes/sc_str.json')).toMatchObject({
      kind: 'scene',
      reason: 'invalid_version',
    });
    expect(report.violations).toHaveLength(7);
  });

  it('отказывает листу без systemId и с неизвестным плагином', async () => {
    write('users/u1/characters/no-system.json', {
      schemaVersion: manifests[0].schemaVersion,
    });
    write('users/u1/characters/empty-system.json', {
      systemId: '  ',
      schemaVersion: manifests[0].schemaVersion,
    });
    write('users/u1/characters/unknown.json', {
      systemId: 'missing-plugin',
      schemaVersion: 1,
    });

    const report = await preflight();
    expect(report.ok).toBe(false);
    const found = byPath(report);
    expect(found.get('users/u1/characters/no-system.json')).toMatchObject({
      kind: 'character',
      reason: 'missing_system_id',
      version: manifests[0].schemaVersion,
      expected: null,
    });
    expect(found.get('users/u1/characters/empty-system.json')).toMatchObject({
      kind: 'character',
      reason: 'missing_system_id',
    });
    expect(found.get('users/u1/characters/unknown.json')).toMatchObject({
      kind: 'character',
      reason: 'unknown_system',
      systemId: 'missing-plugin',
      version: 1,
      expected: null,
    });
    expect(report.violations).toHaveLength(3);
  });

  it('отказывает нечитаемому JSON и JSON не-объекту', async () => {
    write('users/u1/user.json', '{broken');
    write('users/u1/characters/not-object.json', '[]');
    write('users/u2/characters/ok.json', {
      systemId: manifests[0].id,
      schemaVersion: manifests[0].schemaVersion,
    });
    write('parties/p_0123456789/party.json', 'not json');

    const report = await preflight();
    expect(report.ok).toBe(false);
    const found = byPath(report);
    expect(found.get('users/u1/user.json')).toMatchObject({
      kind: 'profile',
      reason: 'unreadable',
      version: null,
      expected: baseline.profile,
    });
    expect(found.get('users/u1/characters/not-object.json')).toMatchObject({
      kind: 'character',
      reason: 'unreadable',
      expected: null,
    });
    expect(found.get('parties/p_0123456789/party.json')).toMatchObject({
      kind: 'party',
      reason: 'unreadable',
      expected: baseline.party,
    });
  });

  it('пропускает .bak/history/quarantine/mail/shares/index/settings/.state/meta/tmp и docs', async () => {
    write('users/u1/user.json.bak', { schemaVersion: 1 });
    write('users/u1.bak/user.json', { schemaVersion: 1 });
    write('parties/p_0123456789.bak/party.json', { v: 1 });
    write('users/u1/characters/old.json.bak', {
      systemId: manifests[0].id,
      schemaVersion: 1,
    });
    write('users/u1/characters/old.bak.json', {
      systemId: manifests[0].id,
      schemaVersion: 1,
    });
    write('users/u1/characters/old.json.tmp', {
      systemId: manifests[0].id,
      schemaVersion: 1,
    });
    write('users/u1/characters/old.tmp.json', {
      systemId: manifests[0].id,
      schemaVersion: 1,
    });
    write('users/u1/characters/old.meta.json', {
      systemId: manifests[0].id,
      schemaVersion: 1,
    });
    write('users/u1/characters/meta.json', { schemaVersion: 1 });
    write('users/u1/history/h.jsonl', '{"source":"migration"}\n');
    write('users/u1/history/h.json', { schemaVersion: 1 });
    write('users/u1/.quarantine/q.json', { schemaVersion: 1 });
    write('.quarantine/u1/q.json', { schemaVersion: 1 });
    write('.trash/users/u1-20260101/meta.json', { schemaVersion: 1 });
    write('.trash/users/u1-20260101/user.json.bak', { schemaVersion: 1 });
    write('.trash/users/u1-20260101/history/h.json', { schemaVersion: 1 });
    write('parties/p_0123456789/party.json.bak', { v: 1 });
    write('parties/p_0123456789/scenes/sc_old.json.bak', { v: 1 });
    write('parties/p_0123456789/scenes/sc_old.meta.json', { v: 1 });
    write('parties/p_0123456789/scenes/meta.json', { v: 1 });
    write('parties/p_0123456789/notes.json', { v: 1 });
    write('parties/p_0123456789/shared.json', { v: 1 });
    write('parties/p_0123456789/journal.json', { v: 1 });
    write('parties/p_0123456789/invites.json', { v: 1 });
    write('parties/p_0123456789/docs/doc.json', { v: 1 });
    write('mail/outbox/old.json', { v: 1 });
    write('shares.json', { version: 1 });
    write('index/logins.json', { version: 1 });
    write('settings/game-catalog.json', { version: 1 });
    write('.state/rate-limit.json', { version: 1 });
    write('.session-secret', 'secret-session-value');
    write('.initial-admin.txt', 'secret-admin-password');
    write('users/u1/characters/current.json', {
      systemId: manifests[0].id,
      schemaVersion: manifests[0].schemaVersion,
    });

    const report = await preflight();
    expect(report.ok).toBe(true);
    expect(report.violations).toEqual([]);
    expect(report.checked).toEqual({
      profiles: 0,
      characters: 1,
      scenes: 0,
      parties: 0,
    });
  });
});
