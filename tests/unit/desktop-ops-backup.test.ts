import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { cleanupLauncherTemps, tempDir } from '@tests/support/desktop-ops';

import {
  createBackup,
  OpsError,
  restoreData,
} from '../../scripts/desktop-ops.mjs';

/**
 * ─── LANDMARK: DESKTOP OPS BACKUP ──────────────────────────────────────────
 * Обёртки этапа 8: `createBackup` запускает существующий `dcs-backup.mjs`,
 * находит созданный архив по выводу/списку и проверяет SHA-256 + `tar -tzf`;
 * `restoreData` переиспользует `restoreBackup` лаунчера и переводит ошибки в
 * `restore_failed`, не теряя старые данные. Сервер жизненным циклом управляет
 * агент, поэтому здесь только файлы и инъекции.
 */

afterAll(cleanupLauncherTemps);

const sha256 = (file: string): string =>
  crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** Фейковый `ops/dcs-backup.mjs`: пишет архив+sidecar и печатает путь. */
function writeFakeBackupScript(
  appDir: string,
  {
    archiveName = 'dcs-backup-2026-12-25T00-00-00-000Z.tar.gz',
    body = 'fake archive',
    printPath = true,
    exitCode = 0,
  } = {},
): void {
  fs.mkdirSync(path.join(appDir, 'ops'), { recursive: true });
  const source = [
    "import { createHash } from 'node:crypto';",
    "import { mkdirSync, writeFileSync } from 'node:fs';",
    "import path from 'node:path';",
    'const argv = process.argv.slice(2);',
    "const out = argv[argv.indexOf('--out') + 1];",
    "const data = argv[argv.indexOf('--data-dir') + 1];",
    `writeFileSync(path.join(out, '..', 'backup-args.json'), JSON.stringify({ argv, data }));`,
    ...(exitCode !== 0
      ? [
          `process.stderr.write('boom: диск переполнен');`,
          `process.exit(${exitCode});`,
        ]
      : [
          'mkdirSync(out, { recursive: true });',
          `const body = Buffer.from(${JSON.stringify(body)});`,
          `const file = path.join(out, ${JSON.stringify(archiveName)});`,
          'writeFileSync(file, body);',
          "const hash = createHash('sha256').update(body).digest('hex');",
          `writeFileSync(file + '.sha256', hash + '  ' + ${JSON.stringify(archiveName)} + '\\n');`,
          ...(printPath
            ? ["process.stdout.write('✓ архив: ' + file + '\\n');"]
            : []),
        ]),
  ].join('\n');
  fs.writeFileSync(path.join(appDir, 'ops', 'dcs-backup.mjs'), `${source}\n`);
}

function makeDataDir(): string {
  const dataDir = tempDir('dcs data ');
  fs.mkdirSync(path.join(dataDir, 'users', 'u1'), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, 'users', 'u1', 'user.json'),
    '{"login":"иван"}',
  );
  fs.writeFileSync(path.join(dataDir, '.session-secret'), 'секрет');
  return dataDir;
}

describe('desktop-ops: createBackup', () => {
  it('запускает dcs-backup с --data-dir/--out, находит архив и проверяет sidecar + tar', async () => {
    const appDir = tempDir('dcs app ');
    const dataDir = makeDataDir();
    const backupDir = path.join(tempDir('dcs backups '), 'архивы с пробелом');
    writeFakeBackupScript(appDir);
    const result = await createBackup({
      appDir,
      dataDir,
      backupDir,
      env: process.env,
      tarList: () => './\n./launcher.json\n./users/u1/user.json\n',
    });
    const expectedArchive = path.join(
      backupDir,
      'dcs-backup-2026-12-25T00-00-00-000Z.tar.gz',
    );
    expect(result.path).toBe(expectedArchive);
    expect(result.sidecarPath).toBe(`${expectedArchive}.sha256`);
    expect(result.sha256).toBe(sha256(expectedArchive));
    expect(result.entries).toBe(3);
    expect(result.bytes).toBe(fs.statSync(expectedArchive).size);
    const argsFile = path.join(backupDir, '..', 'backup-args.json');
    const call = JSON.parse(fs.readFileSync(argsFile, 'utf8')) as {
      argv: string[];
      data: string;
    };
    expect(call.data).toBe(dataDir);
    expect(call.argv).toEqual(['--data-dir', dataDir, '--out', backupDir]);
  });

  it('находит архив по разнице списков, если скрипт не напечатал путь', async () => {
    const appDir = tempDir('dcs app ');
    const dataDir = makeDataDir();
    const backupDir = tempDir('dcs backups ');
    const oldArchive = path.join(
      backupDir,
      'dcs-backup-2026-12-24T00-00-00-000Z.tar.gz',
    );
    fs.writeFileSync(oldArchive, 'old');
    writeFakeBackupScript(appDir, { printPath: false });
    const result = await createBackup({
      appDir,
      dataDir,
      backupDir,
      tarList: () => './\n./users/u1/user.json\n',
    });
    expect(result.path).toBe(
      path.join(backupDir, 'dcs-backup-2026-12-25T00-00-00-000Z.tar.gz'),
    );
    expect(fs.existsSync(oldArchive)).toBe(true);
  });

  it('ошибка скрипта/отсутствие скрипта/битый sidecar/пустой tar — backup_failed', async () => {
    const dataDir = makeDataDir();

    const failingApp = tempDir('dcs app ');
    writeFakeBackupScript(failingApp, { exitCode: 1 });
    await expect(
      createBackup({
        appDir: failingApp,
        dataDir,
        backupDir: tempDir('dcs backups '),
        tarList: () => './\n',
      }),
    ).rejects.toMatchObject({ code: 'backup_failed' });
    try {
      await createBackup({
        appDir: failingApp,
        dataDir,
        backupDir: tempDir('dcs backups '),
        tarList: () => './\n',
      });
    } catch (error) {
      expect((error as OpsError).message).toMatch(/boom: диск переполнен/);
    }

    const emptyApp = tempDir('dcs app ');
    await expect(
      createBackup({
        appDir: emptyApp,
        dataDir,
        backupDir: tempDir('dcs backups '),
      }),
    ).rejects.toMatchObject({ code: 'backup_failed' });

    // Архив создан, но проверка SHA-256 не прошла (подмена/повреждение).
    const badSidecarApp = tempDir('dcs app ');
    writeFakeBackupScript(badSidecarApp, { body: 'настоящий архив' });
    const checksumBad = await createBackup({
      appDir: badSidecarApp,
      dataDir,
      backupDir: tempDir('dcs backups '),
      tarList: () => './\n',
      verifyChecksum: () => ({
        status: 'mismatch',
        expected: 'a',
        actual: 'b',
      }),
    }).then(
      () => null,
      (error: OpsError) => error,
    );
    expect(checksumBad?.code).toBe('backup_failed');

    const emptyListApp = tempDir('dcs app ');
    writeFakeBackupScript(emptyListApp);
    await expect(
      createBackup({
        appDir: emptyListApp,
        dataDir,
        backupDir: tempDir('dcs backups '),
        tarList: () => '',
      }),
    ).rejects.toMatchObject({ code: 'backup_failed' });

    const unsafeListApp = tempDir('dcs app ');
    writeFakeBackupScript(unsafeListApp);
    await expect(
      createBackup({
        appDir: unsafeListApp,
        dataDir,
        backupDir: tempDir('dcs backups '),
        tarList: () => '../evil\n',
      }),
    ).rejects.toMatchObject({ code: 'backup_failed' });
  });
});

