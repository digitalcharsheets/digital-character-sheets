import { describe, expect, it } from 'vitest';

import { normalizeCharacterRecord } from '@/lib/character-version';
import { newUid } from '@/lib/ids';

import {
  characterPath,
  rankIds,
  rankSystem,
  readJsonFile,
  runUpgradeJson,
  seedBaselineUser,
  seedLegacySheetAt,
  setupUpgradeWorkspace,
  upgradeArgs,
} from '@tests/support/data-upgrade-fixtures';

/**
 * DH1-выборы развилок: `advancedPath`/`alternatePath` переносятся в
 * `rankChoices` (существующая карта не перетирается, неизвестное имя
 * игнорируется), сами legacy-поля удаляются; результат валиден для
 * текущего normalizeCharacterRecord.
 */

const { workspace } = setupUpgradeWorkspace();
const args = (mode: '--apply' | '--dry-run') =>
  upgradeArgs(workspace.dataDir, mode);

describe('выборы развилок: advancedPath/alternatePath → rankChoices', () => {
  it('переносит оба пути, удаляет legacy-поля, результат валиден', () => {
    const uid = newUid();
    seedBaselineUser(workspace, uid);
    const system = rankSystem();
    const ids = rankIds(system.systemId);
    const file = seedLegacySheetAt(workspace, uid, system, 'char-rank', {
      rev: 2,
    });
    const original = readJsonFile<Record<string, any>>(file);
    expect(original.advancedPath).toBe('Comptroller');
    expect(original.alternatePath).toBe('Chirurgeon');
    expect(original.rankChoices).toBeUndefined();

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    const change = run.json.changes.find(
      (item: { kind: string }) => item.kind === 'character',
    );
    expect(change.details.rankChoices).toEqual({
      transferred: 2,
      keptExisting: 0,
      total: 2,
    });
    expect(change.details.removedFields).toContain('advancedPath');
    expect(change.details.removedFields).toContain('alternatePath');

    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.schemaVersion).toBe(system.targetVersion);
    expect(stored.rankChoices).toEqual({
      [ids.scholar]: ids.comptroller,
      [ids.scribe]: ids.chirurgeon,
    });
    expect(stored.advancedPath).toBeUndefined();
    expect(stored.alternatePath).toBeUndefined();
    expect(stored.rev).toBe(3);

    const parsed = normalizeCharacterRecord(stored);
    expect(parsed.supported).toBe(true);
    expect(parsed.issues).toEqual([]);
    expect(parsed.changed).toBe(false);
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
  });

  it('существующая карта не перетирается: её выборы важнее legacy-путей', () => {
    const uid = newUid();
    seedBaselineUser(workspace, uid);
    const system = rankSystem();
    const ids = rankIds(system.systemId);
    seedLegacySheetAt(workspace, uid, system, 'char-rank', {
      id: 'char-rank',
      rankChoices: {
        [ids.scholar]: ids.lexographer,
        [ids.scribe]: ids.inditor,
      },
      advancedPath: 'Comptroller',
      alternatePath: 'Chirurgeon',
    });
    const file = characterPath(
      workspace.dataDir,
      uid,
      'characters',
      'char-rank',
    );

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    const change = run.json.changes.find(
      (item: { kind: string }) => item.kind === 'character',
    );
    expect(change.details.rankChoices).toEqual({
      transferred: 0,
      keptExisting: 2,
      total: 2,
    });
    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.rankChoices).toEqual({
      [ids.scholar]: ids.lexographer,
      [ids.scribe]: ids.inditor,
    });
    expect(stored.advancedPath).toBeUndefined();
    expect(stored.alternatePath).toBeUndefined();
    expect(normalizeCharacterRecord(stored).changed).toBe(false);
  });

  it('карта дополняется только незанятыми развилками; неизвестное имя игнорируется', () => {
    const uid = newUid();
    seedBaselineUser(workspace, uid);
    const system = rankSystem();
    const ids = rankIds(system.systemId);
    seedLegacySheetAt(workspace, uid, system, 'char-rank', {
      rankChoices: { [ids.scholar]: ids.lexographer },
      advancedPath: 'Comptroller',
      alternatePath: 'Нет такого пути',
    });
    const file = characterPath(
      workspace.dataDir,
      uid,
      'characters',
      'char-rank',
    );

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.rankChoices).toEqual({ [ids.scholar]: ids.lexographer });
  });

  it('без путей создаётся пустая карта (как ensureRankChoices)', () => {
    const uid = newUid();
    seedBaselineUser(workspace, uid);
    const system = rankSystem();
    seedLegacySheetAt(workspace, uid, system, 'char-rank', {
      advancedPath: null,
      alternatePath: null,
    });
    const file = characterPath(
      workspace.dataDir,
      uid,
      'characters',
      'char-rank',
    );

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.rankChoices).toEqual({});
    expect(normalizeCharacterRecord(stored).changed).toBe(false);
  });
});
