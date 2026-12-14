import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { normalizeCharacterRecord } from '@/lib/character-version';
import { newUid } from '@/lib/ids';

import {
  characterPath,
  historySeedLine,
  makeBaselineSheet,
  makeLegacySheet,
  plainSystem,
  readJsonFile,
  runUpgradeJson,
  seedBaselineUser,
  seedLegacySheetAt,
  setupUpgradeWorkspace,
  snapshotTree,
  upgradeArgs,
  writeJsonFile,
  writeTextFile,
} from '@tests/support/data-upgrade-fixtures';

/**
 * Листы: 0.48-версии → baseline, удаление legacy-полей, rev+1, `.bak`,
 * маркер migration в history; ошибки для старых/новых версий и листа без
 * systemId; результат проходит текущий normalizeCharacterRecord.
 */

const { workspace } = setupUpgradeWorkspace();

function sheetFile(uid: string, id: string): string {
  return characterPath(workspace.dataDir, uid, 'characters', id);
}

function historyFile(uid: string, id: string): string {
  return path.join(workspace.dataDir, 'users', uid, 'history', `${id}.jsonl`);
}

const args = (mode: '--apply' | '--dry-run') =>
  upgradeArgs(workspace.dataDir, mode);

describe('обычный лист: legacy-поля, rev, .bak, history', () => {
  it('apply: версия 0.48 → baseline, legacy удалены, поля плагина сохранены', () => {
    const uid = newUid();
    seedBaselineUser(workspace, uid);
    const system = plainSystem();
    const file = seedLegacySheetAt(workspace, uid, system, 'char-legacy', {
      rev: 4,
    });
    // Существующая история: маркер должен дописаться, а не заменить строку.
    const history = historyFile(uid, 'char-legacy');
    writeTextFile(history, historySeedLine());
    const original = readJsonFile<Record<string, any>>(file);

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    const change = run.json.changes.find(
      (item: { kind: string }) => item.kind === 'character',
    );
    expect(change).toMatchObject({
      kind: 'character',
      path: `users/${uid}/characters/char-legacy.json`,
      fromVersion: system.inputVersion,
      toVersion: system.targetVersion,
      applied: true,
      trash: false,
    });
    expect(change.details.removedFields).toEqual([
      'gameSystem',
      'edition',
      'migratedFrom',
      'migratedAt',
      'migratedFromUid',
      'originalFirebaseId',
      'Document ID',
      '_key',
    ]);
    expect(change.details).toMatchObject({
      revFrom: 4,
      revTo: 5,
      historyMarker: 'appended',
      backup: `users/${uid}/characters/char-legacy.json.bak`,
    });

    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.schemaVersion).toBe(system.targetVersion);
    expect(stored.systemId).toBe(system.systemId);
    expect(stored.rev).toBe(5);
    for (const field of [
      'gameSystem',
      'edition',
      'migratedFrom',
      'migratedAt',
      'migratedFromUid',
      'originalFirebaseId',
      'Document ID',
      '_key',
    ]) {
      expect(stored[field]).toBeUndefined();
    }
    // Поля плагина сохранены как были (кроме версии/rev/legacy).
    for (const key of Object.keys(original)) {
      if (
        [
          'schemaVersion',
          'rev',
          'gameSystem',
          'edition',
          'migratedFrom',
          'migratedAt',
          'migratedFromUid',
          'originalFirebaseId',
          'Document ID',
          '_key',
        ].includes(key)
      ) {
        continue;
      }
      expect(stored[key]).toEqual(original[key]);
    }

    // Результат валиден для текущего рантайма: нормализатор ничего не меняет.
    const parsed = normalizeCharacterRecord(stored);
    expect(parsed.supported).toBe(true);
    expect(parsed.issues).toEqual([]);
    expect(parsed.changed).toBe(false);
    expect(parsed.character.schemaVersion).toBe(system.targetVersion);

    // .bak — исходник, история дописана строкой migration.
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
    const lines = fs
      .readFileSync(history, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ id: 'seed-line', source: 'create' });
    expect(lines[1]).toMatchObject({
      v: 1,
      source: 'migration',
      changes: [],
      summary: { changed: 0, added: 0, removed: 0, bulk: 0 },
    });
    expect(typeof lines[1].id).toBe('string');
    expect(Number.isFinite(Date.parse(lines[1].at))).toBe(true);
  });

  it('без каталога history создаёт его и файл с маркером', () => {
    const uid = newUid();
    seedBaselineUser(workspace, uid);
    const system = plainSystem();
    seedLegacySheetAt(workspace, uid, system, 'char-no-history');
    const file = sheetFile(uid, 'char-no-history');

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    expect(
      fs.existsSync(path.dirname(historyFile(uid, 'char-no-history'))),
    ).toBe(true);
    const raw = fs.readFileSync(historyFile(uid, 'char-no-history'), 'utf8');
    const lines = raw
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ source: 'migration', changes: [] });
    expect(readJsonFile(file).schemaVersion).toBe(system.targetVersion);
  });

  it('файл истории без завершающего перевода строки дописывается с новой строки', () => {
    const uid = newUid();
    seedBaselineUser(workspace, uid);
    const system = plainSystem();
    seedLegacySheetAt(workspace, uid, system, 'char-no-newline');
    writeTextFile(
      historyFile(uid, 'char-no-newline'),
      historySeedLine().trimEnd(),
    );

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    const raw = fs.readFileSync(historyFile(uid, 'char-no-newline'), 'utf8');
    const lines = raw
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ id: 'seed-line' });
    expect(lines[1]).toMatchObject({ source: 'migration' });
  });

  it('baseline-лист не переписывается и не получает .bak/маркер', () => {
    const uid = newUid();
    seedBaselineUser(workspace, uid);
    const system = plainSystem();
    const baseline = sheetFile(uid, 'char-baseline');
    writeJsonFile(baseline, makeBaselineSheet(system, 'char-baseline'));
    seedLegacySheetAt(workspace, uid, system, 'char-legacy');
    const before = fs.readFileSync(baseline, 'utf8');
    const beforeStat = fs.statSync(baseline);

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    expect(run.json.changes).toHaveLength(1);
    expect(fs.readFileSync(baseline, 'utf8')).toBe(before);
    expect(fs.statSync(baseline).mtimeMs).toBe(beforeStat.mtimeMs);
    expect(fs.existsSync(`${baseline}.bak`)).toBe(false);
    expect(fs.existsSync(historyFile(uid, 'char-baseline'))).toBe(false);
    expect(run.json.noops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'character',
          path: `users/${uid}/characters/char-baseline.json`,
        }),
      ]),
    );
  });
});

