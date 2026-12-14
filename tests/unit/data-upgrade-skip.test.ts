import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createUpgradeWorkspace,
  INVITE_KEY_BASE64,
  makeBaselineSheet,
  makeLegacyProfile8,
  plainSystem,
  readJsonFile,
  removeWorkspace,
  runUpgradeJson,
  seedUpgradeFixture,
  snapshotTree,
  userPath,
  writeJsonFile,
  writeTextFile,
  type UpgradeWorkspace,
} from '@tests/support/data-upgrade-fixtures';

/**
 * Пропуски: `*.bak`, `history/`, `.quarantine/`, `mail/`, sessions/tokens,
 * `security/`, `index/`, `consents.jsonl`, `settings/`, `.state/`,
 * `.initial-admin.txt`, `.session-secret`, `.lock/`, `*.meta.json`, `*.tmp`
 * и файлы вне схемы не читаются/не меняются; на пропущенное — строка отчёта;
 * секреты из них не попадают в вывод.
 */

let workspace: UpgradeWorkspace;

beforeEach(() => {
  workspace = createUpgradeWorkspace();
});

afterEach(() => {
  removeWorkspace(workspace.root);
});

const args = (mode: '--apply' | '--dry-run') => [
  mode,
  '--data-dir',
  workspace.dataDir,
  '--invite-key',
  INVITE_KEY_BASE64,
];

const SECRETS = [
  'quarantine-secret',
  'mail-secret',
  'outbox-secret',
  'sessions-secret',
  'email-tokens-secret',
  'tokens-secret',
  'consents-secret',
  'security-secret',
  'settings-secret',
  'extra-secret',
  'custom-secret',
  'bootstrap-admin-secret-value',
  '0123456789abcdef0123456789abcdef',
];

function seedSkipped(fixture: ReturnType<typeof seedUpgradeFixture>): void {
  const dataDir = workspace.dataDir;
  const write = (relative: string, content: string) =>
    writeTextFile(path.join(dataDir, relative), content);

  write('shares.json.bak', '{"version":1,"shares":{}}');
  write(`users/${fixture.uidEmail}/user.json.bak`, '{"schemaVersion":7}');
  write(
    `users/${fixture.uidEmail}/characters/${fixture.activeSheetId}.json.bak`,
    '{"schemaVersion":2}',
  );
  write('legacy.bak', 'old');

  write('.quarantine/report.jsonl', '{"secret":"quarantine-secret"}\n');
  write('mail/events.jsonl', '{"secret":"mail-secret"}\n');
  write('mail/outbox/m-1.json', '{"secret":"outbox-secret"}');
  write('sessions.json', '{"secret":"sessions-secret"}');
  write('email-tokens.json', '{"secret":"email-tokens-secret"}');
  write('tokens.json', '{"secret":"tokens-secret"}');
  write('consents.jsonl', '{"secret":"consents-secret"}\n');
  write('security/audit.log', '{"secret":"security-secret"}\n');
  write('index/logins.json', '{"version":1}');
  write('settings/site.json', '{"secret":"settings-secret"}');
  write('.lock/owner', 'pid');
  write('.state/rate-limit.json.93876.tmp', '');
  write(
    `users/${fixture.uidEmail}/trash/${fixture.trashSheetId}.meta.json`,
    '{"version":1,"kind":"character"}',
  );
  write(`users/${fixture.uidEmail}/characters/orphan.tmp`, 'tmp');
  write('extra.json', '{"secret":"extra-secret"}');
  write('custom/notes.txt', 'custom');
  write(`users/${fixture.uidEmail}/custom/data.json`, '{"x":1}');
  write(`users/${fixture.uidEmail}/characters/notes.txt`, 'not json');
  write(
    `users/${fixture.uidEmail}/history/${fixture.activeSheetId}.jsonl`,
    '{"v":1,"id":"seed","at":"2026-01-02T03:04:05.000Z","source":"create","changes":[],"summary":{"changed":0,"added":0,"removed":0,"bulk":0}}\n',
  );
}

