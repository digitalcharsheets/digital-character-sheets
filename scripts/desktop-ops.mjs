/**
 * ─── LANDMARK: DESKTOP OPS ──────────────────────────────────────────────────
 * Операции с данными tray-режима: бэкап (`dcs-backup.mjs`), восстановление
 * (`restoreBackup` лаунчера) и транзакционный перенос data-dir вместе с
 * backup-dir на другой локальный фиксированный диск.
 *
 * Модуль не управляет процессом сервера: остановка/запуск/health приходят
 * callback-ами `server` (их даёт агент), а `moveData` лишь вызывает их в
 * строгом порядке. Все проверки путей, копирование, манифест SHA-256,
 * переключение `desktop.json` и журнал `data-move.json` живут здесь, чтобы
 * их можно было проверить unit-тестами с инъекцией сбоев.
 *
 * Правила переноса:
 *   • до переключения данные не удаляются; старый каталог удаляется только
 *     после того, как сервер поднялся на новом месте (running + health 200 +
 *     версия) и манифест совпал;
 *   • копируем, а не перемещаем: старые каталоги остаются на месте до
 *     успешной проверки, новая копия при сбое остаётся для диагностики;
 *   • транзитные `.instance.lock`, `.lock/`, `*.lock`, `*.partial`, `*.tmp`
 *     не копируются; скрытые файлы и секреты (`.session-secret`, `.totp-key`,
 *     `.initial-admin.txt`) копируются как обычные;
 *   • символические ссылки и особые файлы (FIFO, сокет, устройство) —
 *     явная ошибка `unsupported_entry`: молча разыменовывать ссылки нельзя
 *     (можно утащить данные за пределы data-dir), а копировать их как файлы
 *     бессмысленно;
 *   • журнал `data-move.json` лежит рядом с `desktop.json`, пишется атомарно
 *     на каждом шаге и остаётся после успеха с `phase: 'done'` (для
 *     диагностики и как след транзакции); `recoverInterruptedMove` его
 *     игнорирует. Полный манифест в `done` сворачивается в summary, чтобы
 *     журнал не хранил вечный список файлов пользователя.
 *
 * Коды ошибок — `OpsError.code`; они согласованы с `scripts/wintray/PROTOCOL.md`
 * (`invalid_path`, `target_not_empty`, `not_enough_space`, `backup_failed`,
 * `restore_failed`, `health_failed`, `delete_failed`, `rollback_failed`,
 * `move_failed`, `data_dir_busy`, `stop_timeout`). Детальные причины
 * копирования/сверки/переключения лежат в `error.details.causeCode`
 * (`copy_failed`, `verify_failed`, `switch_failed`, `unsupported_entry`),
 * чтобы агент мог отдать трею и точный код, и общий `move_failed`.
 */
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  constants as fsConstants,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  computeEffectivePaths,
  DATA_MOVE_JOURNAL_FILE,
  readDesktopSettings,
  resolveDesktopPaths,
  withEffectivePaths,
  writeDesktopSettings,
} from './desktop-settings.mjs';
import {
  buildBackupArgs,
  findBackupScript,
  formatBytes,
  isPathInside,
  isSafeTarEntry,
  listBackupArchives,
  probeHealth,
  readInstanceLock,
  restoreBackup,
  sha256File,
  validateTarListing,
  verifyArchiveChecksum,
} from './launcher.mjs';

// ── константы и ошибки ──────────────────────────────────────────────────────

export const DATA_MOVE_JOURNAL_VERSION = 1;

/** Запас места сверх суммы размеров: метаданные ФС и округление блоков. */
export const MOVE_SPACE_MARGIN_BYTES = 1024 * 1024;

const BACKUP_TIMEOUT_MS = 30 * 60 * 1000;

/** Фазы журнала; `done`/`cleanup_pending`/`rolled_back` — терминальные для recovery. */
export const MOVE_JOURNAL_PHASES = [
  'preflight',
  'backup',
  'copying',
  'verifying',
  'switching',
  'starting',
  'health',
  'deleting',
  'cleanup_pending',
  'done',
  'rolled_back',
  'rollback_failed',
];

/** Ошибка операции с данными: машинный код для протокола/UI и детали для лога. */
export class OpsError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {Record<string, unknown>} [details]
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'OpsError';
    this.code = code;
    this.details = details;
  }
}

/**
 * @typedef {object} OpsSpawnResult
 * @property {number|null} [status]
 * @property {string|null} [stdout]
 * @property {string|null} [stderr]
 * @property {string|null} [signal]
 * @property {{code?: string, message?: string}|null} [error]
 */

/**
 * @typedef {object} OpsSpawnOptions
 * @property {string} [encoding]
 * @property {boolean} [windowsHide]
 * @property {number} [timeout]
 * @property {number} [maxBuffer]
 * @property {NodeJS.ProcessEnv} [env]
 */

/**
 * @typedef {(command: string, args: string[], options?: OpsSpawnOptions) => OpsSpawnResult} OpsSpawn
 */

/**
 * @typedef {object} OpsChecksumResult
 * @property {string} status
 * @property {string} [sidecarPath]
 * @property {string} [hash]
 * @property {string|null} [fileName]
 * @property {string} [expected]
 * @property {string} [actual]
 */

/**
 * @typedef {object} OpsManifestFile
 * @property {string} path
 * @property {number} size
 * @property {string} sha256
 */

/**
 * @typedef {object} OpsManifest
 * @property {string[]} dirs
 * @property {OpsManifestFile[]} files
 * @property {number} totalBytes
 * @property {number} fileCount
 * @property {number} dirCount
 */

/**
 * @typedef {object} MovePathOptions
 * @property {string} [dataDir]
 * @property {string} [backupDir]
 * @property {string} [targetDataDir]
 * @property {string} [targetBackupDir]
 * @property {NodeJS.Platform} [platform]
 * @property {Record<string, string | undefined>} [env]
 * @property {string} [homedir]
 * @property {string} [appDir]
 * @property {string} [invocationCwd]
 */

/**
 * @typedef {object} MovePaths
 * @property {string} dataDir
 * @property {string} backupDir
 * @property {string} targetDataDir
 * @property {string} targetBackupDir
 */

/**
 * @typedef {object} BackupOptions
 * @property {string} [appDir]
 * @property {string} [dataDir]
 * @property {string} [backupDir]
 * @property {NodeJS.Platform} [platform]
 * @property {Record<string, string | undefined>} [env]
 * @property {string} [nodePath]
 * @property {OpsSpawn} [spawn]
 * @property {(appDir: string, exists?: (file: string) => boolean) => string | null} [findScript]
 * @property {(backupDir: string) => Array<string | {name: string}> | Promise<Array<string | {name: string}>>} [listArchives]
 * @property {(archivePath: string) => OpsChecksumResult} [verifyChecksum]
 * @property {(archivePath: string) => string | Promise<string>} [tarList]
 * @property {number} [timeoutMs]
 * @property {number} [keep]
 */

/**
 * @typedef {object} RestoreOptions
 * @property {string} [archivePath]
 * @property {string} [dataDir]
 * @property {Date} [now]
 * @property {(file: string) => boolean} [exists]
 * @property {(archivePath: string) => string | Promise<string>} [tarList]
 * @property {(archivePath: string, targetDir: string) => void | Promise<void>} [tarExtract]
 * @property {(archivePath: string) => OpsChecksumResult | Promise<OpsChecksumResult>} [checksum]
 */

/**
 * @typedef {object} RecoveryResult
 * @property {'none'|'rolled_back'|'completed'|'cleanup_pending'} action
 * @property {boolean} changedJournal
 * @property {string|null} journalFile
 * @property {{dataDir: string; backupDir: string; kind: 'new'|'old'|'other'; dataKind?: string; backupKind?: string}|null} active
 * @property {string|null} activeDataDir
 * @property {string|null} activeBackupDir
 * @property {{code: string; message: string}|null} error
 * @property {boolean} restoredOld
 * @property {boolean} switchedToNew
 * @property {boolean} settingsChanged
 * @property {boolean} cleanupPending
 * @property {string[]} remainingOldPaths
 * @property {string[]} targetLeft
 * @property {boolean|null} targetIntact
 * @property {boolean|null} oldIntact
 * @property {boolean} wasRunning
 * @property {boolean} [journalCorrupt]
 * @property {string} [reason]
 * @property {string} [message]
 * @property {{pid: number; startedAt: string|null}} [oldServerLock]
 * @property {Array<{path: string|null; message: string; causeCode?: string|null}>} [cleanupErrors]
 */

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function errorCode(error) {
  return error && typeof error === 'object' && typeof error.code === 'string'
    ? error.code
    : null;
}

function nowDate(now) {
  if (typeof now === 'function') return toDate(now());
  if (now instanceof Date) return now;
  return new Date();
}

function toDate(value) {
  if (value instanceof Date) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

function isoNow(now) {
  return nowDate(now).toISOString();
}

function platformPath(platform) {
  return platform === 'win32' ? path.win32 : path.posix;
}

/** Сравнить пути как строки с учётом регистронезависимости Windows/macOS. */
function samePath(left, right, platform = process.platform) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  if (left.trim() === '' || right.trim() === '') return false;
  const p = platformPath(platform);
  const a = p.resolve(left);
  const b = p.resolve(right);
  return platform === 'win32' || platform === 'darwin'
    ? a.toLowerCase() === b.toLowerCase()
    : a === b;
}

// ── транзитные записи и манифест ────────────────────────────────────────────

/**
 * Транзитная запись data-dir/backup-dir, которую нельзя копировать и
 * сверять: живой `.instance.lock`, каталог-мьютекс `.lock`, lock-файлы
 * (`*.lock`, в том числе `.dcs-backup.lock`), недописанные `*.partial`,
 * временные `*.tmp` (атомарная запись `writeJsonAtomic`/launcher.json).
 * Скрытые пользовательские файлы (`.session-secret`, `.totp-key`,
 * `.initial-admin.txt`) под это правило не попадают.
 */
export function isTransientEntry(name) {
  if (typeof name !== 'string' || name === '') return false;
  if (name === '.instance.lock') return true;
  if (name === '.lock' || name.endsWith('.lock')) return true;
  if (name.endsWith('.partial')) return true;
  if (name.endsWith('.tmp')) return true;
  return false;
}

function isSafeManifestRel(rel) {
  return (
    typeof rel === 'string' &&
    rel !== '' &&
    !rel.startsWith('/') &&
    !rel.endsWith('/') &&
    !rel.includes('\\') &&
    isSafeTarEntry(rel)
  );
}

function entryAbs(root, rel) {
  return path.join(root, ...rel.split('/'));
}

function lstatOrNull(file, lstat = lstatSync) {
  try {
    return lstat(file);
  } catch (error) {
    if (errorCode(error) === 'ENOENT' || errorCode(error) === 'ENOTDIR') {
      return null;
    }
    throw error;
  }
}

function statOrNull(file, stat = statSync) {
  try {
    return stat(file);
  } catch (error) {
    if (errorCode(error) === 'ENOENT' || errorCode(error) === 'ENOTDIR') {
      return null;
    }
    throw error;
  }
}

/**
 * Обойти дерево каталога: вернуть каталоги и обычные файлы (с режимом,
 * размером и, при `hash: true`, SHA-256). Транзитные записи пропускаются,
 * символические ссылки и особые файлы — `unsupported_entry`.
 */
