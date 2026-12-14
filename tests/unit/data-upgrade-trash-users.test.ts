import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { normalizeCharacterRecord } from '@/lib/character-version';
import { newUid } from '@/lib/ids';
import { normalizeStoredUser } from '@/lib/user-schema';

import {
  historySeedLine,
  makeLegacyProfile8,
  makeLegacySheet,
  plainSystem,
  readJsonFile,
  runUpgradeJson,
  setupUpgradeWorkspace,
  SHADOW_SUFFIX,
  upgradeArgs,
  writeJsonFile,
  writeTextFile,
} from '@tests/support/data-upgrade-fixtures';

/**
 * `.trash/users/*` — теневые копии удалённых аккаунтов: профиль и листы
 * конвертируются по тем же правилам, `.bak` рядом, маркер migration — только
 * если каталог history/ тени существует (иначе строка отчёта); `meta.json`
 * не трогается.
 */

const { workspace } = setupUpgradeWorkspace();
const args = (mode: '--apply' | '--dry-run', key = true) =>
  upgradeArgs(workspace.dataDir, mode, { key });

describe('.trash/users: теневые аккаунты', () => {
  it('профиль, листы и history тени конвертируются; meta.json не трогается', () => {
    const uid = newUid();
    const shadowRoot = path.join(
      workspace.dataDir,
      '.trash',
      'users',
      `${uid}-${SHADOW_SUFFIX}`,
    );
    const system = plainSystem();
    writeJsonFile(
      path.join(shadowRoot, 'user.json'),
      makeLegacyProfile8(uid, {
        email: `shadow-${uid.slice(0, 4)}@example.com`,
      }),
    );
    writeJsonFile(
      path.join(shadowRoot, 'characters', 'char-shadow.json'),
      makeLegacySheet(system, { id: 'char-shadow', rev: 2 }),
    );
    writeJsonFile(
      path.join(shadowRoot, 'archive', 'char-arch.json'),
      makeLegacySheet(system, { id: 'char-arch', rev: 1 }),
    );
    writeJsonFile(
      path.join(shadowRoot, 'trash', 'char-tr.json'),
      makeLegacySheet(system, { id: 'char-tr', rev: 1 }),
    );
    writeTextFile(
      path.join(shadowRoot, 'history', 'char-shadow.jsonl'),
      historySeedLine(),
    );
    const meta = path.join(shadowRoot, 'meta.json');
    writeJsonFile(meta, {
      version: 1,
      kind: 'account',
      uid,
      deletedAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2026-01-15T00:00:00.000Z',
    });
    const metaBefore = fs.readFileSync(meta, 'utf8');
    const shadowRel = `.trash/users/${uid}-${SHADOW_SUFFIX}`;

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    expect(run.json.counts).toMatchObject({
      profiles: { scanned: 1, changed: 1 },
      characters: { scanned: 3, changed: 3 },
      historyMarkers: 3,
      bakFiles: 4,
    });
    const paths = (run.json.changes as Array<{ path: string }>).map(
      (change) => change.path,
    );
    expect(paths).toEqual(
      expect.arrayContaining([
        `${shadowRel}/user.json`,
        `${shadowRel}/characters/char-shadow.json`,
        `${shadowRel}/archive/char-arch.json`,
        `${shadowRel}/trash/char-tr.json`,
      ]),
    );
    expect(run.json.skipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: `${shadowRel}/meta.json` }),
      ]),
    );

    const storedProfile = readJsonFile<Record<string, unknown>>(
      path.join(shadowRoot, 'user.json'),
    );
    expect(storedProfile.schemaVersion).toBe(9);
    expect(storedProfile.username).toBe(
      `shadow-${uid.slice(0, 4)}@example.com`,
    );
    expect(storedProfile.email).toBeUndefined();
    expect(
      normalizeStoredUser(uid, storedProfile, '2026-12-14T00:00:00.000Z')
        .changed,
    ).toBe(false);

    for (const [bucket, id] of [
      ['characters', 'char-shadow'],
      ['archive', 'char-arch'],
      ['trash', 'char-tr'],
    ] as const) {
      const file = path.join(shadowRoot, bucket, `${id}.json`);
      const stored = readJsonFile<Record<string, unknown>>(file);
      expect(stored.schemaVersion).toBe(system.targetVersion);
      expect(stored.gameSystem).toBeUndefined();
      expect(normalizeCharacterRecord(stored).supported).toBe(true);
      expect(fs.existsSync(`${file}.bak`)).toBe(true);
      const markerLines = fs
        .readFileSync(path.join(shadowRoot, 'history', `${id}.jsonl`), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      expect(markerLines.at(-1)).toMatchObject({
        source: 'migration',
        changes: [],
      });
    }
    // Существующая строка истории сохранена перед маркером.
    const firstHistory = fs
      .readFileSync(
        path.join(shadowRoot, 'history', 'char-shadow.jsonl'),
        'utf8',
      )
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(firstHistory).toHaveLength(2);
    expect(firstHistory[0]).toMatchObject({ id: 'seed-line' });

    expect(fs.readFileSync(meta, 'utf8')).toBe(metaBefore);
    expect(fs.existsSync(`${meta}.bak`)).toBe(false);
  });

  it('без каталога history/ тень конвертируется, маркер пропускается со строкой отчёта', () => {
    const uid = newUid();
    const shadowRoot = path.join(
      workspace.dataDir,
      '.trash',
      'users',
      `${uid}-${SHADOW_SUFFIX}`,
    );
    const system = plainSystem();
    writeJsonFile(
      path.join(shadowRoot, 'user.json'),
      makeLegacyProfile8(uid, {
        email: `nohist-${uid.slice(0, 4)}@example.com`,
      }),
    );
    writeJsonFile(
      path.join(shadowRoot, 'characters', 'char-nohist.json'),
      makeLegacySheet(system, { id: 'char-nohist' }),
    );
    writeJsonFile(path.join(shadowRoot, 'meta.json'), {
      version: 1,
      kind: 'account',
      uid,
      deletedAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2026-01-15T00:00:00.000Z',
    });

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    expect(run.json.counts.historyMarkers).toBe(0);
    const change = (run.json.changes as Array<Record<string, any>>).find(
      (item) => item.kind === 'character',
    );
    expect(change).toBeTruthy();
    expect(change!.details.historyMarker).toBe('skipped');
    expect(run.json.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: `.trash/users/${uid}-${SHADOW_SUFFIX}/characters/char-nohist.json`,
          message: expect.stringContaining('history/ тени отсутствует'),
        }),
      ]),
    );
    expect(fs.existsSync(path.join(shadowRoot, 'history'))).toBe(false);
    const stored = readJsonFile<Record<string, unknown>>(
      path.join(shadowRoot, 'characters', 'char-nohist.json'),
    );
    expect(stored.schemaVersion).toBe(system.targetVersion);
    expect(
      fs.existsSync(
        path.join(shadowRoot, 'characters', 'char-nohist.json.bak'),
      ),
    ).toBe(true);
  });
});