describe('ошибки: systemId и версии', () => {
  it('лист без systemId — ошибка без угадывания; apply не пишет ничего', () => {
    const uid = newUid();
    seedBaselineUser(workspace, uid);
    const system = plainSystem();
    const sheet = makeLegacySheet(system, { id: 'char-nosys' });
    delete sheet.systemId;
    const file = sheetFile(uid, 'char-nosys');
    writeJsonFile(file, sheet);
    const before = snapshotTree(workspace.root);

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(1);
    expect(dry.json.errors[0].message).toContain('нет systemId');

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(1);
    expect(applied.json.backup).toBeNull();
    expect(applied.json.counts.applied).toBe(0);
    expect(snapshotTree(workspace.root)).toEqual(before);
  });

  it('неизвестный systemId — ошибка', () => {
    const uid = newUid();
    seedBaselineUser(workspace, uid);
    const sheet = makeLegacySheet(plainSystem(), { id: 'char-unknown' });
    sheet.systemId = 'unknown-system';
    writeJsonFile(sheetFile(uid, 'char-unknown'), sheet);
    const run = runUpgradeJson(args('--dry-run'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('неизвестный systemId');
  });

  it('версия ниже входной 0.48 — стоп; версия новее целевой — ошибка без перезаписи', () => {
    const uid = newUid();
    seedBaselineUser(workspace, uid);
    const system = plainSystem();

    writeJsonFile(sheetFile(uid, 'char-old'), {
      ...makeLegacySheet(system, { id: 'char-old' }),
      schemaVersion: system.inputVersion - 1,
    });
    const below = runUpgradeJson(args('--dry-run'));
    expect(below.status).toBe(1);
    expect(below.json.errors[0].message).toContain('ниже входной 0.48');

    fs.rmSync(sheetFile(uid, 'char-old'));
    const file = sheetFile(uid, 'char-new');
    writeJsonFile(file, {
      ...makeLegacySheet(system, { id: 'char-new' }),
      schemaVersion: system.targetVersion + 1,
    });
    const before = snapshotTree(workspace.root);
    const above = runUpgradeJson(args('--apply'));
    expect(above.status).toBe(1);
    expect(above.json.errors[0].message).toContain('новее поддерживаемой');
    expect(snapshotTree(workspace.root)).toEqual(before);
    expect(readJsonFile(file).schemaVersion).toBe(system.targetVersion + 1);
  });

  it('лист на целевой версии — no-op, даже если рядом лежат legacy-поля', () => {
    const uid = newUid();
    seedBaselineUser(workspace, uid);
    const system = plainSystem();
    const file = sheetFile(uid, 'char-baseline');
    const baseline = {
      ...makeBaselineSheet(system, 'char-baseline'),
      gameSystem: 'leftover',
    };
    const raw = JSON.stringify(baseline);
    writeJsonFile(file, baseline);

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    expect(run.json.changes).toEqual([]);
    expect(fs.readFileSync(file, 'utf8')).toBe(raw);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
  });

  it('битый JSON листа — ошибка, файл не трогается', () => {
    const uid = newUid();
    seedBaselineUser(workspace, uid);
    const file = sheetFile(uid, 'char-broken');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{nope');
    const run = runUpgradeJson(args('--dry-run'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('валидным JSON');
    expect(fs.readFileSync(file, 'utf8')).toBe('{nope');
  });
});