function scanTree(
  root,
  {
    allowMissing = false,
    hash = false,
    hashFile = sha256File,
    lstat = lstatSync,
    readdir = readdirSync,
    readErrorCode = 'invalid_path',
  } = {},
) {
  const rootStat = lstatOrNull(root, lstat);
  if (!rootStat) {
    if (allowMissing) {
      return {
        rootExists: false,
        rootMode: 0o700,
        dirs: [],
        files: [],
        totalBytes: 0,
      };
    }
    throw new OpsError('invalid_path', `каталог не найден: ${root}`);
  }
  if (rootStat.isSymbolicLink()) {
    throw new OpsError(
      'invalid_path',
      `корневой каталог — символическая ссылка, перенос небезопасен: ${root}`,
    );
  }
  if (!rootStat.isDirectory()) {
    throw new OpsError('invalid_path', `путь не является каталогом: ${root}`);
  }

  const dirs = [];
  const files = [];
  let totalBytes = 0;

  const walk = (abs, segments) => {
    let names;
    try {
      names = [...readdir(abs)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    } catch (error) {
      throw new OpsError(
        readErrorCode,
        `не удалось прочитать каталог ${abs}: ${errorMessage(error)}`,
        { path: abs, causeCode: errorCode(error) },
      );
    }
    for (const name of names) {
      if (isTransientEntry(name)) continue;
      const childAbs = path.join(abs, name);
      const rel = [...segments, name].join('/');
      let stat;
      try {
        stat = lstat(childAbs);
      } catch (error) {
        throw new OpsError(
          readErrorCode,
          `не удалось прочитать ${childAbs}: ${errorMessage(error)}`,
          { path: childAbs, causeCode: errorCode(error) },
        );
      }
      if (stat.isSymbolicLink()) {
        throw new OpsError(
          'unsupported_entry',
          `символическая ссылка не поддерживается при переносе: ${childAbs}`,
          { path: childAbs, entry: rel },
        );
      }
      if (stat.isDirectory()) {
        dirs.push({ rel, abs: childAbs, mode: stat.mode & 0o777 });
        walk(childAbs, [...segments, name]);
        continue;
      }
      if (!stat.isFile()) {
        throw new OpsError(
          'unsupported_entry',
          `особый файл (не обычный файл и не каталог) не поддерживается при переносе: ${childAbs}`,
          { path: childAbs, entry: rel },
        );
      }
      let digest = null;
      if (hash) {
        try {
          digest = hashFile(childAbs);
        } catch (error) {
          throw new OpsError(
            readErrorCode,
            `не удалось посчитать SHA-256 для ${childAbs}: ${errorMessage(error)}`,
            { path: childAbs, causeCode: errorCode(error) },
          );
        }
      }
      files.push({
        rel,
        abs: childAbs,
        size: stat.size,
        mode: stat.mode & 0o777,
        sha256: digest,
      });
      totalBytes += stat.size;
    }
  };

  walk(root, []);
  return {
    rootExists: true,
    rootMode: rootStat.mode & 0o777,
    dirs,
    files,
    totalBytes,
  };
}

function byPath(left, right) {
  return left.path < right.path ? -1 : left.path > right.path ? 1 : 0;
}

function toManifest(scan) {
  return {
    dirs: scan.dirs.map((entry) => entry.rel).sort(),
    files: scan.files
      .map((entry) => ({
        path: entry.rel,
        size: entry.size,
        sha256: entry.sha256,
      }))
      .sort(byPath),
    totalBytes: scan.totalBytes,
    fileCount: scan.files.length,
    dirCount: scan.dirs.length,
  };
}

/**
 * Манифест каталога: относительные пути (через `/`), размеры и SHA-256
 * обычных файлов, список каталогов. Транзитные записи исключены — по этому
 * же манифесту сверяется копия и проверяется целостность после обрыва.
 * @param {string} root
 * @param {{ allowMissing?: boolean, hashFile?: (file: string) => string, lstat?: (file: string) => import('node:fs').Stats, readdir?: (dir: string) => string[], readErrorCode?: string }} [options]
 * @returns {OpsManifest}
 */
export function collectManifest(root, options = {}) {
  return toManifest(
    scanTree(root, {
      ...options,
      hash: true,
      readErrorCode: options.readErrorCode ?? 'copy_failed',
    }),
  );
}

function manifestSummary(manifest) {
  if (!manifest) return null;
  return {
    fileCount: manifest.fileCount ?? manifest.files?.length ?? 0,
    dirCount: manifest.dirCount ?? manifest.dirs?.length ?? 0,
    totalBytes: manifest.totalBytes ?? 0,
  };
}

/**
 * Сравнить два манифеста: наборы каталогов, пути, размеры и SHA-256 файлов.
 * Лишние файлы/каталоги в копии — тоже несовпадение: цель перед началом
 * переноса проверена на пустоту, значит всё лишнее появилось не из источника.
 * @param {OpsManifest} expected
 * @param {OpsManifest} actual
 * @returns {{ok: boolean, differences: Array<{type: string, path: string, expected?: number|string, actual?: number|string}>, differenceCount: number}}
 */
export function compareManifests(expected, actual) {
  const differences = [];
  const expectedDirs = new Set(expected?.dirs ?? []);
  const actualDirs = new Set(actual?.dirs ?? []);
  for (const rel of expectedDirs) {
    if (!actualDirs.has(rel))
      differences.push({ type: 'missing_dir', path: rel });
  }
  for (const rel of actualDirs) {
    if (!expectedDirs.has(rel))
      differences.push({ type: 'extra_dir', path: rel });
  }
  const expectedFiles = new Map(
    (expected?.files ?? []).map((entry) => [entry.path, entry]),
  );
  const actualFiles = new Map(
    (actual?.files ?? []).map((entry) => [entry.path, entry]),
  );
  for (const [rel, entry] of expectedFiles) {
    const found = actualFiles.get(rel);
    if (!found) {
      differences.push({ type: 'missing_file', path: rel });
      continue;
    }
    if (found.size !== entry.size) {
      differences.push({
        type: 'size_mismatch',
        path: rel,
        expected: entry.size,
        actual: found.size,
      });
      continue;
    }
    if (found.sha256 !== entry.sha256) {
      differences.push({
        type: 'hash_mismatch',
        path: rel,
        expected: entry.sha256,
        actual: found.sha256,
      });
    }
  }
  for (const rel of actualFiles.keys()) {
    if (!expectedFiles.has(rel))
      differences.push({ type: 'extra_file', path: rel });
  }
  return {
    ok: differences.length === 0,
    differences: differences.slice(0, 20),
    differenceCount: differences.length,
  };
}

function describeDifference(difference) {
  switch (difference.type) {
    case 'missing_dir':
      return `нет каталога ${difference.path}`;
    case 'extra_dir':
      return `лишний каталог ${difference.path}`;
    case 'missing_file':
      return `нет файла ${difference.path}`;
    case 'extra_file':
      return `лишний файл ${difference.path}`;
    case 'size_mismatch':
      return `размер ${difference.path}: ожидалось ${difference.expected}, получено ${difference.actual}`;
    case 'hash_mismatch':
      return `SHA-256 не совпал: ${difference.path}`;
    default:
      return `${difference.type}: ${difference.path}`;
  }
}

/**
 * Проверить каталог по манифесту.
 *   • `strict` — точное совпадение (копия сразу после копирования, до
 *     переключения);
 *   • `structural` — все каталоги и файлы манифеста на месте; содержимое
 *     могло законно измениться уже после health (сервер пишет `launcher.json`,
 *     `logs/server.log`, пользователь мог сохранить лист) — используется
 *     recovery после подтверждённого health.
 */
function verifyManifestOnDisk(
  manifest,
  root,
  {
    mode = 'strict',
    lstat = lstatSync,
    readdir = readdirSync,
    hashFile = sha256File,
  } = {},
) {
  const rootStat = lstatOrNull(root, lstat);
  if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    return {
      ok: false,
      mode,
      differences: [{ type: 'missing_dir', path: '.' }],
      differenceCount: 1,
      reason: `каталог отсутствует или не каталог: ${root}`,
    };
  }
  if (mode === 'structural') {
    const issues = [];
    for (const rel of manifest?.dirs ?? []) {
      const stat = lstatOrNull(entryAbs(root, rel), lstat);
      if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) {
        issues.push({ type: 'missing_dir', path: rel });
      }
    }
    for (const entry of manifest?.files ?? []) {
      const stat = lstatOrNull(entryAbs(root, entry.path), lstat);
      if (!stat || stat.isSymbolicLink() || !stat.isFile()) {
        issues.push({ type: 'missing_file', path: entry.path });
      }
    }
    return {
      ok: issues.length === 0,
      mode,
      differences: issues.slice(0, 20),
      differenceCount: issues.length,
    };
  }
  let actual;
  try {
    actual = collectManifest(root, { lstat, readdir, hashFile });
  } catch (error) {
    return {
      ok: false,
      mode,
      differences: [{ type: 'unreadable', path: '.' }],
      differenceCount: 1,
      reason: errorMessage(error),
    };
  }
  return { ...compareManifests(manifest, actual), mode };
}

// ── проверка путей переноса ─────────────────────────────────────────────────

const POSIX_SYSTEM_EXACT = new Set([
  '/',
  '/bin',
  '/boot',
  '/dev',
  '/etc',
  '/home',
  '/lib',
  '/lib32',
  '/lib64',
  '/libx32',
  '/lost+found',
  '/media',
  '/mnt',
  '/opt',
  '/proc',
  '/root',
  '/run',
  '/sbin',
  '/srv',
  '/sys',
  '/tmp',
  '/usr',
  '/var',
]);

// Внутри этих деревьев данные/бэкапы не переносим: это системные каталоги,
// а не пользовательские тома. `/var/lib/dcs`, `/opt/dcs`, `/home/u/dcs`,
// `/tmp/<...>` остаются допустимыми.
const POSIX_SYSTEM_SUBTREES = [
  '/bin',
  '/boot',
  '/dev',
  '/etc',
  '/lib',
  '/lib32',
  '/lib64',
  '/libx32',
  '/proc',
  '/run',
  '/sbin',
  '/sys',
  '/usr',
];

function isUncPath(value, platform) {
  return platform === 'win32' && /^[\\/]{2}/.test(value);
}

function isWindowsSyncPath(
  resolved,
  { env = {}, homedir = os.homedir() } = {},
) {
  const segments = resolved.split(/[\\/]+/).filter(Boolean);
  if (
    segments.some((segment) =>
      /^(OneDrive( - .*)?|Desktop|Рабочий стол)$/i.test(segment),
    )
  ) {
    return true;
  }
  const envRoots = [
    env.OneDrive,
    env.OneDriveConsumer,
    env.OneDriveCommercial,
  ].filter((root) => typeof root === 'string' && root.trim() !== '');
  if (envRoots.some((root) => isPathInside(root, resolved, 'win32'))) {
    return true;
  }
  if (homedir) {
    for (const name of ['OneDrive', 'Desktop', 'Рабочий стол']) {
      if (isPathInside(path.win32.join(homedir, name), resolved, 'win32')) {
        return true;
      }
    }
  }
  return false;
}

function isUnsafeSystemPath(resolved, { platform, env = {}, homedir } = {}) {
  if (platform === 'win32') {
    const p = path.win32;
    const driveRoot = p.parse(resolved).root;
    if (driveRoot && samePath(resolved, driveRoot, platform)) return true;
    const sysDrive = env.SystemDrive || 'C:';
    const exact = [
      `${sysDrive}\\Users`,
      env.SystemRoot || env.WINDIR || `${sysDrive}\\Windows`,
      env.ProgramFiles || `${sysDrive}\\Program Files`,
      env['ProgramFiles(x86)'] || `${sysDrive}\\Program Files (x86)`,
      env.ProgramData || `${sysDrive}\\ProgramData`,
    ];
    // Точное совпадение с системным каталогом и вложенность в него опасны;
    // `C:\Users\<user>` разрешён (там профиль и LOCALAPPDATA), а сам
    // `C:\Users` и `C:\Windows` — нет.
    const subtrees = [
      env.SystemRoot || env.WINDIR || `${sysDrive}\\Windows`,
      env.ProgramFiles || `${sysDrive}\\Program Files`,
      env['ProgramFiles(x86)'] || `${sysDrive}\\Program Files (x86)`,
      env.ProgramData || `${sysDrive}\\ProgramData`,
      `${sysDrive}\\Recovery`,
    ];
    if (exact.some((item) => item && samePath(resolved, item, platform))) {
      return true;
    }
    if (
      subtrees.some((item) => item && isPathInside(item, resolved, platform))
    ) {
      return true;
    }
    return homedir ? samePath(resolved, homedir, platform) : false;
  }
  if (resolved === '/') return true;
  if (POSIX_SYSTEM_EXACT.has(resolved)) return true;
  if (
    POSIX_SYSTEM_SUBTREES.some((dir) => isPathInside(dir, resolved, platform))
  ) {
    return true;
  }
  return Boolean(homedir) && samePath(resolved, homedir, platform);
}

function invalidPath(message, details = {}) {
  return new OpsError('invalid_path', message, details);
}

/**
 * Чистая проверка путей переноса (без обращения к ФС): абсолютные пути,
 * цель не корень/системный/рабочий каталог/внутри app/синхронизируемый
 * OneDrive/Desktop (Windows), цели и источники не пересекаются между собой,
 * source безопасен для последующего удаления. Возвращает нормализованные
 * пути либо бросает `invalid_path`.
 * @param {MovePathOptions} [options]
 * @returns {MovePaths}
 */
export function validateMovePaths({
  dataDir,
  backupDir,
  targetDataDir,
  targetBackupDir,
  platform = process.platform,
  env = process.env,
  homedir = os.homedir(),
  appDir = process.cwd(),
  invocationCwd = appDir,
} = {}) {
  const p = platformPath(platform);
  const raw = { dataDir, backupDir, targetDataDir, targetBackupDir };
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== 'string' || value.trim() === '') {
      throw invalidPath(`путь ${key} не задан`);
    }
    if (isUncPath(value, platform)) {
      throw invalidPath(
        `UNC/сетевой путь не поддерживается для переноса: ${value}`,
        { field: key, path: value },
      );
    }
    if (!p.isAbsolute(value)) {
      throw invalidPath(`путь должен быть абсолютным: ${value}`, {
        field: key,
        path: value,
      });
    }
  }
  const resolved = {
    dataDir: p.resolve(dataDir),
    backupDir: p.resolve(backupDir),
    targetDataDir: p.resolve(targetDataDir),
    targetBackupDir: p.resolve(targetBackupDir),
  };

  const checkCommon = (label, file, { target }) => {
    if (isUnsafeSystemPath(file, { platform, env, homedir })) {
      throw invalidPath(
        `${label} не может быть корнем, системным или домашним каталогом: ${file}`,
        { field: label, path: file },
      );
    }
    if (appDir) {
      if (isPathInside(appDir, file, platform)) {
        throw invalidPath(
          `${label} не может находиться внутри папки приложения: ${file}`,
          { field: label, path: file, appDir },
        );
      }
      if (isPathInside(file, appDir, platform)) {
        throw invalidPath(
          `${label} не может содержать папку приложения: ${file}`,
          { field: label, path: file, appDir },
        );
      }
    }
    if (invocationCwd) {
      if (samePath(file, invocationCwd, platform)) {
        throw invalidPath(
          `${label} не может совпадать с рабочим каталогом: ${file}`,
          { field: label, path: file },
        );
      }
      if (isPathInside(file, invocationCwd, platform)) {
        throw invalidPath(
          `${label} не может содержать рабочий каталог: ${file}`,
          { field: label, path: file },
        );
      }
      if (target && isPathInside(invocationCwd, file, platform)) {
        throw invalidPath(
          `${label} не может находиться внутри рабочего каталога: ${file}`,
          { field: label, path: file },
        );
      }
    }
    if (
      target &&
      platform === 'win32' &&
      isWindowsSyncPath(file, { env, homedir })
    ) {
      throw invalidPath(
        `${label} не может быть в синхронизируемом OneDrive или Desktop: ${file}`,
        { field: label, path: file },
      );
    }
  };

  checkCommon('каталог данных', resolved.dataDir, { target: false });
  checkCommon('каталог бэкапов', resolved.backupDir, { target: false });
  checkCommon('новый каталог данных', resolved.targetDataDir, { target: true });
  checkCommon('новый каталог бэкапов', resolved.targetBackupDir, {
    target: true,
  });

  const overlaps = (left, right) =>
    samePath(left, right, platform) ||
    isPathInside(left, right, platform) ||
    isPathInside(right, left, platform);

  if (overlaps(resolved.dataDir, resolved.backupDir)) {
    throw invalidPath(
      `каталог данных и каталог бэкапов не должны совпадать или быть вложены друг в друга: ${resolved.dataDir} / ${resolved.backupDir}`,
      { field: 'dataDir' },
    );
  }
  if (overlaps(resolved.targetDataDir, resolved.targetBackupDir)) {
    throw invalidPath(
      `новый каталог данных и новый каталог бэкапов не должны совпадать или быть вложены друг в друга: ${resolved.targetDataDir} / ${resolved.targetBackupDir}`,
      { field: 'targetDataDir' },
    );
  }
  const sources = [
    ['каталог данных', resolved.dataDir],
    ['каталог бэкапов', resolved.backupDir],
  ];
  const targets = [
    ['новый каталог данных', resolved.targetDataDir],
    ['новый каталог бэкапов', resolved.targetBackupDir],
  ];
  for (const [sourceLabel, sourcePath] of sources) {
    for (const [targetLabel, targetPath] of targets) {
      if (overlaps(sourcePath, targetPath)) {
        throw invalidPath(
          `${targetLabel} не должен совпадать с ${sourceLabel} или быть вложен в него (и наоборот): ${targetPath} / ${sourcePath}`,
          { field: 'targetDataDir', path: targetPath },
        );
      }
    }
  }
  return resolved;
}

// ── бэкап ───────────────────────────────────────────────────────────────────

