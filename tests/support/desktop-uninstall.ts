import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cleanupLauncherTemps, tempDir } from './launcher';

/**
 * ─── LANDMARK: DESKTOP UNINSTALL FIXTURES ──────────────────────────────────
 * Общая фикстура тестов `desktop-uninstall.mjs`: временные appDir, data-dir,
 * backup-dir и desktop.json в XDG-путях, настоящий `dcs-backup.mjs` в
 * `appDir/ops`, копия модуля и его соседей в `appDir` (раскладка архива, как
 * у `dcs-tray.exe --uninstall-data`), запуск CLI и чтение архива.
 */

const HERE = fileURLToPath(new URL('.', import.meta.url));
export const REPO_ROOT = path.join(HERE, '..', '..');
export { cleanupLauncherTemps, tempDir };

const DESKTOP_MODULES = [
  'desktop-uninstall.mjs',
  'desktop-ops.mjs',
  'desktop-settings.mjs',
  'launcher.mjs',
];
const STRIP_ENV = [
  'DCS_DATA_DIR',
  'DCS_BACKUP_DIR',
  'DCS_BACKUP_KEEP',
  'DCS_AUTO_UPGRADE',
  'DCS_CONFIG',
  'DCS_CONFIG_PATH',
  'PORT',
];

export interface UninstallSettings {
  version: number;
  dataDir: string;
  backupDir: string;
  port: number;
  firstRunSeen: boolean;
  effectiveDataDir: string;
  effectiveBackupDir: string;
}

export interface UninstallCliResult {
  status: number | null;
  stdout: string;
  stderr: string;
  json: Record<string, any> | null;
  lines: string[];
  error?: Error;
}

export interface UninstallFixture {
  root: string;
  appDir: string;
  dataDir: string;
  backupDir: string;
  desktopDir: string;
  settingsFile: string;
  portableDataDir: string;
  defaultDataDir: string;
  defaultBackupDir: string;
  env: Record<string, string | undefined>;
  cliEnv: NodeJS.ProcessEnv;
  settings: UninstallSettings;
  writeSettings(partial?: Partial<UninstallSettings>): UninstallSettings;
  writeRawSettings(text: string): void;
  removeSettings(): void;
  fillData(dir?: string, files?: Record<string, string>): void;
  fillBackup(dir?: string): void;
  createPortable(files?: Record<string, string>): void;
  removeBackupScript(): void;
  finalDir(...parts: string[]): string;
  options(overrides?: Record<string, unknown>): Record<string, unknown>;
  runCli(args: string[], extra?: { cwd?: string }): UninstallCliResult;
}

function baseEnv(
  extra: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of STRIP_ENV) delete env[key];
  return { ...env, ...extra };
}

/** Архив `dcs-backup-*.tar.gz` из финального бэкапа: список файлов tar -tzf. */
export function archiveListing(archive: string): {
  status: number | null;
  listing: string;
  error?: Error;
} {
  const result = spawnSync('tar', ['-tzf', archive], { encoding: 'utf8' });
  return {
    status: result.status,
    listing: result.stdout ?? '',
    ...(result.error ? { error: result.error } : {}),
  };
}

/**
 * Фикстура удаления. По умолчанию: desktop.json с явными dataDir/backupDir,
 * данные и старый архив на месте, настоящий dcs-backup в appDir/ops, копия
 * desktop-uninstall.mjs и соседей в appDir (CLI запускается из appDir, как в
 * архиве). `withSettings:false` — проверка дефолтных путей без desktop.json.
 */