/** Временный data-dir с «old.txt» и архивом .tar.gz для restoreData. */
function prepareRestoreFixture() {
  const root = tempDir('dcs restore ops-');
  const dataDir = path.join(root, 'данные с пробелом');
  const archive = path.join(root, 'копии', 'dcs-backup-x.tar.gz');
  fs.mkdirSync(path.dirname(archive), { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'old.txt'), 'old');
  fs.writeFileSync(archive, 'archive');
  return { root, dataDir, archive };
}

describe('desktop-ops: restoreData', () => {
  it('переносит старый каталог в .before-restore-* и распаковывает архив через restoreBackup', async () => {
    const { dataDir, archive } = prepareRestoreFixture();
    const calls: string[] = [];
    const result = await restoreData({
      archivePath: archive,
      dataDir,
      now: new Date('2026-12-25T10:00:00.000Z'),
      checksum: () => ({
        status: 'ok',
        hash: 'abc',
        sidecarPath: `${archive}.sha256`,
      }),
      tarList: () => './\n./users/u1.json\n',
      tarExtract: (_archive, target) => {
        calls.push(target);
        fs.mkdirSync(path.join(target, 'users'), { recursive: true });
        fs.writeFileSync(path.join(target, 'users', 'u1.json'), 'new');
      },
    });
    expect(calls).toEqual([dataDir]);
    expect(result.beforeRestore).toBe(
      `${dataDir}.before-restore-20261225-100000`,
    );
    expect(
      fs.readFileSync(path.join(result.beforeRestore!, 'old.txt'), 'utf8'),
    ).toBe('old');
    expect(
      fs.readFileSync(path.join(dataDir, 'users', 'u1.json'), 'utf8'),
    ).toBe('new');
    expect(fs.existsSync(path.join(result.beforeRestore!, 'old.txt'))).toBe(
      true,
    );
    expect(result.entries).toBe(2);
    expect(result.checksum).toBe('ok');
  });

  it('ошибка распаковки — restore_failed, старый каталог возвращён, данные не потеряны', async () => {
    const { root, dataDir, archive } = prepareRestoreFixture();
    await expect(
      restoreData({
        archivePath: archive,
        dataDir,
        checksum: () => ({ status: 'missing' }),
        tarList: () => './users/u1.json\n',
        tarExtract: (_archive, target) => {
          fs.mkdirSync(target, { recursive: true });
          fs.writeFileSync(path.join(target, 'partial.txt'), 'partial');
          throw new Error('tar failed');
        },
      }),
    ).rejects.toMatchObject({ code: 'restore_failed' });
    expect(fs.readFileSync(path.join(dataDir, 'old.txt'), 'utf8')).toBe('old');
    expect(fs.existsSync(path.join(dataDir, 'partial.txt'))).toBe(false);
    expect(
      fs.readdirSync(root).filter((name) => name.includes('.before-restore-')),
    ).toEqual([]);
  });

  it('несовпадение контрольной суммы и небезопасные пути: restore_failed, данные не тронуты', async () => {
    const { dataDir, archive } = prepareRestoreFixture();
    let extracted = false;
    const base = {
      archivePath: archive,
      dataDir,
      tarExtract: () => {
        extracted = true;
      },
      tarList: () => './x\n',
      checksum: () => ({ status: 'missing' as const }),
    };
    await expect(
      restoreData({
        ...base,
        checksum: () => ({ status: 'mismatch', expected: 'a', actual: 'b' }),
      }),
    ).rejects.toMatchObject({ code: 'restore_failed' });
    await expect(
      restoreData({ ...base, tarList: () => '../evil\n' }),
    ).rejects.toMatchObject({ code: 'restore_failed' });
    expect(extracted).toBe(false);
    expect(fs.readFileSync(path.join(dataDir, 'old.txt'), 'utf8')).toBe('old');
    expect(fs.existsSync(path.join(dataDir, 'users'))).toBe(false);
  });
});