function stripAnsi(text) {
  // ANSI-последовательности в выводе dcs-backup (на случай TTY/цвета).
  return String(text ?? '').replace(/\u001b\[[0-9;]*m/g, '');
}

function archivePathFromOutput(stdout) {
  const lines = stripAnsi(stdout).split(/\r?\n/);
  let found = null;
  for (const line of lines) {
    const match = /^\s*(?:[✓✔]\s*)?архив:\s*(.+?)\s*$/.exec(line);
    if (match) found = match[1].replace(/^["']|["']$/g, '');
  }
  return found;
}

function defaultTarList(archivePath, { spawn = spawnSync } = {}) {
  const result = spawn('tar', ['-tzf', archivePath], {
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error) {
    throw new Error(
      `не удалось запустить tar -tzf: ${result.error.code ?? result.error.message}`,
    );
  }
  if (result.status !== 0) {
    throw new Error(
      `tar -tzf завершился с кодом ${result.status}: ${String(result.stderr ?? '').trim()}`,
    );
  }
  return result.stdout ?? '';
}

async function listArchiveNames(backupDir, listArchives) {
  try {
    return new Set(
      (await listArchives(backupDir)).map((item) =>
        typeof item === 'string' ? item : item.name,
      ),
    );
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return new Set();
    throw error;
  }
}

function archiveFailure(message, details = {}) {
  return new OpsError('backup_failed', message, details);
}

/**
 * Создать архив data-dir в backup-dir существующим `dcs-backup.mjs` и
 * проверить его: sidecar SHA-256 (`verifyArchiveChecksum`) + `tar -tzf`
 * (безопасные непустые пути). Сервер модуль не останавливает — это делает
 * вызывающий агент до вызова (иначе архив будет несогласованным).
 *
 * Возвращает `{ path, sidecarPath, sha256, entries, bytes, backupDir, dataDir }`.
 * @param {BackupOptions} [options]
 * @returns {Promise<{path: string, sidecarPath: string, sha256: string, entries: number, bytes: number|null, backupDir: string, dataDir: string, script: string}>}
 */
export async function createBackup({
  appDir = process.cwd(),
  dataDir,
  backupDir,
  platform = process.platform,
  env = process.env,
  nodePath = process.execPath,
  spawn = spawnSync,
  findScript = findBackupScript,
  listArchives = listBackupArchives,
  verifyChecksum = verifyArchiveChecksum,
  tarList,
  timeoutMs = BACKUP_TIMEOUT_MS,
  keep,
} = {}) {
  if (typeof dataDir !== 'string' || dataDir.trim() === '') {
    throw archiveFailure('не передан каталог данных для бэкапа');
  }
  if (typeof backupDir !== 'string' || backupDir.trim() === '') {
    throw archiveFailure('не передан каталог бэкапов');
  }
  const script = findScript(appDir);
  if (!script) {
    throw archiveFailure(
      `не найден dcs-backup.mjs (ops/ или scripts/) в ${appDir}`,
      { appDir },
    );
  }
  const args = buildBackupArgs({ dataDir, backupDir });
  if (Number.isInteger(keep) && keep >= 1) args.push('--keep', String(keep));

  let before;
  try {
    before = await listArchiveNames(backupDir, listArchives);
  } catch (error) {
    throw archiveFailure(
      `не удалось прочитать каталог бэкапов ${backupDir}: ${errorMessage(error)}`,
      { backupDir, causeCode: errorCode(error) },
    );
  }

  let result;
  try {
    result = spawn(nodePath, [script, ...args], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: timeoutMs,
      maxBuffer: 16 * 1024 * 1024,
      env,
    });
  } catch (error) {
    throw archiveFailure(
      `не удалось запустить dcs-backup.mjs: ${errorMessage(error)}`,
      { script, causeCode: errorCode(error) },
    );
  }
  if (!result || result.error || result.status !== 0) {
    const reason = result?.error
      ? result.error.code === 'ETIMEDOUT'
        ? `таймаут ${timeoutMs} мс`
        : errorMessage(result.error)
      : `код ${result?.status ?? '?'}`;
    const stderr = String(result?.stderr ?? '').trim();
    const tail = stderr === '' ? '' : `: ${stderr.slice(-500)}`;
    throw archiveFailure(
      `dcs-backup.mjs завершился ошибкой (${reason})${tail}`,
      {
        script,
        exitCode: result?.status ?? null,
        signal: result?.signal ?? null,
        stdout: String(result?.stdout ?? '').slice(-2000),
      },
    );
  }

  // Путь берём из вывода скрипта, а если его там нет — из разницы списков
  // архивов в backupDir до/после запуска (ротация старых не мешает).
  let archivePath = archivePathFromOutput(result.stdout);
  if (archivePath !== null && !path.isAbsolute(archivePath)) {
    archivePath = path.resolve(backupDir, archivePath);
  }
  if (archivePath === null) {
    let after;
    try {
      after = await listArchives(backupDir);
    } catch (error) {
      throw archiveFailure(
        `не удалось прочитать каталог бэкапов ${backupDir}: ${errorMessage(error)}`,
        { backupDir, causeCode: errorCode(error) },
      );
    }
    const fresh = after
      .map((item) => (typeof item === 'string' ? item : item.name))
      .filter((name) => !before.has(name))
      .sort();
    if (fresh.length === 0) {
      throw archiveFailure(
        'dcs-backup.mjs завершился успешно, но новый архив в каталоге бэкапов не найден',
        { backupDir, stdout: String(result.stdout ?? '').slice(-2000) },
      );
    }
    archivePath = path.join(backupDir, fresh[fresh.length - 1]);
  }
  if (!isPathInside(backupDir, archivePath, platform)) {
    throw archiveFailure(
      `dcs-backup.mjs сообщил архив вне каталога бэкапов: ${archivePath}`,
      { backupDir, archivePath },
    );
  }
  if (!existsSync(archivePath)) {
    throw archiveFailure(`архив не найден после бэкапа: ${archivePath}`, {
      archivePath,
    });
  }

  let checksum;
  try {
    checksum = verifyChecksum(archivePath);
  } catch (error) {
    throw archiveFailure(
      `не удалось проверить контрольную сумму архива ${archivePath}: ${errorMessage(error)}`,
      { archivePath, causeCode: errorCode(error) },
    );
  }
  if (checksum?.status !== 'ok') {
    const reason =
      checksum?.status === 'missing'
        ? 'sidecar .sha256 не найден'
        : checksum?.status === 'invalid'
          ? 'sidecar .sha256 не разбирается'
          : checksum?.status === 'mismatch'
            ? 'SHA-256 не совпал'
            : 'неизвестный результат проверки';
    throw archiveFailure(
      `архив ${archivePath} не прошёл проверку SHA-256: ${reason}`,
      { archivePath, checksum },
    );
  }

  let listing;
  try {
    const readList = tarList ?? ((file) => defaultTarList(file, { spawn }));
    listing = await readList(archivePath);
  } catch (error) {
    throw archiveFailure(
      `не удалось проверить архив ${archivePath} через tar -tzf: ${errorMessage(error)}`,
      { archivePath, causeCode: errorCode(error) },
    );
  }
  const validation = validateTarListing(listing);
  if (validation.entries.length === 0) {
    throw archiveFailure(
      `архив ${archivePath} пуст (tar -tzf не вернул файлов)`,
      {
        archivePath,
      },
    );
  }
  if (validation.unsafe.length > 0) {
    throw archiveFailure(
      `архив ${archivePath} содержит небезопасные пути: ${validation.unsafe.slice(0, 5).join(', ')}`,
      { archivePath, unsafe: validation.unsafe.slice(0, 20) },
    );
  }

  let bytes = null;
  try {
    bytes = statSync(archivePath).size;
  } catch {
    /* размер не критичен для результата */
  }
  return {
    path: archivePath,
    sidecarPath: checksum.sidecarPath ?? `${archivePath}.sha256`,
    sha256: checksum.hash,
    entries: validation.entries.length,
    bytes,
    backupDir: path.resolve(backupDir),
    dataDir: path.resolve(dataDir),
    script,
  };
}

// ── восстановление ──────────────────────────────────────────────────────────

/**
 * Восстановить data-dir из архива через `restoreBackup` лаунчера. Обёртка
 * сохраняет его гарантии (sidecar, безопасные пути tar, перенос старого
 * каталога в `.before-restore-*`, возврат при ошибке) и переводит любую
 * ошибку в `restore_failed`. Сервер останавливает и возвращает агент.
 * @param {RestoreOptions} [options]
 * @returns {Promise<{dataDir: string, archivePath: string, beforeRestore: string|null, entries: number, checksum: string}>}
 */
export async function restoreData({
  archivePath,
  dataDir,
  now = new Date(),
  exists,
  tarList,
  tarExtract,
  checksum,
} = {}) {
  try {
    const result = await restoreBackup({
      archivePath,
      dataDir,
      now,
      ...(exists !== undefined ? { exists } : {}),
      ...(tarList !== undefined ? { tarList } : {}),
      ...(tarExtract !== undefined ? { tarExtract } : {}),
      ...(checksum !== undefined ? { checksum } : {}),
    });
    return result;
  } catch (error) {
    throw new OpsError(
      'restore_failed',
      `не удалось восстановить данные из архива: ${errorMessage(error)}`,
      {
        archivePath: typeof archivePath === 'string' ? archivePath : null,
        dataDir: typeof dataDir === 'string' ? dataDir : null,
        causeCode: errorCode(error),
      },
    );
  }
}

// ── контекст путей и файловые помощники переноса ────────────────────────────

function resolveContext(options = {}) {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const homedir = options.homedir ?? os.homedir();
  const appDir = options.appDir ?? process.cwd();
  const invocationCwd = options.invocationCwd ?? appDir;
  const p = platformPath(platform);
  const defaults = resolveDesktopPaths({ platform, env, homedir });
  const settingsFile =
    options.settingsFile ??
    (options.desktopDir
      ? p.join(options.desktopDir, 'desktop.json')
      : defaults.settingsFile);
  const moveJournalFile =
    options.moveJournalFile ??
    (options.desktopDir
      ? p.join(options.desktopDir, DATA_MOVE_JOURNAL_FILE)
      : p.join(p.dirname(settingsFile), DATA_MOVE_JOURNAL_FILE));
  return {
    platform,
    env,
    homedir,
    appDir,
    invocationCwd,
    settingsFile,
    moveJournalFile,
  };
}

function loadSettingsForMove(ctx, options) {
  const readSettings = options.readSettings ?? readDesktopSettings;
  const loaded = readSettings({
    file: ctx.settingsFile,
    platform: ctx.platform,
    env: ctx.env,
    homedir: ctx.homedir,
  });
  let effective = null;
  if (options.dataDir && options.backupDir) {
    effective = {
      dataDir: options.dataDir,
      backupDir: options.backupDir,
    };
  } else {
    effective = computeEffectivePaths({
      settings: loaded.settings,
      platform: ctx.platform,
      env: ctx.env,
      homedir: ctx.homedir,
      appDir: ctx.appDir,
      invocationCwd: ctx.invocationCwd,
    });
  }
  return {
    loaded,
    effective,
    dataDir: options.dataDir ?? effective.dataDir,
    backupDir: options.backupDir ?? effective.backupDir,
  };
}

/** Нормализовать ответ `freeBytes`/`statfs`: число доступных байт или ошибка. */
function availableBytes(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return raw;
  if (raw && typeof raw === 'object') {
    for (const key of ['available', 'freeBytes', 'free', 'bavailBytes']) {
      const value = raw[key];
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        return value;
      }
    }
  }
  return null;
}

function defaultFreeBytes(targetPath, { statfs = statfsSync } = {}) {
  let current = path.resolve(targetPath);
  for (let depth = 0; depth < 1000; depth += 1) {
    try {
      const stats = statfs(current);
      const blockSize = Number(stats?.bsize ?? stats?.frsize);
      const blocks = Number(stats?.bavail ?? stats?.bfree);
      if (Number.isFinite(blockSize) && Number.isFinite(blocks)) {
        return blocks * blockSize;
      }
      throw new Error('statfs не вернул размер блока и число свободных блоков');
    } catch (error) {
      const code = errorCode(error);
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error;
      const parent = path.dirname(current);
      if (parent === current) throw error;
      current = parent;
    }
  }
  throw new Error('не удалось найти существующий каталог для statfs');
}

async function measureFreeBytes(targetPath, options) {
  const impl =
    options.freeBytes ??
    ((file) =>
      defaultFreeBytes(file, { statfs: options.statfs ?? statfsSync }));
  let raw;
  try {
    raw = await impl(targetPath);
  } catch (error) {
    throw invalidPath(
      `не удалось определить свободное место для ${targetPath}: ${errorMessage(error)}`,
      { path: targetPath, causeCode: errorCode(error) },
    );
  }
  const bytes = availableBytes(raw);
  if (bytes === null) {
    throw invalidPath(
      `не удалось определить свободное место для ${targetPath}: неожиданный ответ ${JSON.stringify(raw)}`,
      { path: targetPath },
    );
  }
  return bytes;
}

const VOLUME_KIND_LABELS = {
  network: 'сетевой диск',
  unc: 'UNC-путь',
  removable: 'съёмный диск',
  cdrom: 'оптический диск',
  ram: 'RAM-диск',
  unknown: 'неизвестный тип диска',
};

function driveInfoScript(root) {
  const escaped = String(root).replace(/'/g, "''");
  return (
    "$ErrorActionPreference='Stop'; " +
    `$d=[System.IO.DriveInfo]::new('${escaped}'); ` +
    '[pscustomobject]@{ driveType=[string]$d.DriveType; name=$d.Name; format=$d.DriveFormat } | ConvertTo-Json -Compress'
  );
}

/**
 * Тип тома цели по умолчанию: на Windows — `System.IO.DriveInfo` через
 * PowerShell (UNC/сетевой/съёмный/CD/неизвестный — отказ), на остальных
 * платформах локальный фиксированный диск не проверяется (такого деления
 * там нет). В тестах подменяется опцией `inspectTargetVolume`.
 * @param {string} targetPath
 * @param {{platform?: NodeJS.Platform, spawn?: OpsSpawn}} [options]
 * @returns {{ok: boolean, kind: string, local?: boolean, root?: string, name?: string, format?: string|null, message?: string}}
 */
export function defaultInspectTargetVolume(
  targetPath,
  { platform = process.platform, spawn = spawnSync } = {},
) {
  if (platform !== 'win32') {
    return {
      ok: true,
      kind: 'fixed',
      local: true,
      root: path.posix.parse(path.posix.resolve(targetPath)).root,
    };
  }
  if (isUncPath(targetPath, 'win32')) {
    return {
      ok: false,
      kind: 'unc',
      message: 'UNC-путь не является локальным диском',
    };
  }
  const root = path.win32.parse(targetPath).root;
  if (!root) {
    return {
      ok: false,
      kind: 'unknown',
      message: 'не удалось определить корень диска',
    };
  }
  let result;
  try {
    result = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', driveInfoScript(root)],
      { encoding: 'utf8', windowsHide: true, timeout: 15000 },
    );
  } catch (error) {
    return {
      ok: false,
      kind: 'unknown',
      message: `не удалось запустить PowerShell для проверки диска: ${errorMessage(error)}`,
    };
  }
  if (!result || result.error || result.status !== 0) {
    return {
      ok: false,
      kind: 'unknown',
      message: `не удалось определить тип диска ${root} через PowerShell`,
    };
  }
  let parsed;
  try {
    parsed = JSON.parse(String(result.stdout ?? '').trim());
  } catch {
    return {
      ok: false,
      kind: 'unknown',
      message: `PowerShell вернул не-JSON при проверке диска ${root}`,
    };
  }
  const driveType = String(parsed?.driveType ?? '').toLowerCase();
  const kind =
    driveType === 'fixed'
      ? 'fixed'
      : driveType === 'network'
        ? 'network'
        : driveType === 'removable'
          ? 'removable'
          : driveType === 'cdrom'
            ? 'cdrom'
            : 'unknown';
  if (kind === 'fixed') {
    return {
      ok: true,
      kind,
      local: true,
      root,
      name: typeof parsed?.name === 'string' ? parsed.name : root,
      format: typeof parsed?.format === 'string' ? parsed.format : null,
    };
  }
  return {
    ok: false,
    kind,
    message: `диск ${root} — ${VOLUME_KIND_LABELS[kind] ?? kind}; перенос допустим только на локальный фиксированный диск`,
  };
}

async function inspectTargetVolume(targetPath, options, label) {
  const inspector = options.inspectTargetVolume ?? defaultInspectTargetVolume;
  let raw;
  try {
    raw = await inspector(targetPath, {
      platform: options.platform,
      env: options.env,
      label,
    });
  } catch (error) {
    throw invalidPath(
      `не удалось проверить тип диска для ${label} (${targetPath}): ${errorMessage(error)}`,
      { path: targetPath, causeCode: errorCode(error) },
    );
  }
  const info = raw && typeof raw === 'object' ? raw : {};
  if (
    info.ok === false ||
    info.fixed === false ||
    info.local === false ||
    (typeof info.kind === 'string' && info.kind !== 'fixed')
  ) {
    const kind = typeof info.kind === 'string' ? info.kind : 'unknown';
    throw invalidPath(
      info.message ??
        `${label}: ${targetPath} находится на томе «${VOLUME_KIND_LABELS[kind] ?? kind}»; перенос допустим только на локальный фиксированный диск`,
      { path: targetPath, kind },
    );
  }
  if (info.ok !== true && info.kind !== 'fixed' && info.fixed !== true) {
    throw invalidPath(
      `не удалось подтвердить, что ${label} (${targetPath}) лежит на локальном фиксированном диске`,
      { path: targetPath },
    );
  }
  return { ...info, ok: true, kind: 'fixed' };
}

function volumeKey(info, targetPath, platform) {
  for (const key of ['deviceId', 'root', 'mount', 'mountPoint', 'name']) {
    const value = info?.[key];
    if (typeof value === 'string' && value.trim() !== '') return value;
  }
  const p = platformPath(platform);
  return p.parse(p.resolve(targetPath)).root;
}

function targetsShareVolume({
  dataInfo,
  backupInfo,
  targetDataDir,
  targetBackupDir,
  platform,
  sameVolume,
}) {
  if (typeof sameVolume === 'function') {
    return (
      sameVolume({
        dataVolume: dataInfo,
        backupVolume: backupInfo,
        targetDataDir,
        targetBackupDir,
      }) === true
    );
  }
  return samePath(
    volumeKey(dataInfo, targetDataDir, platform),
    volumeKey(backupInfo, targetBackupDir, platform),
    platform,
  );
}

async function checkTargetSpace({
  target,
  dataBytes,
  backupBytes,
  marginBytes,
  options,
  dataInfo,
  backupInfo,
}) {
  const sameVolume = targetsShareVolume({
    dataInfo,
    backupInfo,
    targetDataDir: target.dataDir,
    targetBackupDir: target.backupDir,
    platform: options.platform,
    sameVolume: options.sameVolume,
  });
  const dataAvailable = await measureFreeBytes(target.dataDir, options);
  if (sameVolume) {
    const needed = dataBytes + backupBytes + marginBytes;
    if (dataAvailable < needed) {
      throw new OpsError(
        'not_enough_space',
        `недостаточно места на целевом томе для данных и бэкапов: нужно ${formatBytes(needed)} (${needed} байт), доступно ${formatBytes(dataAvailable)} (${dataAvailable} байт)`,
        {
          targetPath: target.dataDir,
          neededBytes: needed,
          availableBytes: dataAvailable,
        },
      );
    }
    return;
  }
  const dataNeeded = dataBytes + marginBytes;
  if (dataAvailable < dataNeeded) {
    throw new OpsError(
      'not_enough_space',
      `недостаточно места на целевом томе для каталога данных: нужно ${formatBytes(dataNeeded)} (${dataNeeded} байт), доступно ${formatBytes(dataAvailable)} (${dataAvailable} байт)`,
      {
        targetPath: target.dataDir,
        neededBytes: dataNeeded,
        availableBytes: dataAvailable,
      },
    );
  }
  const backupAvailable = await measureFreeBytes(target.backupDir, options);
  const backupNeeded = backupBytes + marginBytes;
  if (backupAvailable < backupNeeded) {
    throw new OpsError(
      'not_enough_space',
      `недостаточно места на целевом томе для каталога бэкапов: нужно ${formatBytes(backupNeeded)} (${backupNeeded} байт), доступно ${formatBytes(backupAvailable)} (${backupAvailable} байт)`,
      {
        targetPath: target.backupDir,
        neededBytes: backupNeeded,
        availableBytes: backupAvailable,
      },
    );
  }
}

function describeBlockedTarget(
  target,
  label,
  { lstat = lstatSync, stat = statSync, readdir = readdirSync } = {},
) {
  const statTarget = lstatOrNull(target, lstat);
  if (!statTarget) {
    // Цель ещё не создана: ближайший существующий предок должен быть
    // каталогом (файл на месте родителя — заведомо неверный путь).
    let current = path.dirname(target);
    for (let depth = 0; depth < 1000; depth += 1) {
      const ancestor = statOrNull(current, stat);
      if (ancestor) {
        if (!ancestor.isDirectory()) {
          throw invalidPath(
            `${label}: родительский путь не является каталогом: ${current}`,
            { path: target, ancestor: current },
          );
        }
        return;
      }
      const parent = path.dirname(current);
      if (parent === current) return;
      current = parent;
    }
    return;
  }
  if (statTarget.isSymbolicLink()) {
    throw invalidPath(
      `${label} — символическая ссылка; укажите реальный каталог: ${target}`,
      { path: target },
    );
  }
  if (!statTarget.isDirectory()) {
    throw new OpsError(
      'target_not_empty',
      `${label} существует и не является каталогом: ${target}`,
      { path: target },
    );
  }
  let names;
  try {
    names = readdir(target);
  } catch (error) {
    throw invalidPath(
      `не удалось прочитать ${label} (${target}): ${errorMessage(error)}`,
      { path: target, causeCode: errorCode(error) },
    );
  }
  if (names.length > 0) {
    throw new OpsError(
      'target_not_empty',
      `${label} должен быть пустым или не существовать; в нём уже есть файлы: ${target}`,
      { path: target, entries: names.slice(0, 10) },
    );
  }
}

function raiseCopyOrUnsupported(error, fallbackMessage) {
  if (error instanceof OpsError) return error;
  return new OpsError(
    'copy_failed',
    `${fallbackMessage}: ${errorMessage(error)}`,
    { causeCode: errorCode(error) },
  );
}

/**
 * Скопировать дерево из уже просканированного источника: каталоги и файлы
 * с сохранением режима, через `copyFile` с `COPYFILE_EXCL` (цель проверена
 * на пустоту). Скрытые файлы/секреты копируются как обычные; транзитные
 * записи в скан не попали.
 */
function copyScan({
  scan,
  targetRoot,
  copyFile = (source, destination) =>
    copyFileSync(source, destination, fsConstants.COPYFILE_EXCL),
  makeDir = mkdirSync,
  chmod = chmodSync,
  lstat = lstatSync,
}) {
  if (!scan.rootExists) {
    makeDir(targetRoot, { recursive: true, mode: scan.rootMode });
    chmod(targetRoot, scan.rootMode);
    return;
  }
  const targetStat = lstatOrNull(targetRoot, lstat);
  if (!targetStat) {
    makeDir(targetRoot, { recursive: true, mode: scan.rootMode });
    chmod(targetRoot, scan.rootMode);
  } else if (!targetStat.isDirectory() || targetStat.isSymbolicLink()) {
    throw new OpsError(
      'copy_failed',
      `цель копирования не является каталогом: ${targetRoot}`,
      { path: targetRoot },
    );
  }
  for (const dir of scan.dirs) {
    const destination = entryAbs(targetRoot, dir.rel);
    makeDir(destination, { recursive: true, mode: dir.mode });
    chmod(destination, dir.mode);
  }
  for (const file of scan.files) {
    const destination = entryAbs(targetRoot, file.rel);
    copyFile(file.abs, destination);
    chmod(destination, file.mode);
  }
}

/** Сверить цель с манифестом; вернуть бросающий `verify_failed` помощник. */
function assertVerified(
  expected,
  targetRoot,
  label,
  { lstat = lstatSync, readdir = readdirSync, hashFile = sha256File } = {},
) {
  let actual;
  try {
    actual = collectManifest(targetRoot, { lstat, readdir, hashFile });
  } catch (error) {
    throw new OpsError(
      'verify_failed',
      `не удалось прочитать ${label} для сверки: ${errorMessage(error)}`,
      { path: targetRoot, causeCode: errorCode(error) },
    );
  }
  const comparison = compareManifests(expected, actual);
  if (!comparison.ok) {
    const shown = comparison.differences
      .slice(0, 5)
      .map(describeDifference)
      .join('; ');
    throw new OpsError(
      'verify_failed',
      `${label} не совпал с манифестом (${comparison.differenceCount} расхождений: ${shown})`,
      {
        path: targetRoot,
        differenceCount: comparison.differenceCount,
        differences: comparison.differences,
      },
    );
  }
  return comparison;
}

// ── журнал data-move.json ───────────────────────────────────────────────────

function writeJournalFile(file, journal) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    writeFileSync(temp, `${JSON.stringify(journal, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    renameSync(temp, file);
  } catch (error) {
    try {
      rmSync(temp, { force: true });
    } catch {
      /* временный файл уже удалён */
    }
    throw new OpsError(
      'move_failed',
      `не удалось записать журнал переноса ${file}: ${errorMessage(error)}`,
      { journalFile: file, causeCode: errorCode(error) },
    );
  }
  return file;
}

function createJournal({
  source,
  target,
  previous,
  wasRunning,
  now,
  id,
  steps,
}) {
  const at = isoNow(now);
  return {
    version: DATA_MOVE_JOURNAL_VERSION,
    id: id ?? `${at}-${process.pid}`,
    phase: 'preflight',
    pid: process.pid,
    startedAt: at,
    updatedAt: at,
    source: { dataDir: source.dataDir, backupDir: source.backupDir },
    target: { dataDir: target.dataDir, backupDir: target.backupDir },
    previous,
    server: { wasRunning: wasRunning === true, finalState: null },
    backup: null,
    manifest: null,
    manifestSummary: null,
    health: null,
    cleanup: null,
    error: null,
    steps: steps ?? [],
  };
}

function appendJournalStep(journal, step, { ok = true, message } = {}, now) {
  const at = isoNow(now);
  journal.updatedAt = at;
  journal.steps.push({ step, at, ok, ...(message ? { message } : {}) });
}

function isValidManifestShape(manifest) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return false;
  }
  if (!Array.isArray(manifest.dirs) || !Array.isArray(manifest.files)) {
    return false;
  }
  if (!manifest.dirs.every(isSafeManifestRel)) return false;
  return manifest.files.every(
    (entry) =>
      entry &&
      typeof entry === 'object' &&
      isSafeManifestRel(entry.path) &&
      Number.isFinite(entry.size) &&
      entry.size >= 0 &&
      typeof entry.sha256 === 'string' &&
      /^[0-9a-f]{64}$/.test(entry.sha256),
  );
}

function parseJournalText(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return { corrupt: true, reason: 'журнал не JSON' };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { corrupt: true, reason: 'журнал не объект' };
  }
  if (raw.version !== DATA_MOVE_JOURNAL_VERSION) {
    return {
      corrupt: true,
      reason: `неизвестная версия журнала ${String(raw.version)}`,
    };
  }
  for (const side of ['source', 'target']) {
    const value = raw[side];
    if (
      !value ||
      typeof value !== 'object' ||
      typeof value.dataDir !== 'string' ||
      typeof value.backupDir !== 'string' ||
      !path.isAbsolute(value.dataDir) ||
      !path.isAbsolute(value.backupDir)
    ) {
      return { corrupt: true, reason: `журнал: некорректные ${side}-пути` };
    }
  }
  if (!MOVE_JOURNAL_PHASES.includes(raw.phase)) {
    return {
      corrupt: true,
      reason: `журнал: неизвестная фаза ${String(raw.phase)}`,
    };
  }
  if (
    !raw.previous ||
    typeof raw.previous !== 'object' ||
    !raw.previous.settings ||
    typeof raw.previous.settings !== 'object'
  ) {
    return { corrupt: true, reason: 'журнал: нет предыдущих настроек' };
  }
  if (raw.manifest !== null && raw.manifest !== undefined) {
    if (
      !isValidManifestShape(raw.manifest?.data) ||
      !isValidManifestShape(raw.manifest?.backup)
    ) {
      return { corrupt: true, reason: 'журнал: некорректный манифест' };
    }
  }
  if (
    raw.health !== null &&
    raw.health !== undefined &&
    typeof raw.health !== 'object'
  ) {
    return { corrupt: true, reason: 'журнал: некорректный health' };
  }
  return { corrupt: false, journal: raw };
}

function readJournal(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return { missing: true };
    return {
      corrupt: true,
      reason: `журнал не читается: ${errorMessage(error)}`,
    };
  }
  return parseJournalText(text);
}

function isDirPath(file, lstat = lstatSync) {
  const stat = lstatOrNull(file, lstat);
  return Boolean(stat && !stat.isSymbolicLink() && stat.isDirectory());
}

function verifyTargetAgainstJournal(
  journal,
  { healthOk, phase, lstat, readdir, hashFile },
) {
  const target = journal.target;
  const manifest = journal.manifest;
  const targetDirsPresent =
    isDirPath(target.dataDir, lstat) && isDirPath(target.backupDir, lstat);
  if (phase === 'done') {
    return {
      ok: targetDirsPresent,
      mode: 'dirs',
      targetDirsPresent,
      reason: targetDirsPresent ? null : 'каталоги нового пути отсутствуют',
    };
  }
  if (!manifest) {
    return {
      ok: false,
      mode: null,
      targetDirsPresent,
      reason:
        'в журнале нет манифеста — целостность новой копии не подтверждена',
    };
  }
  // После подтверждённого health сервер уже мог менять launcher.json/logs и
  // данные; до health — требуется точное совпадение с манифестом копии.
  const mode =
    healthOk || phase === 'deleting' || phase === 'cleanup_pending'
      ? 'structural'
      : 'strict';
  const data = verifyManifestOnDisk(manifest.data, target.dataDir, {
    mode,
    lstat,
    readdir,
    hashFile,
  });
  const backup = verifyManifestOnDisk(manifest.backup, target.backupDir, {
    mode,
    lstat,
    readdir,
    hashFile,
  });
  return {
    ok: data.ok && backup.ok,
    mode,
    targetDirsPresent,
    data,
    backup,
    reason:
      data.ok && backup.ok
        ? null
        : `новая копия не прошла проверку (${mode}): ${[
            !data.ok
              ? `данные: ${data.reason ?? data.differences.map(describeDifference).join('; ')}`
              : '',
            !backup.ok
              ? `бэкапы: ${backup.reason ?? backup.differences.map(describeDifference).join('; ')}`
              : '',
          ]
            .filter(Boolean)
            .join('; ')}`,
  };
}

function verifyOldAgainstJournal(journal, { phase, lstat, readdir, hashFile }) {
  const source = journal.source;
  const dataDirExists = isDirPath(source.dataDir, lstat);
  if (!dataDirExists) {
    return {
      ok: false,
      dataDirExists: false,
      backupDirExists: false,
      reason: `старый каталог данных отсутствует: ${source.dataDir}`,
    };
  }
  const backupDirExists = isDirPath(source.backupDir, lstat);
  const manifest = journal.manifest;
  if (!manifest) {
    // До копирования (preflight/backup) манифеста ещё нет: старые каталоги
    // считаются целыми, если каталог данных на месте (бэкапов могло не быть).
    const backupOk =
      backupDirExists || phase === 'preflight' || phase === 'backup';
    return {
      ok: backupOk,
      dataDirExists: true,
      backupDirExists,
      reason: backupOk
        ? null
        : `старый каталог бэкапов отсутствует: ${source.backupDir}`,
    };
  }
  const data = verifyManifestOnDisk(manifest.data, source.dataDir, {
    mode: 'structural',
    lstat,
    readdir,
    hashFile,
  });
  const backup = backupDirExists
    ? verifyManifestOnDisk(manifest.backup, source.backupDir, {
        mode: 'structural',
        lstat,
        readdir,
        hashFile,
      })
    : { ok: false, differences: [{ type: 'missing_dir', path: '.' }] };
  return {
    ok: data.ok && backup.ok,
    dataDirExists: true,
    backupDirExists,
    data,
    backup,
    reason:
      data.ok && backup.ok
        ? null
        : `старые данные неполны: ${[
            !data.ok
              ? `данные: ${data.differences.map(describeDifference).join('; ')}`
              : '',
            !backup.ok
              ? `бэкапы: ${backup.differences.map(describeDifference).join('; ')}`
              : '',
          ]
            .filter(Boolean)
            .join('; ')}`,
  };
}

function settingsForTarget(settings, target) {
  return withEffectivePaths(
    { ...settings, dataDir: target.dataDir, backupDir: target.backupDir },
    target,
  );
}

function restorePreviousSettings({
  settingsFile,
  platform,
  previous,
  writeSettings = writeDesktopSettings,
}) {
  if (previous.settingsFileExisted === false) {
    rmSync(settingsFile, { force: true });
    return;
  }
  writeSettings(settingsFile, previous.settings, { platform });
}

// ── удаление старых каталогов ───────────────────────────────────────────────

function defaultRemovePath(target) {
  rmSync(target, {
    recursive: true,
    force: true,
    maxRetries: 3,
    retryDelay: 100,
  });
}

/**
 * Удалить старые data-dir и backup-dir после успешного переключения.
 * Перед удалением ещё раз проверяет безопасность путей и отсутствие живого
 * `.instance.lock` в старом data-dir (иначе можно снести каталог под живым
 * сервером). Возвращает остатки, а не бросает: частичное удаление не должно
 * откатывать уже работающий сервер.
 */
async function deleteOldData({
  journal,
  options,
  removePath = defaultRemovePath,
  lstat = lstatSync,
  readLock = readInstanceLock,
}) {
  const removed = [];
  const remaining = [];
  const errors = [];
  const source = journal.source;
  const target = journal.target;

  // Повторная проверка безопасности: удаляем только то, что прошло бы
  // preflight как источник (корень/системный/app/рабочий каталог — нельзя).
  try {
    validateMovePaths({
      dataDir: source.dataDir,
      backupDir: source.backupDir,
      targetDataDir: target.dataDir,
      targetBackupDir: target.backupDir,
      platform: options.platform,
      env: options.env,
      homedir: options.homedir,
      appDir: options.appDir,
      invocationCwd: options.invocationCwd,
    });
  } catch (error) {
    const message = errorMessage(error);
    errors.push({ path: null, message });
    for (const oldPath of [source.dataDir, source.backupDir]) {
      if (lstatOrNull(oldPath, lstat)) remaining.push(oldPath);
    }
    return {
      removed,
      remaining,
      errors,
      oldServerLock: null,
      skipped: 'unsafe_path',
    };
  }

  // Живой lock в старом data-dir означает, что старый каталог ещё кем-то
  // используется; не удаляем ни данные, ни бэкапы, пока он не освободится.
  let lock = null;
  try {
    lock = readLock(source.dataDir);
  } catch (error) {
    lock = { exists: false, alive: false, error: errorMessage(error) };
  }
  if (lock?.alive && lock.holder) {
    for (const oldPath of [source.dataDir, source.backupDir]) {
      if (lstatOrNull(oldPath, lstat)) remaining.push(oldPath);
    }
    errors.push({
      path: source.dataDir,
      message: `старый каталог данных занят живым процессом (PID ${lock.holder.pid})`,
    });
    return {
      removed,
      remaining,
      errors,
      oldServerLock: {
        pid: lock.holder.pid,
        startedAt: lock.holder.startedAt ?? null,
      },
      skipped: 'busy',
    };
  }

  const removeOne = async (label, oldPath) => {
    const stat = lstatOrNull(oldPath, lstat);
    if (!stat) {
      // Уже удалён (например, при обрыве после частичного удаления).
      removed.push(oldPath);
      return;
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      remaining.push(oldPath);
      errors.push({
        path: oldPath,
        message: `${label} больше не каталог — удаление остановлено`,
      });
      return;
    }
    try {
      await removePath(oldPath);
    } catch (error) {
      errors.push({
        path: oldPath,
        message: `не удалось удалить ${label} ${oldPath}: ${errorMessage(error)}`,
        causeCode: errorCode(error),
      });
    }
    if (lstatOrNull(oldPath, lstat)) {
      remaining.push(oldPath);
      if (!errors.some((item) => item.path === oldPath)) {
        errors.push({
          path: oldPath,
          message: `${label} остался после удаления: ${oldPath}`,
        });
      }
    } else if (!removed.includes(oldPath)) {
      removed.push(oldPath);
    }
  };

  await removeOne('старый каталог данных', source.dataDir);
  await removeOne('старый каталог бэкапов', source.backupDir);

  return { removed, remaining, errors, oldServerLock: null, skipped: null };
}

// ── серверные callback-и ────────────────────────────────────────────────────

function requireServerCallbacks(server) {
  if (
    !server ||
    typeof server !== 'object' ||
    typeof server.stopServer !== 'function' ||
    typeof server.startServer !== 'function'
  ) {
    throw new OpsError(
      'move_failed',
      'moveData: не переданы callbacks жизненного цикла сервера (stopServer/startServer)',
    );
  }
  return server;
}

async function defaultCheckHealth({ state }) {
  const port = state?.port;
  if (!Number.isInteger(port) || port <= 0) {
    return { ok: false, status: 0, message: 'сервер не сообщил порт' };
  }
  const health = await probeHealth(port);
  const status = health.httpStatus ?? 0;
  const ok =
    health.kind === 'healthy' &&
    status === 200 &&
    (health.dataDirCheck ?? 'ok') === 'ok';
  return {
    ok,
    status,
    version: health.version ?? null,
    kind: health.kind,
    ...(ok
      ? {}
      : {
          message:
            health.kind === 'degraded'
              ? 'health вернул 503/degraded'
              : health.kind === 'absent'
                ? 'health недоступен'
                : 'health не подтвердил DCS (ожидался 200 status=ok)',
        }),
  };
}

function healthFailure(message, details = {}) {
  return new OpsError('health_failed', message, details);
}

/**
 * Запустить сервер на текущих effective-путях (после записи desktop.json или
 * после отката) и подтвердить: `state === 'running'`, effective-пути совпали
 * с ожидаемыми, health 200 и версия. `startServer()` вызывается заново на
 * каждый путь — агент обязан перечитывать desktop.json/effective внутри
 * callback-а, иначе после переключения сервер поднимется на старом каталоге.
 */
async function startAndVerifyServer({
  server,
  expectedDataDir,
  expectedBackupDir,
  expectedVersion,
  platform,
  label,
}) {
  let started;
  try {
    started = await server.startServer({
      expectedDataDir,
      expectedBackupDir,
      expectedVersion: expectedVersion ?? null,
    });
  } catch (error) {
    throw healthFailure(
      `не удалось запустить сервер (${label}): ${errorMessage(error)}`,
      { label, causeCode: errorCode(error) },
    );
  }
  if (!started || typeof started !== 'object') {
    throw healthFailure(`сервер (${label}) не вернул состояние после запуска`, {
      label,
    });
  }
  if (started.state !== 'running') {
    const detail =
      started.state === 'degraded'
        ? `: ${started.message ?? started.reason ?? 'degraded'}`
        : '';
    throw healthFailure(
      `сервер (${label}) не перешёл в running (state=${String(started.state ?? 'unknown')}${detail})`,
      { label, state: started.state ?? null, code: started.code ?? null },
    );
  }
  if (
    typeof started.effectiveDataDir === 'string' &&
    started.effectiveDataDir !== '' &&
    !samePath(started.effectiveDataDir, expectedDataDir, platform)
  ) {
    throw healthFailure(
      `сервер (${label}) запущен не на ожидаемом каталоге данных: ${started.effectiveDataDir} вместо ${expectedDataDir}`,
      { label, actualDataDir: started.effectiveDataDir, expectedDataDir },
    );
  }
  if (
    typeof started.effectiveBackupDir === 'string' &&
    started.effectiveBackupDir !== '' &&
    !samePath(started.effectiveBackupDir, expectedBackupDir, platform)
  ) {
    throw healthFailure(
      `сервер (${label}) использует другой каталог бэкапов: ${started.effectiveBackupDir} вместо ${expectedBackupDir}`,
      { label, actualBackupDir: started.effectiveBackupDir, expectedBackupDir },
    );
  }
  const version =
    typeof started.version === 'string' && started.version !== ''
      ? started.version
      : (expectedVersion ?? null);
  if (
    expectedVersion &&
    typeof started.version === 'string' &&
    started.version !== '' &&
    started.version !== expectedVersion
  ) {
    throw healthFailure(
      `сервер (${label}) сообщил версию ${started.version}, ожидалась ${expectedVersion}`,
      { label, actualVersion: started.version, expectedVersion },
    );
  }
  const port = started.port;
  if (!Number.isInteger(port) || port <= 0) {
    throw healthFailure(`сервер (${label}) не сообщил порт`, { label });
  }

  const checkHealth = server.checkHealth ?? defaultCheckHealth;
  let health;
  try {
    health = await checkHealth({
      state: started,
      port,
      expectedDataDir,
      expectedBackupDir,
      expectedVersion: expectedVersion ?? null,
      platform,
    });
  } catch (error) {
    throw healthFailure(
      `health-проверка (${label}) завершилась ошибкой: ${errorMessage(error)}`,
      { label, causeCode: errorCode(error) },
    );
  }
  if (!health || typeof health !== 'object') {
    throw healthFailure(`health-проверка (${label}) не вернула результат`, {
      label,
    });
  }
  const status = health.status ?? health.httpStatus ?? health.http_status;
  if (health.ok !== true) {
    throw healthFailure(
      `health (${label}) не подтвердил сервер: ${health.message ?? health.reason ?? `status=${String(status ?? '?')}`}`,
      { label, status: status ?? null, kind: health.kind ?? null },
    );
  }
  if (status !== undefined && status !== 200) {
    throw healthFailure(
      `health (${label}) вернул статус ${status} вместо 200`,
      { label, status },
    );
  }
  const healthDataDir =
    typeof health.dataDir === 'string'
      ? health.dataDir
      : typeof health.effectiveDataDir === 'string'
        ? health.effectiveDataDir
        : null;
  if (healthDataDir && !samePath(healthDataDir, expectedDataDir, platform)) {
    throw healthFailure(
      `health (${label}) подтвердил другой каталог данных: ${healthDataDir} вместо ${expectedDataDir}`,
      { label, actualDataDir: healthDataDir, expectedDataDir },
    );
  }
  if (expectedVersion) {
    if (typeof health.version !== 'string' || health.version === '') {
      throw healthFailure(
        `health (${label}) не подтвердил версию ${expectedVersion}`,
        { label, expectedVersion },
      );
    }
    if (health.version !== expectedVersion) {
      throw healthFailure(
        `health (${label}) вернул версию ${health.version}, ожидалась ${expectedVersion}`,
        { label, actualVersion: health.version, expectedVersion },
      );
    }
  }
  return {
    state: 'running',
    port,
    version,
    healthStatus: status ?? 200,
    healthDataDir,
  };
}

// ── перенос data-dir + backup-dir ───────────────────────────────────────────

const TERMINAL_PHASES = new Set([
  'done',
  'cleanup_pending',
  'rolled_back',
  'rollback_failed',
]);

/**
 * Обёртка `onPhase(phase, details)` для трея: ошибки callback-а (например,
 * закрытый pipe UI) не должны ломать перенос, поэтому они глушатся.
 */
function createPhaseReporter(options) {
  const onPhase =
    typeof options?.onPhase === 'function' ? options.onPhase : null;
  return (phase, details = {}) => {
    if (!onPhase) return;
    try {
      onPhase(phase, details);
    } catch {
      /* callback интерфейса не должен прерывать транзакцию */
    }
  };
}

/**
 * Транзакционный перенос data-dir и backup-dir на новый локальный каталог.
 *
 * Порядок: preflight (пути, цели, диск, место, скан источника — сервер ещё
 * работает) → журнал → stopServer → пре-бэкап в текущий backupDir с
 * проверкой → копирование data и backup (исключая транзитные записи) →
 * сверка манифеста → переключение desktop.json → startServer + health на
 * новом пути → удаление старых каталогов.
 *
 * `server` — `{ wasRunning, stopServer, startServer, checkHealth? }`:
 *   • `stopServer()` останавливает текущий сервер (идемпотентно);
 *   • `startServer()` запускает сервер на актуальных effective-путях и
 *     возвращает state-payload (`state`, `port`, `version`,
 *     `effectiveDataDir`, `effectiveBackupDir`); модуль вызывает его дважды
 *     (новый путь и старый при откате), поэтому callback обязан перечитывать
 *     desktop.json/effective на каждый вызов;
 *   • `checkHealth({ state, port, expectedDataDir, expectedBackupDir,
 *     expectedVersion })` возвращает `{ ok, status?, version?, dataDir? }`;
 *     по умолчанию — `probeHealth(port)`; при наличии `expectedVersion` и
 *     `health.version` версия обязана совпасть;
 *   • `stopServer()` может быть no-op, если сервер не запущен; `wasRunning`
 *     определяет агент;
 *   • `desktop.json` модуль пишет сам через `writeDesktopSettings`
 *     (`dataDir`, `backupDir`, `effectiveDataDir`, `effectiveBackupDir`), а
 *     при откате возвращает прежний файл (или удаляет его, если до переноса
 *     файла не было).
 *
 * `onPhase(phase, details)` — необязательный callback для событий
 * `event:"operation"` трея: вызывается при смене фазы (`preflight`, `backup`,
 * `copying`, `verifying`, `switching`, `starting`, `health`, `deleting`,
 * `done`/`cleanup_pending`, `rollback`/`rolled_back`/`rollback_failed`,
 * `failed`) с деталями для UI (`code`, `message`, `targetDataDir`,
 * `port`, `remainingOldPaths`, …). Best-effort: исключение callback-а
 * глушится и не прерывает перенос.
 *
 * При `wasRunning === false` сервер всё равно поднимается для health на
 * новом пути и затем останавливается (иначе нельзя подтвердить, что данные
 * рабочие); `restarted` в результате — `false`, `state: 'stopped'`.
 *
 * Возвращает `{ dataDir, backupDir, effectiveDataDir, effectiveBackupDir,
 * previousDataDir, previousBackupDir, restarted, state, cleanupPending,
 * remainingOldPaths, preBackupPath, preBackupSourcePath, preBackupSha256,
 * manifestSummary, journalFile, warnings }`. Частичное удаление старого —
 * успех с `cleanupPending: true` и `remainingOldPaths` (сервер не
 * откатывается); при ошибке до удаления — откат и `OpsError`.
 * @param {object} [options]
 */
export async function moveData(options = {}) {
  const report = createPhaseReporter(options);
  let lastPhase = null;
  const emit = (phase, details = {}) => {
    lastPhase = phase;
    report(phase, details);
  };
  try {
    return await moveDataInternal(options, emit);
  } catch (error) {
    // Preflight-ошибки не имеют журнала, а откат уже сообщил rolled_back/
    // rollback_failed; для остальных сбоев без терминальной фазы — failed.
    if (!TERMINAL_PHASES.has(lastPhase)) {
      emit('failed', {
        code:
          error instanceof OpsError
            ? error.code
            : (errorCode(error) ?? 'move_failed'),
        message: errorMessage(error),
      });
    }
    throw error;
  }
}

async function moveDataInternal(options, reportPhase) {
  const ctx = resolveContext(options);
  const now = options.now ?? (() => new Date());
  const marginBytes = Number.isFinite(options.spaceMarginBytes)
    ? Math.max(0, options.spaceMarginBytes)
    : MOVE_SPACE_MARGIN_BYTES;
  const fsImpl = {
    lstat: options.lstat ?? lstatSync,
    readdir: options.readdir ?? readdirSync,
    hashFile: options.sha256File ?? sha256File,
    readLock: options.readLock ?? readInstanceLock,
    removePath: options.removePath ?? defaultRemovePath,
    writeSettings: options.writeSettings ?? writeDesktopSettings,
  };
  const server = requireServerCallbacks(options.server);
  const wasRunning = server.wasRunning === true;
  const expectedVersion =
    typeof options.version === 'string' && options.version !== ''
      ? options.version
      : null;

  const loaded = loadSettingsForMove(ctx, options);
  const source = { dataDir: loaded.dataDir, backupDir: loaded.backupDir };
  const p = platformPath(ctx.platform);
  const targetDataRaw =
    typeof options.targetDataDir === 'string' &&
    options.targetDataDir.trim() !== ''
      ? options.targetDataDir.trim()
      : null;
  if (targetDataRaw === null) {
    throw invalidPath('не передан новый каталог данных (targetDataDir)');
  }
  let targetBackupRaw;
  if (
    typeof options.targetBackupDir === 'string' &&
    options.targetBackupDir.trim() !== ''
  ) {
    targetBackupRaw = options.targetBackupDir.trim();
  } else {
    const resolvedTargetData = p.resolve(targetDataRaw);
    const sibling = p.join(p.dirname(resolvedTargetData), 'backups');
    if (samePath(resolvedTargetData, sibling, ctx.platform)) {
      throw invalidPath(
        `новый каталог данных назван «backups»: соседний каталог бэкапов совпал бы с ним; выберите другое имя (например, .../data)`,
        { targetDataDir: resolvedTargetData },
      );
    }
    targetBackupRaw = sibling;
  }

  reportPhase('preflight', {
    targetDataDir: targetDataRaw,
    targetBackupDir: targetBackupRaw,
    journalFile: ctx.moveJournalFile,
  });
  // 1. Preflight: чистые проверки и чтение ФС, сервер ещё не трогаем.
  const paths = validateMovePaths({
    dataDir: source.dataDir,
    backupDir: source.backupDir,
    targetDataDir: targetDataRaw,
    targetBackupDir: targetBackupRaw,
    platform: ctx.platform,
    env: ctx.env,
    homedir: ctx.homedir,
    appDir: ctx.appDir,
    invocationCwd: ctx.invocationCwd,
  });
  const target = {
    dataDir: paths.targetDataDir,
    backupDir: paths.targetBackupDir,
  };
  const sourcePaths = { dataDir: paths.dataDir, backupDir: paths.backupDir };

  let dataScan;
  let backupScan;
  try {
    dataScan = scanTree(sourcePaths.dataDir, {
      hash: false,
      lstat: fsImpl.lstat,
      readdir: fsImpl.readdir,
      readErrorCode: 'invalid_path',
    });
    backupScan = scanTree(sourcePaths.backupDir, {
      hash: false,
      allowMissing: true,
      lstat: fsImpl.lstat,
      readdir: fsImpl.readdir,
      readErrorCode: 'invalid_path',
    });
  } catch (error) {
    throw error instanceof OpsError
      ? error
      : invalidPath(`не удалось прочитать источник: ${errorMessage(error)}`);
  }
  if (!wasRunning) {
    const lock = fsImpl.readLock(sourcePaths.dataDir);
    if (lock?.alive && lock.holder) {
      throw new OpsError(
        'data_dir_busy',
        `каталог данных занят живым процессом (PID ${lock.holder.pid}): ${sourcePaths.dataDir}; перенос невозможен`,
        { path: sourcePaths.dataDir, pid: lock.holder.pid },
      );
    }
  }
  describeBlockedTarget(target.dataDir, 'новый каталог данных', {
    lstat: fsImpl.lstat,
    readdir: fsImpl.readdir,
  });
  describeBlockedTarget(target.backupDir, 'новый каталог бэкапов', {
    lstat: fsImpl.lstat,
    readdir: fsImpl.readdir,
  });
  const dataInfo = await inspectTargetVolume(
    target.dataDir,
    { ...options, ...ctx, platform: ctx.platform },
    'новый каталог данных',
  );
  const backupInfo = await inspectTargetVolume(
    target.backupDir,
    { ...options, ...ctx, platform: ctx.platform },
    'новый каталог бэкапов',
  );
  await checkTargetSpace({
    target,
    dataBytes: dataScan.totalBytes,
    backupBytes: backupScan.totalBytes,
    marginBytes,
    options: { ...options, ...ctx, platform: ctx.platform },
    dataInfo,
    backupInfo,
  });

  // 2. Журнал и остановка сервера: только после успешного preflight.
  const previous = {
    settings: loaded.loaded.settings,
    settingsFileExisted: loaded.loaded.exists,
  };
  let journal = createJournal({
    source: sourcePaths,
    target,
    previous,
    wasRunning,
    now,
    steps: [
      {
        step: 'preflight',
        at: isoNow(now),
        ok: true,
        message: 'пути, цели, диск, место и источник проверены',
      },
    ],
  });
  let journalFile = ctx.moveJournalFile;
  try {
    writeJournalFile(journalFile, journal);
  } catch (error) {
    throw error instanceof OpsError
      ? error
      : new OpsError('move_failed', errorMessage(error));
  }

  let stoppedOld = false;
  let switched = false;
  let newServerAttempted = false;
  let errorsBeforeCleanup = null;
  let journalWritable = true;
  let cleanupLockSkipped = false;
  let skipRollback = false;

  const saveJournal = () => {
    if (!journalWritable) return false;
    try {
      journal.updatedAt = isoNow(now);
      writeJournalFile(journalFile, journal);
      return true;
    } catch {
      journalWritable = false;
      return false;
    }
  };

  const rollback = async (originalError) => {
    reportPhase('rollback', {
      code: originalError.code ?? 'move_failed',
      message: errorMessage(originalError),
    });
    const problems = [];
    const originalCode = originalError.code ?? null;
    const originalMessage = errorMessage(originalError);
    let currentServerStopped = true;
    let settingsRestored = true;

    // 1. Остановить новый сервер, если его пытались запустить (или уже
    // переключили настройки): нельзя оставлять два сервера/полусервер.
    if (newServerAttempted) {
      try {
        await server.stopServer();
      } catch (error) {
        currentServerStopped = false;
        problems.push({
          step: 'stop_new',
          message: `не удалось остановить новый сервер: ${errorMessage(error)}`,
          code: errorCode(error),
        });
      }
    }
    // 2. Вернуть desktop.json на прежние пути (если переключение успело
    // произойти). При ошибке записи настроек старые данные всё равно не
    // трогаем.
    if (switched) {
      try {
        restorePreviousSettings({
          settingsFile: ctx.settingsFile,
          platform: ctx.platform,
          previous,
          writeSettings: fsImpl.writeSettings,
        });
        journal.server = { ...journal.server, switchedBack: true };
      } catch (error) {
        settingsRestored = false;
        problems.push({
          step: 'restore_settings',
          message: `не удалось вернуть desktop.json на старые пути: ${errorMessage(error)}`,
          code: errorCode(error),
        });
      }
    }
    // 3. Вернуть старый сервер, если он работал до операции и мы его
    // остановили. Если новый сервер не удалось остановить или desktop.json
    // не вернулся на старые пути, старый не запускаем: иначе сервер поднимется
    // не на том каталоге или рядом с новым сервером.
    let oldServerRestored = false;
    if (wasRunning && stoppedOld) {
      if (!currentServerStopped) {
        problems.push({
          step: 'start_old',
          message:
            'старый сервер не запущен: новый сервер не удалось остановить',
        });
      } else if (!settingsRestored) {
        problems.push({
          step: 'start_old',
          message:
            'старый сервер не запущен: desktop.json не возвращён на старые пути',
        });
      } else {
        try {
          const startedOld = await startAndVerifyServer({
            server,
            expectedDataDir: sourcePaths.dataDir,
            expectedBackupDir: sourcePaths.backupDir,
            expectedVersion,
            platform: ctx.platform,
            label: 'старый каталог данных',
          });
          oldServerRestored = true;
          journal.server = {
            ...journal.server,
            oldServerRestored: true,
            oldServerPort: startedOld.port,
          };
        } catch (error) {
          problems.push({
            step: 'start_old',
            message: `не удалось вернуть старый сервер: ${errorMessage(error)}`,
            code: errorCode(error),
          });
        }
      }
    }
    const ok = problems.length === 0;
    const code = ok ? (originalCode ?? 'move_failed') : 'rollback_failed';
    const message = ok
      ? `${originalMessage}; ${wasRunning && stoppedOld ? 'старый сервер возвращён, ' : ''}desktop.json и старые данные не изменены, новая копия оставлена для диагностики`
      : `не удалось откатить перенос после ошибки «${originalMessage}»: ${problems.map((item) => item.message).join('; ')}`;
    const error = new OpsError(code, message, {
      ...(originalError instanceof OpsError ? originalError.details : {}),
      causeCode: originalCode,
      causeMessage: originalMessage,
      rollback: {
        ok,
        oldServerRestored,
        wasRunning,
        problems,
      },
      leftoverTarget: [target.dataDir, target.backupDir],
      journalFile,
    });
    journal.phase = ok ? 'rolled_back' : 'rollback_failed';
    journal.server = {
      ...journal.server,
      finalState: wasRunning
        ? oldServerRestored
          ? 'running'
          : 'unknown'
        : currentServerStopped
          ? 'stopped'
          : 'unknown',
    };
    journal.error = {
      code: originalCode ?? 'move_failed',
      message: originalMessage,
      rollbackOk: ok,
      rollbackProblems: problems,
    };
    journal.cleanup = null;
    appendJournalStep(
      journal,
      ok ? 'rollback' : 'rollback_failed',
      {
        ok,
        message: ok
          ? 'настройки и сервер возвращены, старые данные не тронуты'
          : problems.map((item) => item.message).join('; '),
      },
      now,
    );
    saveJournal();
    reportPhase(ok ? 'rolled_back' : 'rollback_failed', {
      code,
      message: originalMessage,
      ...(ok ? {} : { problems }),
      journalFile,
    });
    return error;
  };

  try {
    // 3. Остановить сервер (если работал).
    if (wasRunning) {
      let stopResult;
      try {
        stopResult = await server.stopServer();
      } catch (error) {
        const code = errorCode(error) ?? 'move_failed';
        journal.phase = 'rolled_back';
        journal.error = {
          code,
          message: `не удалось остановить сервер: ${errorMessage(error)}`,
        };
        appendJournalStep(
          journal,
          'stop',
          {
            ok: false,
            message: errorMessage(error),
          },
          now,
        );
        saveJournal();
        throw new OpsError(
          code,
          `не удалось остановить сервер перед переносом: ${errorMessage(error)}; данные и настройки не тронуты`,
          { causeCode: code, journalFile },
        );
      }
      if (
        stopResult &&
        typeof stopResult === 'object' &&
        typeof stopResult.state === 'string' &&
        stopResult.state !== 'stopped'
      ) {
        const message = `сервер не остановился (state=${stopResult.state}); перенос отменён, данные не тронуты`;
        journal.phase = 'rolled_back';
        journal.error = { code: 'stop_timeout', message };
        appendJournalStep(journal, 'stop', { ok: false, message }, now);
        saveJournal();
        throw new OpsError('stop_timeout', message, { journalFile });
      }
      stoppedOld = true;
      appendJournalStep(journal, 'stop', { ok: true }, now);
      saveJournal();
    }

    // 4. После остановки живой lock в источнике означает чужой/незавершённый
    // процесс: копировать и тем более удалять такой каталог нельзя.
    let lockAfterStop = null;
    try {
      lockAfterStop = fsImpl.readLock(sourcePaths.dataDir);
    } catch {
      lockAfterStop = null;
    }
    if (lockAfterStop?.alive && lockAfterStop.holder) {
      const message = `старый каталог данных занят живым процессом (PID ${lockAfterStop.holder.pid}): ${sourcePaths.dataDir}; перенос отменён`;
      journal.phase = 'rolled_back';
      journal.error = { code: 'data_dir_busy', message };
      appendJournalStep(journal, 'lock_check', { ok: false, message }, now);
      saveJournal();
      // Старый каталог всё ещё занят живым процессом: поднимать старый
      // сервер поверх него нельзя, поэтому откат не запускаем.
      skipRollback = true;
      throw new OpsError('data_dir_busy', message, {
        path: sourcePaths.dataDir,
        pid: lockAfterStop.holder.pid,
        journalFile,
      });
    }

    // 5. Обязательный пре-бэкап в текущий backupDir: без проверенного архива
    // перенос не стартует.
    journal.phase = 'backup';
    reportPhase('backup', {
      dataDir: sourcePaths.dataDir,
      backupDir: sourcePaths.backupDir,
    });
    appendJournalStep(
      journal,
      'backup',
      { ok: true, message: 'создаю пре-бэкап' },
      now,
    );
    saveJournal();
    const backupOptions = options.backup ?? {};
    let preBackup;
    try {
      preBackup = await createBackup({
        appDir: backupOptions.appDir ?? ctx.appDir,
        dataDir: sourcePaths.dataDir,
        backupDir: sourcePaths.backupDir,
        platform: ctx.platform,
        env: ctx.env,
        ...backupOptions,
      });
    } catch (error) {
      const wrapped =
        error instanceof OpsError && error.code === 'backup_failed'
          ? error
          : new OpsError(
              'backup_failed',
              `пре-бэкап не создан: ${errorMessage(error)}; перенос отменён`,
              { causeCode: errorCode(error) },
            );
      errorsBeforeCleanup = wrapped;
      throw wrapped;
    }
    const preBackupName = path.basename(preBackup.path);
    const preBackupInTarget = path.join(target.backupDir, preBackupName);
    if (!isPathInside(sourcePaths.backupDir, preBackup.path, ctx.platform)) {
      errorsBeforeCleanup = new OpsError(
        'backup_failed',
        `пре-бэкап создан вне текущего каталога бэкапов: ${preBackup.path}`,
        { backupDir: sourcePaths.backupDir, archivePath: preBackup.path },
      );
      throw errorsBeforeCleanup;
    }
    journal.backup = {
      sourcePath: preBackup.path,
      targetPath: preBackupInTarget,
      sha256: preBackup.sha256,
      entries: preBackup.entries,
      bytes: preBackup.bytes,
      sidecarPath: preBackup.sidecarPath,
    };
    appendJournalStep(
      journal,
      'backup_verified',
      {
        ok: true,
        message: `пре-бэкап проверен: ${preBackupName}`,
      },
      now,
    );
    journal.updatedAt = isoNow(now);
    if (!saveJournal()) {
      throw new OpsError(
        'move_failed',
        'не удалось записать журнал переноса после пре-бэкапа; перенос отменён',
        { journalFile },
      );
    }

    // 6. Повторная проверка целей и места с учётом размера пре-бэкапа:
    // за время бэкапа цель могли занять, а свободное место измениться.
    describeBlockedTarget(target.dataDir, 'новый каталог данных', {
      lstat: fsImpl.lstat,
      readdir: fsImpl.readdir,
    });
    describeBlockedTarget(target.backupDir, 'новый каталог бэкапов', {
      lstat: fsImpl.lstat,
      readdir: fsImpl.readdir,
    });
    let dataScanNow;
    let backupScanNow;
    try {
      dataScanNow = scanTree(sourcePaths.dataDir, {
        hash: false,
        lstat: fsImpl.lstat,
        readdir: fsImpl.readdir,
        readErrorCode: 'copy_failed',
      });
      backupScanNow = scanTree(sourcePaths.backupDir, {
        hash: false,
        lstat: fsImpl.lstat,
        readdir: fsImpl.readdir,
        readErrorCode: 'copy_failed',
      });
    } catch (error) {
      errorsBeforeCleanup = raiseCopyOrUnsupported(
        error,
        'не удалось перечитать источник',
      );
      throw errorsBeforeCleanup;
    }
    await checkTargetSpace({
      target,
      dataBytes: dataScanNow.totalBytes,
      backupBytes: backupScanNow.totalBytes,
      marginBytes,
      options: { ...options, ...ctx, platform: ctx.platform },
      dataInfo,
      backupInfo,
    });

    // 7. Копирование: data-dir → targetDataDir, backup-dir → targetBackupDir.
    journal.phase = 'copying';
    reportPhase('copying', {
      source: sourcePaths,
      target,
    });
    appendJournalStep(
      journal,
      'copy',
      { ok: true, message: 'копирую данные и бэкапы' },
      now,
    );
    saveJournal();
    let dataManifest;
    let backupManifest;
    try {
      dataManifest = toManifest(
        scanTree(sourcePaths.dataDir, {
          hash: true,
          hashFile: fsImpl.hashFile,
          lstat: fsImpl.lstat,
          readdir: fsImpl.readdir,
          readErrorCode: 'copy_failed',
        }),
      );
      backupManifest = toManifest(
        scanTree(sourcePaths.backupDir, {
          hash: true,
          allowMissing: true,
          hashFile: fsImpl.hashFile,
          lstat: fsImpl.lstat,
          readdir: fsImpl.readdir,
          readErrorCode: 'copy_failed',
        }),
      );
    } catch (error) {
      errorsBeforeCleanup = raiseCopyOrUnsupported(
        error,
        'не удалось прочитать источник для копирования',
      );
      throw errorsBeforeCleanup;
    }
    try {
      copyScan({
        scan: scanTree(sourcePaths.dataDir, {
          hash: false,
          lstat: fsImpl.lstat,
          readdir: fsImpl.readdir,
          readErrorCode: 'copy_failed',
        }),
        targetRoot: target.dataDir,
        copyFile: options.copyFile,
        makeDir: options.mkdir ?? mkdirSync,
        chmod: options.chmod ?? chmodSync,
        lstat: fsImpl.lstat,
      });
      appendJournalStep(journal, 'copy_data', { ok: true }, now);
      saveJournal();
      copyScan({
        scan: scanTree(sourcePaths.backupDir, {
          hash: false,
          allowMissing: true,
          lstat: fsImpl.lstat,
          readdir: fsImpl.readdir,
          readErrorCode: 'copy_failed',
        }),
        targetRoot: target.backupDir,
        copyFile: options.copyFile,
        makeDir: options.mkdir ?? mkdirSync,
        chmod: options.chmod ?? chmodSync,
        lstat: fsImpl.lstat,
      });
      appendJournalStep(journal, 'copy_backup', { ok: true }, now);
      saveJournal();
    } catch (error) {
      errorsBeforeCleanup = raiseCopyOrUnsupported(
        error,
        `не удалось скопировать данные в ${target.dataDir}`,
      );
      throw errorsBeforeCleanup;
    }

    // 8. Сверка манифеста: пути, размеры, SHA-256 файлов, каталоги. Любое
    // расхождение — отмена до переключения, старые данные не трогаем.
    journal.phase = 'verifying';
    reportPhase('verifying', { target, manifest: true });
    journal.manifest = { data: dataManifest, backup: backupManifest };
    appendJournalStep(journal, 'verify_start', { ok: true }, now);
    saveJournal();
    try {
      assertVerified(dataManifest, target.dataDir, 'новый каталог данных', {
        lstat: fsImpl.lstat,
        readdir: fsImpl.readdir,
        hashFile: fsImpl.hashFile,
      });
      assertVerified(
        backupManifest,
        target.backupDir,
        'новый каталог бэкапов',
        {
          lstat: fsImpl.lstat,
          readdir: fsImpl.readdir,
          hashFile: fsImpl.hashFile,
        },
      );
    } catch (error) {
      errorsBeforeCleanup =
        error instanceof OpsError
          ? error
          : new OpsError(
              'verify_failed',
              `сверка манифеста не удалась: ${errorMessage(error)}`,
            );
      throw errorsBeforeCleanup;
    }
    appendJournalStep(
      journal,
      'verify',
      {
        ok: true,
        message: `манифест совпал: файлов ${dataManifest.fileCount + backupManifest.fileCount}, каталогов ${dataManifest.dirCount + backupManifest.dirCount}`,
      },
      now,
    );

    // 9. Переключение desktop.json: dataDir, backupDir и effective-пути.
    journal.phase = 'switching';
    reportPhase('switching', {
      targetDataDir: target.dataDir,
      targetBackupDir: target.backupDir,
    });
    saveJournal();
    try {
      fsImpl.writeSettings(
        ctx.settingsFile,
        settingsForTarget(loaded.loaded.settings, target),
        { platform: ctx.platform },
      );
      switched = true;
    } catch (error) {
      errorsBeforeCleanup = new OpsError(
        'switch_failed',
        `не удалось переключить desktop.json на новые пути: ${errorMessage(error)}`,
        { causeCode: errorCode(error) },
      );
      throw errorsBeforeCleanup;
    }
    appendJournalStep(
      journal,
      'switch',
      {
        ok: true,
        message: `desktop.json переключён на ${target.dataDir}`,
      },
      now,
    );
    saveJournal();

    // 10. Запуск и health на новом каталоге: running, health 200, версия.
    journal.phase = 'starting';
    reportPhase('starting', {
      targetDataDir: target.dataDir,
      targetBackupDir: target.backupDir,
    });
    saveJournal();
    newServerAttempted = true;
    let healthInfo;
    try {
      healthInfo = await startAndVerifyServer({
        server,
        expectedDataDir: target.dataDir,
        expectedBackupDir: target.backupDir,
        expectedVersion,
        platform: ctx.platform,
        label: 'новый каталог данных',
      });
    } catch (error) {
      // health-ошибка всегда выходит кодом health_failed, первопричина — в деталях.
      errorsBeforeCleanup = new OpsError('health_failed', errorMessage(error), {
        ...(error instanceof OpsError ? error.details : {}),
        causeCode: errorCode(error),
      });
      throw errorsBeforeCleanup;
    }
    journal.health = {
      ok: true,
      state: 'running',
      port: healthInfo.port,
      version: healthInfo.version ?? null,
      healthStatus: healthInfo.healthStatus,
      checkedAt: isoNow(now),
    };
    journal.phase = 'health';
    reportPhase('health', {
      port: healthInfo.port,
      version: healthInfo.version ?? null,
      healthStatus: healthInfo.healthStatus,
    });
    appendJournalStep(
      journal,
      'health',
      {
        ok: true,
        message: `сервер на новом каталоге: running, health ${healthInfo.healthStatus}, версия ${healthInfo.version ?? '?'}`,
      },
      now,
    );
    saveJournal();

    // Если сервер до переноса не работал, проверочный сервер останавливаем:
    // состояние должно вернуться к «остановлен» (health уже подтверждён).
    let finalState = 'running';
    const warnings = [];
    if (wasRunning) {
      finalState = 'running';
    } else {
      try {
        await server.stopServer();
        finalState = 'stopped';
      } catch (error) {
        finalState = 'running';
        warnings.push(
          `не удалось остановить проверочный сервер после health: ${errorMessage(error)}; сервер остаётся запущенным на новом каталоге`,
        );
      }
    }
    journal.server = { ...journal.server, finalState };

    // 11. Удаление старых каталогов: только после health и только здесь.
    // Частичное удаление не откатывает работающий сервер — возвращаем
    // cleanupPending и остатки.
    journal.phase = 'deleting';
    reportPhase('deleting', {
      oldDataDir: sourcePaths.dataDir,
      oldBackupDir: sourcePaths.backupDir,
    });
    appendJournalStep(journal, 'delete_start', { ok: true }, now);
    saveJournal();
    const cleanup = await deleteOldData({
      journal,
      options: {
        platform: ctx.platform,
        env: ctx.env,
        homedir: ctx.homedir,
        appDir: ctx.appDir,
        invocationCwd: ctx.invocationCwd,
      },
      removePath: fsImpl.removePath,
      lstat: fsImpl.lstat,
      readLock: fsImpl.readLock,
    });
    cleanupLockSkipped =
      cleanup.skipped === 'busy' || cleanup.skipped === 'unsafe_path';
    const remaining = cleanup.remaining;
    const cleanupPending = remaining.length > 0;
    const doneAt = isoNow(now);
    journal.cleanup = {
      removed: cleanup.removed,
      remaining,
      errors: cleanup.errors,
      oldServerLock: cleanup.oldServerLock,
      skipped: cleanup.skipped,
    };
    journal.steps.push({
      step: 'delete',
      at: doneAt,
      ok: !cleanupPending,
      ...(cleanupPending
        ? { message: `не удалено: ${remaining.join(', ')}` }
        : {}),
    });
    journal.phase = cleanupPending ? 'cleanup_pending' : 'done';
    journal.updatedAt = doneAt;
    const manifestAtDone = journal.manifest;
    if (!cleanupPending) {
      // Журнал остаётся как след транзакции, но без вечного списка файлов.
      journal.manifestSummary = {
        data: manifestSummary(manifestAtDone?.data),
        backup: manifestSummary(manifestAtDone?.backup),
      };
      journal.manifest = null;
      journal.error = null;
      appendJournalStep(
        journal,
        'done',
        {
          ok: true,
          message: 'старые data-dir и backup-dir удалены',
        },
        now,
      );
    } else {
      const message = cleanup.errors.map((item) => item.message).join('; ');
      journal.error = { code: 'delete_failed', message };
      appendJournalStep(
        journal,
        'cleanup_pending',
        { ok: false, message },
        now,
      );
    }
    saveJournal();
    if (cleanupPending) {
      reportPhase('cleanup_pending', {
        cleanupPending: true,
        remainingOldPaths: remaining,
        journalFile,
      });
    } else {
      reportPhase('done', {
        dataDir: target.dataDir,
        backupDir: target.backupDir,
        preBackupPath: preBackupInTarget,
        journalFile,
      });
    }

    const preBackupTargetPath = preBackupInTarget;
    return {
      dataDir: target.dataDir,
      backupDir: target.backupDir,
      effectiveDataDir: target.dataDir,
      effectiveBackupDir: target.backupDir,
      previousDataDir: sourcePaths.dataDir,
      previousBackupDir: sourcePaths.backupDir,
      restarted: finalState === 'running',
      state: finalState,
      cleanupPending,
      remainingOldPaths: remaining,
      preBackupPath: preBackupTargetPath,
      preBackupSourcePath: preBackup.path,
      preBackupSha256: preBackup.sha256,
      manifestSummary: {
        data: manifestSummary(dataManifest),
        backup: manifestSummary(backupManifest),
      },
      journalFile,
      warnings,
      ...(cleanup.errors.length > 0 ? { cleanupErrors: cleanup.errors } : {}),
      ...(cleanupLockSkipped && cleanup.oldServerLock
        ? { oldServerLock: cleanup.oldServerLock }
        : {}),
    };
  } catch (error) {
    const original =
      error instanceof OpsError
        ? error
        : new OpsError(errorCode(error) ?? 'move_failed', errorMessage(error), {
            causeCode: errorCode(error),
          });
    // Ошибки до остановки сервера (preflight/journal/stop) откатывать нечего:
    // старые данные и настройки не тронуты.
    if (!journal) throw original;
    appendJournalStep(
      journal,
      'failed',
      { ok: false, message: original.message },
      now,
    );
    if (skipRollback || (!stoppedOld && !switched && !newServerAttempted)) {
      journal.phase = 'rolled_back';
      journal.error = { code: original.code, message: original.message };
      appendJournalStep(
        journal,
        'aborted',
        { ok: false, message: original.message },
        now,
      );
      saveJournal();
      reportPhase('rolled_back', {
        code: original.code,
        message: original.message,
        journalFile,
      });
      throw new OpsError(original.code, original.message, {
        ...original.details,
        journalFile,
      });
    }
    const rolledBack = await rollback(original);
    throw rolledBack;
  }
}

// ── восстановление после обрыва ─────────────────────────────────────────────

/**
 * @param {Partial<RecoveryResult>} [extra]
 * @returns {RecoveryResult}
 */
function emptyRecoveryResult(extra = {}) {
  return {
    action: 'none',
    changedJournal: false,
    journalFile: null,
    active: null,
    activeDataDir: null,
    activeBackupDir: null,
    error: null,
    restoredOld: false,
    switchedToNew: false,
    settingsChanged: false,
    cleanupPending: false,
    remainingOldPaths: [],
    targetLeft: [],
    targetIntact: null,
    oldIntact: null,
    wasRunning: false,
    ...extra,
  };
}

function activeKind(active, journal, platform) {
  const dataKind = samePath(active.dataDir, journal.target.dataDir, platform)
    ? 'new'
    : samePath(active.dataDir, journal.source.dataDir, platform)
      ? 'old'
      : 'other';
  const backupKind = samePath(
    active.backupDir,
    journal.target.backupDir,
    platform,
  )
    ? 'new'
    : samePath(active.backupDir, journal.source.backupDir, platform)
      ? 'old'
      : 'other';
  return { dataKind, backupKind };
}

function describeRecoveryActive(active, kind) {
  return {
    dataDir: active.dataDir,
    backupDir: active.backupDir,
    kind:
      kind.dataKind === 'new' || kind.backupKind === 'new'
        ? 'new'
        : kind.dataKind === 'old' && kind.backupKind === 'old'
          ? 'old'
          : 'other',
    dataKind: kind.dataKind,
    backupKind: kind.backupKind,
  };
}

/**
 * Завершить или откатить прерванный перенос по `data-move.json` и
 * `desktop.json`. Вызывается агентом на старте (и может вызываться повторно
 * для повторной попытки удаления старого). Сервером не управляет: работает
 * до запуска сервера; при `wasRunning: true` в результате агент сам решает,
 * поднимать ли сервер после recovery.
 *
 * Правила:
 *   • активны старые пути, переключения не было → `rolled_back`: старые
 *     данные остаются, новые копии не удаляются (диагностика);
 *   • активны новые пути, данные целы → удаление старого добивается
 *     (`completed` или `cleanup_pending`);
 *   • активны новые пути, новые данные битые, старые целы → настройки
 *     возвращаются на старые пути (`rolled_back`);
 *   • живой `.instance.lock` в старом data-dir → старые каталоги не
 *     удаляются (`cleanup_pending`, `oldServerLock`);
 *   • оба каталога битые/недоступные → `rollback_failed` (OpsError).
 *
 * `action`: `none` (журнала нет/нечего делать/уже done), `rolled_back`,
 * `completed`, `cleanup_pending`; `journalCorrupt: true` — журнал битый, не
 * трогаем ничего.
 * @param {object} [options]
 * @returns {Promise<RecoveryResult>}
 */
export async function recoverInterruptedMove(options = {}) {
  const ctx = resolveContext(options);
  const now = options.now ?? (() => new Date());
  const lstat = options.lstat ?? lstatSync;
  const readdir = options.readdir ?? readdirSync;
  const hashFile = options.sha256File ?? sha256File;
  const removePath = options.removePath ?? defaultRemovePath;
  const readLock = options.readLock ?? readInstanceLock;
  const writeSettings = options.writeSettings ?? writeDesktopSettings;
  const readSettings = options.readSettings ?? readDesktopSettings;

  const journalFile = ctx.moveJournalFile;
  const parsed = readJournal(journalFile);
  if (parsed.missing) {
    return emptyRecoveryResult({ journalFile, reason: 'no_journal' });
  }
  if (parsed.corrupt) {
    const message = `журнал переноса ${journalFile} повреждён (${parsed.reason}); перенос не восстанавливается автоматически, данные не изменены`;
    return emptyRecoveryResult({
      journalFile,
      journalCorrupt: true,
      reason: parsed.reason,
      message,
      error: { code: 'move_failed', message },
    });
  }
  const journal = parsed.journal;

  const loaded = readSettings({
    file: ctx.settingsFile,
    platform: ctx.platform,
    env: ctx.env,
    homedir: ctx.homedir,
  });
  const settings = loaded.settings;
  let active;
  try {
    const effective = computeEffectivePaths({
      settings,
      platform: ctx.platform,
      env: ctx.env,
      homedir: ctx.homedir,
      appDir: ctx.appDir,
      invocationCwd: ctx.invocationCwd,
    });
    active = { dataDir: effective.dataDir, backupDir: effective.backupDir };
  } catch (error) {
    // desktop.json может быть валиден как файл, но не проходить проверку
    // путей (например, ручная правка); для recovery берём снимок effective.
    const snapshotData = settings.effectiveDataDir || settings.dataDir;
    const snapshotBackup = settings.effectiveBackupDir || settings.backupDir;
    if (
      typeof snapshotData === 'string' &&
      snapshotData !== '' &&
      typeof snapshotBackup === 'string' &&
      snapshotBackup !== ''
    ) {
      active = { dataDir: snapshotData, backupDir: snapshotBackup };
    } else {
      throw new OpsError(
        'rollback_failed',
        `не удалось определить активные пути для восстановления переноса: ${errorMessage(error)}`,
        { journalFile },
      );
    }
  }
  const activeDataDir = active.dataDir;
  const activeBackupDir = active.backupDir;
  const kind = activeKind(active, journal, ctx.platform);
  const phase = journal.phase;
  const healthOk = journal.health?.ok === true;
  const wasRunning = journal.server?.wasRunning === true;

  const targetIntactInfo = verifyTargetAgainstJournal(journal, {
    healthOk,
    phase,
    lstat,
    readdir,
    hashFile,
  });
  const oldIntactInfo = verifyOldAgainstJournal(journal, {
    phase,
    lstat,
    readdir,
    hashFile,
  });
  const targetIntact = targetIntactInfo.ok;
  const oldIntact = oldIntactInfo.ok;
  const targetDirsPresent = targetIntactInfo.targetDirsPresent;
  const deletingStarted = ['deleting', 'cleanup_pending', 'done'].includes(
    phase,
  );
  const rolledBackPhase =
    phase === 'rolled_back' || phase === 'rollback_failed';
  const activeDesc = describeRecoveryActive(active, kind);
  const baseResult = {
    journalFile,
    active: activeDesc,
    activeDataDir,
    activeBackupDir,
    targetIntact,
    oldIntact,
    wasRunning,
    targetLeft: [journal.target.dataDir, journal.target.backupDir],
  };

  const writeJournal = (nextPhase, stepName, message, { error } = {}) => {
    const at = isoNow(now);
    journal.phase = nextPhase;
    journal.updatedAt = at;
    journal.steps = Array.isArray(journal.steps) ? journal.steps : [];
    journal.steps.push({
      step: stepName,
      at,
      ok: nextPhase !== 'rollback_failed' && nextPhase !== 'cleanup_pending',
      ...(message ? { message } : {}),
    });
    if (error) journal.error = error;
    try {
      writeJournalFile(journalFile, journal);
      return true;
    } catch {
      return false;
    }
  };

  // Полностью завершённый перенос: старые пути уже не активны, проверять
  // и удалять нечего. Единственное исключение — desktop.json вручную
  // вернули на старые пути; тогда ниже попробуем восстановить согласованность.
  const activeIsTarget = kind.dataKind === 'new' && kind.backupKind === 'new';
  if (phase === 'done' && activeIsTarget && targetDirsPresent) {
    return emptyRecoveryResult({
      ...baseResult,
      action: 'none',
      reason: 'already_done',
      targetLeft: [],
    });
  }

  // Выбор итогового состояния: true — новые пути, false — старые.
  let wantNew;
  if (rolledBackPhase) {
    // Решение об откате уже принято: завершаем его, если старые данные целы;
    // если старых уже нет, а новые целы — доводим перенос.
    if (oldIntact) {
      wantNew = false;
    } else if (targetIntact) {
      wantNew = true;
    } else {
      wantNew = false;
    }
  } else if (kind.dataKind === 'new') {
    wantNew = targetIntact;
  } else if (kind.dataKind === 'old') {
    if (deletingStarted) {
      wantNew = targetIntact || !oldIntact;
    } else {
      wantNew = !oldIntact && targetIntact;
    }
  } else if (targetIntact && (deletingStarted || !oldIntact)) {
    wantNew = true;
  } else if (oldIntact) {
    wantNew = false;
  } else if (targetIntact) {
    wantNew = true;
  } else {
    wantNew = false;
  }
  if (wantNew && !targetIntact) wantNew = false;
  if (!wantNew && !oldIntact && !(rolledBackPhase && targetIntact)) {
    if (targetIntact) {
      wantNew = true;
    } else {
      // Ни старые, ни новые данные не подтверждены: не выбираем наугад.
      const message =
        `не удалось восстановить перенос: старые данные (${journal.source.dataDir}) ` +
        `и новая копия (${journal.target.dataDir}) не прошли проверку ` +
        `(${oldIntactInfo.reason ?? 'старые неполны'}; ${targetIntactInfo.reason ?? 'новая копия неполна'}); ` +
        'требуется ручное вмешательство, данные не изменялись';
      writeJournal('rollback_failed', 'recover:rollback_failed', message, {
        error: { code: 'rollback_failed', message },
      });
      throw new OpsError('rollback_failed', message, {
        journalFile,
        oldIntact,
        targetIntact,
        oldReason: oldIntactInfo.reason ?? null,
        targetReason: targetIntactInfo.reason ?? null,
        source: journal.source,
        target: journal.target,
      });
    }
  }

  if (wantNew) {
    // Настройки на новые пути (если desktop.json смотрит на старые/другие).
    let settingsChanged = false;
    let settingsError = null;
    if (!activeIsTarget) {
      try {
        writeSettings(
          ctx.settingsFile,
          settingsForTarget(settings, journal.target),
          { platform: ctx.platform },
        );
        settingsChanged = true;
      } catch (error) {
        settingsError = error;
      }
    }
    if (settingsError) {
      const message =
        `не удалось переключить desktop.json на новые пути (${journal.target.dataDir}) ` +
        `при восстановлении переноса: ${errorMessage(settingsError)}`;
      writeJournal('rollback_failed', 'recover:switch_failed', message, {
        error: { code: 'rollback_failed', message },
      });
      throw new OpsError('rollback_failed', message, {
        journalFile,
        causeCode: errorCode(settingsError),
        source: journal.source,
        target: journal.target,
      });
    }
    const cleanup = await deleteOldData({
      journal,
      options: {
        platform: ctx.platform,
        env: ctx.env,
        homedir: ctx.homedir,
        appDir: ctx.appDir,
        invocationCwd: ctx.invocationCwd,
      },
      removePath,
      lstat,
      readLock,
    });
    const remaining = cleanup.remaining;
    const cleanupPending = remaining.length > 0;
    journal.cleanup = {
      removed: cleanup.removed,
      remaining,
      errors: cleanup.errors,
      oldServerLock: cleanup.oldServerLock,
      skipped: cleanup.skipped,
    };
    journal.server = {
      ...journal.server,
      finalState: wasRunning ? 'running' : (journal.server?.finalState ?? null),
    };
    let journalWritten = true;
    if (cleanupPending) {
      journal.error = {
        code: 'delete_failed',
        message: cleanup.errors.map((item) => item.message).join('; '),
      };
      journalWritten = writeJournal(
        'cleanup_pending',
        'recover:cleanup_pending',
        `старые каталоги удалены не полностью: ${remaining.join(', ')}`,
      );
    } else {
      journal.manifestSummary = {
        data:
          manifestSummary(journal.manifest?.data) ??
          journal.manifestSummary?.data ??
          null,
        backup:
          manifestSummary(journal.manifest?.backup) ??
          journal.manifestSummary?.backup ??
          null,
      };
      journal.manifest = null;
      journal.error = null;
      journalWritten = writeJournal(
        'done',
        'recover:completed',
        'новая копия активна и проверена; старые каталоги удалены',
      );
    }
    return {
      ...emptyRecoveryResult({
        ...baseResult,
        action: cleanupPending ? 'cleanup_pending' : 'completed',
        changedJournal: journalWritten,
        switchedToNew: true,
        settingsChanged,
        cleanupPending,
        remainingOldPaths: remaining,
        // Итоговые активные пути: агент после recovery поднимает сервер на них.
        activeDataDir: journal.target.dataDir,
        activeBackupDir: journal.target.backupDir,
        active: {
          dataDir: journal.target.dataDir,
          backupDir: journal.target.backupDir,
          kind: 'new',
          dataKind: 'new',
          backupKind: 'new',
        },
        error: cleanupPending
          ? {
              code: 'delete_failed',
              message: cleanup.errors.map((item) => item.message).join('; '),
            }
          : null,
        ...(cleanup.errors.length > 0 ? { cleanupErrors: cleanup.errors } : {}),
        ...(cleanup.oldServerLock
          ? { oldServerLock: cleanup.oldServerLock }
          : {}),
      }),
      targetLeft: [],
    };
  }

  // wantNew === false: вернуть/оставить старые пути, новые копии не удаляем.
  let settingsChanged = false;
  let settingsError = null;
  const activeIsSource = kind.dataKind === 'old' && kind.backupKind === 'old';
  if (!activeIsSource) {
    try {
      restorePreviousSettings({
        settingsFile: ctx.settingsFile,
        platform: ctx.platform,
        previous: journal.previous,
        writeSettings,
      });
      settingsChanged = true;
    } catch (error) {
      settingsError = error;
    }
  }
  if (settingsError) {
    const message =
      `не удалось вернуть desktop.json на старые пути (${journal.source.dataDir}) ` +
      `при восстановлении переноса: ${errorMessage(settingsError)}`;
    writeJournal('rollback_failed', 'recover:restore_failed', message, {
      error: { code: 'rollback_failed', message },
    });
    throw new OpsError('rollback_failed', message, {
      journalFile,
      causeCode: errorCode(settingsError),
      source: journal.source,
      target: journal.target,
    });
  }
  const alreadyRolledBack = phase === 'rolled_back' && !settingsChanged;
  let journalWritten = true;
  if (!alreadyRolledBack) {
    journalWritten = writeJournal(
      'rolled_back',
      'recover:rolled_back',
      'активны старые пути; новые копии оставлены для диагностики',
      { error: journal.error ?? null },
    );
  }
  return emptyRecoveryResult({
    ...baseResult,
    action: 'rolled_back',
    changedJournal: journalWritten && !alreadyRolledBack,
    restoredOld: true,
    settingsChanged,
    cleanupPending: false,
    remainingOldPaths: [],
    targetLeft: [journal.target.dataDir, journal.target.backupDir],
    // Итоговые активные пути — старые: новые копии остались только на диске.
    activeDataDir: journal.source.dataDir,
    activeBackupDir: journal.source.backupDir,
    active: {
      dataDir: journal.source.dataDir,
      backupDir: journal.source.backupDir,
      kind: 'old',
      dataKind: 'old',
      backupKind: 'old',
    },
  });
}