export function makeUninstallFixture({
  label = 'uninstall',
  withSettings = true,
  portable = false,
}: {
  label?: string;
  withSettings?: boolean;
  portable?: boolean;
} = {}): UninstallFixture {
  const root = tempDir(`dcs uninstall ${label}-`);
  const appDir = path.join(root, 'app');
  const dataDir = path.join(root, 'источник данные', 'data');
  const backupDir = path.join(root, 'источник данные', 'backups');
  const desktopDir = path.join(root, 'xdg-config', 'digital-charsheets');
  const settingsFile = path.join(desktopDir, 'desktop.json');
  const portableDataDir = path.join(appDir, 'data');
  const xdgData = path.join(root, 'xdg-data');
  const defaultDataDir = path.join(xdgData, 'digital-charsheets', 'data');
  const defaultBackupDir = path.join(xdgData, 'digital-charsheets', 'backups');
  const env: Record<string, string | undefined> = {
    XDG_CONFIG_HOME: path.join(root, 'xdg-config'),
    XDG_DATA_HOME: xdgData,
    HOME: root,
  };
  const cliEnv = baseEnv(env) as NodeJS.ProcessEnv;

  fs.mkdirSync(appDir, { recursive: true });
  fs.mkdirSync(path.join(appDir, 'ops'), { recursive: true });
  fs.copyFileSync(
    path.join(REPO_ROOT, 'scripts', 'dcs-backup.mjs'),
    path.join(appDir, 'ops', 'dcs-backup.mjs'),
  );
  for (const name of DESKTOP_MODULES) {
    fs.copyFileSync(
      path.join(REPO_ROOT, 'scripts', name),
      path.join(appDir, name),
    );
  }
  fs.mkdirSync(desktopDir, { recursive: true });
  const settings: UninstallSettings = {
    version: 1,
    dataDir,
    backupDir,
    port: 3222,
    firstRunSeen: true,
    effectiveDataDir: dataDir,
    effectiveBackupDir: backupDir,
  };
  const writeSettings = (partial: Partial<UninstallSettings> = {}) => {
    const next = { ...settings, ...partial };
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    fs.writeFileSync(settingsFile, `${JSON.stringify(next, null, 2)}\n`);
    return next;
  };
  const fillData = (
    dir = dataDir,
    files: Record<string, string> = {
      'users/u1/user.json': '{"login":"иван"}',
      'users/u1/characters/c1.json': '{"name":"лист"}',
      '.session-secret': 'секрет',
    },
  ) => {
    for (const [name, text] of Object.entries(files)) {
      const file = path.join(dir, ...name.split('/'));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    }
  };
  const fillBackup = (dir = backupDir) => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'dcs-backup-2026-12-24T00-00-00-000Z.tar.gz'),
      'old archive',
    );
  };
  const fixture: UninstallFixture = {
    root,
    appDir,
    dataDir,
    backupDir,
    desktopDir,
    settingsFile,
    portableDataDir,
    defaultDataDir,
    defaultBackupDir,
    env,
    cliEnv,
    settings,
    writeSettings,
    writeRawSettings(text) {
      fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
      fs.writeFileSync(settingsFile, text);
    },
    removeSettings() {
      fs.rmSync(settingsFile, { force: true });
    },
    fillData,
    fillBackup,
    createPortable(files) {
      fillData(portableDataDir, files);
    },
    removeBackupScript() {
      fs.rmSync(path.join(appDir, 'ops', 'dcs-backup.mjs'), { force: true });
    },
    finalDir(...parts) {
      return path.join(root, ...parts);
    },
    options(overrides = {}) {
      return {
        appDir,
        settingsFile,
        platform: 'linux',
        env,
        homedir: root,
        invocationCwd: root,
        ...overrides,
      };
    },
    runCli(args, extra = {}) {
      const script = path.join(appDir, 'desktop-uninstall.mjs');
      const result = spawnSync(process.execPath, [script, ...args], {
        encoding: 'utf8',
        env: cliEnv,
        cwd: extra.cwd ?? root,
        windowsHide: true,
      });
      const stdout = result.stdout ?? '';
      const trimmed = stdout.trim();
      const lines = trimmed === '' ? [] : trimmed.split('\n');
      let json: Record<string, any> | null = null;
      try {
        json = trimmed === '' ? null : JSON.parse(trimmed);
      } catch {
        json = null;
      }
      return {
        status: result.status,
        stdout,
        stderr: result.stderr ?? '',
        json,
        lines,
        ...(result.error ? { error: result.error } : {}),
      };
    },
  };
  if (withSettings) writeSettings();
  if (portable) fixture.createPortable();
  return fixture;
}