describe('пропуски: отчёт и неизменность', () => {
  it('dry-run перечисляет пропуски; apply их не трогает; секреты не печатаются', () => {
    const fixture = seedUpgradeFixture(workspace);
    seedSkipped(fixture);
    const before = snapshotTree(workspace.dataDir);
    const guardedPrefixes = [
      '.quarantine/',
      'mail/',
      'security/',
      'index/',
      'settings/',
      '.state/',
      '.lock/',
      'custom/',
      `users/${fixture.uidEmail}/custom/`,
      `users/${fixture.uidEmail}/history/`,
    ];
    const guardedFiles = new Set([
      'shares.json.bak',
      'legacy.bak',
      'sessions.json',
      'email-tokens.json',
      'tokens.json',
      'consents.jsonl',
      '.initial-admin.txt',
      '.session-secret',
      'extra.json',
      // .bak изменяемых файлов по политике один: он заменяется предыдущей
      // версией (user.json/лист меняются), поэтому их в «неизменные» не берём.
      `users/${fixture.uidEmail}/characters/notes.txt`,
      `users/${fixture.uidEmail}/trash/${fixture.trashSheetId}.meta.json`,
      `users/${fixture.uidEmail}/custom/data.json`,
      `users/${fixture.uidEmail}/characters/orphan.tmp`,
    ]);
    const guardedPaths = before
      .map((entry) => entry.path)
      .filter(
        (entryPath) =>
          guardedFiles.has(entryPath) ||
          guardedPrefixes.some((prefix) => entryPath.startsWith(prefix)),
      );

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(2);
    const rows = dry.json.skipped as Array<{ path: string; reason: string }>;
    const expected = [
      ['shares.json.bak', '*.bak'],
      [`users/${fixture.uidEmail}/user.json.bak`, '*.bak'],
      [
        `users/${fixture.uidEmail}/characters/${fixture.activeSheetId}.json.bak`,
        '*.bak',
      ],
      ['legacy.bak', '*.bak'],
      ['.quarantine', 'служебный каталог'],
      ['mail', 'служебный каталог'],
      ['security', 'служебный каталог'],
      ['index', 'служебный каталог'],
      ['settings', 'служебный каталог'],
      ['.state', 'служебный каталог'],
      ['.lock', 'служебный каталог'],
      ['sessions.json', 'секрет/служебный файл'],
      ['email-tokens.json', 'секрет/служебный файл'],
      ['tokens.json', 'секрет/служебный файл'],
      ['consents.jsonl', 'секрет/служебный файл'],
      ['.initial-admin.txt', 'секрет/служебный файл'],
      ['.session-secret', 'секрет/служебный файл'],
      ['extra.json', 'вне схемы'],
      ['custom', 'вне схемы'],
      [`users/${fixture.uidEmail}/custom`, 'вне схемы'],
      [`users/${fixture.uidEmail}/characters/notes.txt`, 'не JSON'],
      [
        `users/${fixture.uidEmail}/trash/${fixture.trashSheetId}.meta.json`,
        'метаданные',
      ],
      [`users/${fixture.uidEmail}/history/`, 'history/'],
      [`users/${fixture.uidEmail}/characters/orphan.tmp`, '*.tmp'],
    ] as Array<[string, string]>;
    for (const [expectedPath, reasonPart] of expected) {
      const row = rows.find((item) => item.path === expectedPath);
      expect(row, `нет строки пропуска для ${expectedPath}`).toBeTruthy();
      expect(row!.reason).toContain(reasonPart);
    }
    for (const secret of SECRETS) {
      expect(dry.stdout, secret).not.toContain(secret);
    }
    expect(snapshotTree(workspace.dataDir)).toEqual(before);

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    const afterMap = new Map(
      snapshotTree(workspace.dataDir).map((entry) => [entry.path, entry]),
    );
    for (const entryPath of guardedPaths) {
      const beforeEntry = before.find((entry) => entry.path === entryPath);
      if (
        entryPath ===
        `users/${fixture.uidEmail}/history/${fixture.activeSheetId}.jsonl`
      ) {
        // Единственный файл истории, который дописывается: старая строка цела.
        const raw = fs.readFileSync(
          path.join(workspace.dataDir, entryPath),
          'utf8',
        );
        expect(raw).toContain('"id":"seed"');
        expect(raw).toContain('"source":"migration"');
        continue;
      }
      expect(
        afterMap.get(entryPath),
        `пропущенный путь изменился: ${entryPath}`,
      ).toEqual(beforeEntry);
    }
    for (const secret of SECRETS) {
      expect(applied.stdout, secret).not.toContain(secret);
    }
    // Для пропущенных .bak рядом не появляются новые .bak; у изменённых
    // файлов один .bak заменён предыдущей (0.48) версией.
    for (const path_ of [
      'shares.json.bak',
      'legacy.bak',
      `users/${fixture.uidEmail}/user.json.bak`,
      `users/${fixture.uidEmail}/characters/${fixture.activeSheetId}.json.bak`,
    ]) {
      expect(fs.existsSync(path.join(workspace.dataDir, `${path_}.bak`))).toBe(
        false,
      );
    }
    expect(
      readJsonFile<Record<string, unknown>>(
        path.join(
          workspace.dataDir,
          'users',
          fixture.uidEmail,
          'user.json.bak',
        ),
      ).schemaVersion,
    ).toBe(8);
    expect(
      readJsonFile<Record<string, unknown>>(
        path.join(
          workspace.dataDir,
          'users',
          fixture.uidEmail,
          'characters',
          `${fixture.activeSheetId}.json.bak`,
        ),
      ).schemaVersion,
    ).toBe(fixture.plain.inputVersion);
    expect(
      readJsonFile<Record<string, unknown>>(
        path.join(
          workspace.dataDir,
          'users',
          fixture.uidEmail,
          'characters',
          `${fixture.activeSheetId}.json`,
        ),
      ).schemaVersion,
    ).toBe(fixture.plain.targetVersion);
  });

  it('history/ baseline-листа не читается и не меняется; остальные листы получают маркеры', () => {
    const fixture = seedUpgradeFixture(workspace);
    const system = plainSystem();
    const baselineId = 'char-baseline';
    writeJsonFile(
      path.join(
        workspace.dataDir,
        'users',
        fixture.uidEmail,
        'characters',
        `${baselineId}.json`,
      ),
      makeBaselineSheet(system, baselineId),
    );
    const historyFile = path.join(
      workspace.dataDir,
      'users',
      fixture.uidEmail,
      'history',
      `${baselineId}.jsonl`,
    );
    const historyContent =
      '{"v":1,"id":"baseline-history","at":"2026-01-02T03:04:05.000Z","source":"create","changes":[],"summary":{"changed":0,"added":0,"removed":0,"bulk":0}}\n';
    writeTextFile(historyFile, historyContent);

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(2);
    expect(dry.json.skipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: `users/${fixture.uidEmail}/history/`,
          reason: expect.stringContaining('history/'),
        }),
      ]),
    );
    expect(dry.stdout).not.toContain('baseline-history');

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(fs.readFileSync(historyFile, 'utf8')).toBe(historyContent);
    expect(fs.existsSync(`${historyFile}.bak`)).toBe(false);
    expect(
      fs.existsSync(
        path.join(
          workspace.dataDir,
          'users',
          fixture.uidScrypt,
          'history',
          `${fixture.rankSheetId}.jsonl`,
        ),
      ),
    ).toBe(true);
    expect(
      readJsonFile(
        path.join(workspace.dataDir, 'users', fixture.uidEmail, 'user.json'),
      ).schemaVersion,
    ).toBe(9);
  });

  it('чистый профиль без пропусков: список пропусков пуст', () => {
    writeJsonFile(
      userPath(workspace.dataDir, '3b4462d0-1111-4111-8111-111111111111'),
      makeLegacyProfile8('3b4462d0-1111-4111-8111-111111111111'),
    );
    const run = runUpgradeJson(['--dry-run', '--data-dir', workspace.dataDir]);
    expect(run.status).toBe(2);
    expect(run.json.skipped).toEqual([]);
  });
});
