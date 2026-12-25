/**
 * ─── LANDMARK: DESKTOP UNINSTALL ────────────────────────────────────────────
 * Node-помощник `dcs-tray.exe --uninstall-data` (этап 10): инспекция целей
 * удаления, финальный бэкап и безопасное удаление data-dir/backup-dir.
 *
 * Запускается из распакованного комплекта как
 * `runtime\node.exe <appDir>\desktop-uninstall.mjs ...`; импортирует только
 * `node:*`, `./desktop-ops.mjs`, `./desktop-settings.mjs` и `./launcher.mjs`,
 * лежащие рядом (в архиве — в корне). stdout — ровно одна JSON-строка, код
 * выхода 0/1; интерактива и запросов к серверу нет.
 *
 * Режимы:
 *   • `--inspect --app-dir DIR [--settings FILE]` — только чтение: цели,
 *     `exists`/`bytes`, флаги `hasData`/`hasBackups`;
 *   • `--app-dir DIR [--settings FILE] --delete-data --delete-backups
 *     [--final-backup-dir DIR]` — финальный бэкап (до удаления), затем
 *     удаление выбранных целей. Без delete-флагов CLI работает как inspect и
 *     ничего не удаляет.
 *
 * Цели: effective dataDir/backupDir из `desktop.json` (или дефолты
 * `resolveDataDir`/`resolveBackupDir` при отсутствии файла) плюс portable
 * `appDir/data`, если он существует и не совпал с effective dataDir.
 * `appDir/backups` отдельным кандидатом не добавляется (только если
 * effective backupDir уже указывает туда).
 *
 * Безопасность удаления:
 *   • удаляются только пути из effective-целей и portable `appDir/data`;
 *   • путь абсолютный, не UNC, не корень/системный/Program Files/Windows/
 *     ProgramData/домашний каталог, не Desktop/OneDrive/«Рабочий стол»,
 *     не `appDir` и не предок `appDir`; внутри `appDir` разрешён только
 *     portable `appDir/data`;
 *   • data- и backup-цели не пересекаются между собой (и внутри списков);
 *   • существующая цель обязана быть настоящим каталогом (не файл и не
 *     символическая ссылка) — иначе `invalid_path` до любого удаления;
 *   • `.before-restore-*` и прочие соседи целей не удаляются: удаляется
 *     ровно целевой каталог, а не его родитель; portable `appDir/backups`
 *     и остальное содержимое `appDir` не трогаются;
 *   • при любой ошибке валидации/финального бэкапа не удаляется ничего;
 *     частичное удаление возвращает `delete_failed` с `details` (что
 *     удалено, что осталось, ошибки).
 *
 * Финальный бэкап: `--final-backup-dir DIR` — абсолютный, не UNC, не
 * корень/системный, не внутри/равно `appDir`, не внутри/равно любому
 * data-каталогу, не внутри/равно удаляемым backup-каталогам (при
 * `--delete-backups`). OneDrive/Desktop/Documents разрешены: папку выбрал
 * пользователь. Архив создаётся для каждого существующего data-каталога
 * (обычно одного) через `createBackup` (sidecar + SHA-256 + `tar -tzf`);
 * `finalBackups` — полный список, `finalBackup` — основной (effective, если
 * существует, иначе portable/единственный), при нескольких архивах —
 * предупреждение в `warnings`. Ротация в пользовательской папке отключена
 * (`--keep` огромный): чужие/старые архивы в выбранном каталоге не
 * удаляются.
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createBackup, OpsError } from './desktop-ops.mjs';
import {
  defaultDesktopSettings,
  normalizeDesktopSettings,
  resolveDesktopPaths,
} from './desktop-settings.mjs';
import { isPathInside, resolveDataDir } from './launcher.mjs';

export { OpsError };

const POSIX_FORBIDDEN =
  '/ /bin /boot /dev /etc /home /lib /lib64 /lost+found /media /mnt /opt /proc /root /run /sbin /srv /sys /tmp /usr /var'.split(
    ' ',
  );
const POSIX_TREES =
  '/bin /boot /dev /etc /lib /proc /run /sbin /sys /usr'.split(' ');
const SYNC_SEGMENT = /^(OneDrive( - .*)?|Desktop|Рабочий стол)$/i;
const RETENTION_UNLIMITED = Number.MAX_SAFE_INTEGER;

function platformPath(platform) {
  return platform === 'win32' ? path.win32 : path.posix;
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function errorCode(error) {
  return error && typeof error === 'object' && typeof error.code === 'string'
    ? error.code
    : null;
}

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

function pathsOverlap(left, right, platform) {
  return (
    samePath(left, right, platform) ||
    isPathInside(left, right, platform) ||
    isPathInside(right, left, platform)
  );
}

function isUncPath(value) {
  return /^[\\/]{2}/.test(value);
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

function invalidPath(message, details = {}) {
  return new OpsError('invalid_path', message, details);
}

function badRequest(message, details = {}) {
  return new OpsError('bad_request', message, details);
}

// ── проверки путей ──────────────────────────────────────────────────────────

/**
 * Корень/системный/Program Files/Windows/ProgramData/домашний каталог.
 * `allowHome=false` — для финального бэкапа (Documents/Desktop внутри home
 * разрешены, сам домашний каталог — нет как системный ориентир).
 */
function staticPathReason(target, { platform, env, homedir, allowHome }) {
  const p = platformPath(platform);
  if (platform === 'win32') {
    const root = p.parse(target).root;
    if (root && samePath(target, root, platform)) return 'корень диска';
    const drive = (env.SystemDrive || 'C:').replace(/[\\/]+$/, '') || 'C:';
    const trees = [
      env.SystemRoot || env.WINDIR || `${drive}\\Windows`,
      env.ProgramFiles || `${drive}\\Program Files`,
      env['ProgramFiles(x86)'] || `${drive}\\Program Files (x86)`,
      env.ProgramData || `${drive}\\ProgramData`,
      `${drive}\\Recovery`,
      `${drive}\\$Recycle.Bin`,
    ];
    if (trees.some((tree) => tree && isPathInside(tree, target, platform))) {
      return 'системный каталог';
    }
    if (samePath(target, `${drive}\\Users`, platform))
      return 'системный каталог';
    if (allowHome !== false && homedir && samePath(target, homedir, platform)) {
      return 'домашний каталог';
    }
    return null;
  }
  if (target === '/') return 'корень файловой системы';
  if (POSIX_FORBIDDEN.includes(target)) return 'системный каталог';
  if (POSIX_TREES.some((tree) => isPathInside(tree, target, platform))) {
    return 'системный каталог';
  }
  if (allowHome !== false && homedir && samePath(target, homedir, platform)) {
    return 'домашний каталог';
  }
  return null;
}

/** Desktop/OneDrive: синхронизация или рабочий стол — не место для удаления. */
function syncPathReason(target, { platform, env, homedir }) {
  const p = platformPath(platform);
  const segments = target.split(/[\\/]+/).filter(Boolean);
  if (segments.some((segment) => SYNC_SEGMENT.test(segment))) {
    return 'синхронизируемый OneDrive или Desktop';
  }
  const oneDriveRoots = [
    env.OneDrive,
    env.OneDriveConsumer,
    env.OneDriveCommercial,
  ].filter((root) => typeof root === 'string' && root.trim() !== '');
  if (oneDriveRoots.some((root) => isPathInside(root, target, platform))) {
    return 'синхронизируемый OneDrive';
  }
  if (homedir) {
    for (const name of ['OneDrive', 'Desktop', 'Рабочий стол']) {
      if (isPathInside(p.join(homedir, name), target, platform)) {
        return 'синхронизируемый OneDrive или Desktop';
      }
    }
  }
  return null;
}

function resolveAppDir(appDir, platform, invocationCwd) {
  if (typeof appDir !== 'string' || appDir.trim() === '') {
    throw badRequest('не передан --app-dir DIR');
  }
  const p = platformPath(platform);
  if (isUncPath(appDir)) {
    throw invalidPath(`UNC-путь app-dir не поддерживается: ${appDir}`);
  }
  return p.resolve(invocationCwd, appDir.trim());
}

/**
 * Проверить один каталог, который собираются удалить (без обращения к ФС):
 * абсолютный, не UNC, не корень/системный/домашний/Desktop/OneDrive, не
 * `appDir` и не его предок; внутри `appDir` допустим только portable
 * `appDir/data`. Возвращает нормализованный абсолютный путь либо бросает
 * `invalid_path`.
 */
/**
 * @param {string} target
 * @param {{appDir?: string, platform?: NodeJS.Platform, env?: Record<string, string | undefined>, homedir?: string, invocationCwd?: string}} [options]
 * @returns {string}
 */
export function validateUninstallTarget(
  target,
  {
    appDir,
    platform = process.platform,
    env = process.env,
    homedir = os.homedir(),
    invocationCwd = process.cwd(),
  } = {},
) {
  const p = platformPath(platform);
  const resolvedApp = resolveAppDir(appDir, platform, invocationCwd);
  if (typeof target !== 'string' || target.trim() === '') {
    throw invalidPath('путь удаления не задан');
  }
  if (isUncPath(target)) {
    throw invalidPath(`UNC/сетевой путь не удаляется: ${target}`, {
      path: target,
    });
  }
  if (!p.isAbsolute(target)) {
    throw invalidPath(`путь удаления должен быть абсолютным: ${target}`, {
      path: target,
    });
  }
  const resolved = p.resolve(target);
  const staticReason = staticPathReason(resolved, {
    platform,
    env,
    homedir,
    allowHome: true,
  });
  if (staticReason) {
    throw invalidPath(
      `${staticReason}: путь удаления недопустим — ${resolved}`,
      {
        path: resolved,
        reason: staticReason,
      },
    );
  }
  const portableDataDir = p.join(resolvedApp, 'data');
  const isPortable = samePath(resolved, portableDataDir, platform);
  if (!isPortable) {
    const syncReason = syncPathReason(resolved, { platform, env, homedir });
    if (syncReason) {
      throw invalidPath(
        `${syncReason}: путь удаления недопустим — ${resolved}`,
        {
          path: resolved,
          reason: syncReason,
        },
      );
    }
  }
  if (samePath(resolved, resolvedApp, platform)) {
    throw invalidPath(`нельзя удалить саму папку приложения: ${resolved}`, {
      path: resolved,
    });
  }
  if (isPathInside(resolved, resolvedApp, platform)) {
    throw invalidPath(`путь удаления содержит папку приложения: ${resolved}`, {
      path: resolved,
      appDir: resolvedApp,
    });
  }
  if (isPathInside(resolvedApp, resolved, platform) && !isPortable) {
    throw invalidPath(
      `внутри папки приложения разрешено удалять только portable ${portableDataDir}: ${resolved}`,
      { path: resolved, appDir: resolvedApp },
    );
  }
  if (invocationCwd) {
    const cwd = p.resolve(invocationCwd);
    if (isPathInside(resolved, cwd, platform)) {
      throw invalidPath(`путь удаления содержит рабочий каталог: ${resolved}`, {
        path: resolved,
        invocationCwd: cwd,
      });
    }
  }
  return resolved;
}

/**
 * Проверить каталог финального бэкапа: абсолютный, не UNC, не корень/
 * системный, не внутри/равно `appDir`, не внутри/равно data-каталогам и
 * удаляемым backup-каталогам. OneDrive/Desktop/Documents разрешены.
 * Существующий файл/симлинк на месте каталога — `invalid_path`.
 */
/**
 * @param {string} target
 * @param {{appDir?: string, dataDirs?: string[], deletedBackupDirs?: string[], platform?: NodeJS.Platform, env?: Record<string, string | undefined>, homedir?: string, invocationCwd?: string, lstat?: (file: string) => import('node:fs').Stats}} [options]
 * @returns {string}
 */
export function validateFinalBackupDir(
  target,
  {
    appDir,
    dataDirs = [],
    deletedBackupDirs = [],
    platform = process.platform,
    env = process.env,
    homedir = os.homedir(),
    invocationCwd = process.cwd(),
    lstat = lstatSync,
  } = {},
) {
  const p = platformPath(platform);
  const resolvedApp = appDir
    ? resolveAppDir(appDir, platform, invocationCwd)
    : null;
  if (typeof target !== 'string' || target.trim() === '') {
    throw invalidPath('не передан --final-backup-dir DIR');
  }
  if (isUncPath(target)) {
    throw invalidPath(
      `UNC/сетевой путь финального бэкапа недопустим: ${target}`,
      {
        path: target,
      },
    );
  }
  if (!p.isAbsolute(target)) {
    throw invalidPath(
      `каталог финального бэкапа должен быть абсолютным: ${target}`,
      { path: target },
    );
  }
  const resolved = p.resolve(target);
  const staticReason = staticPathReason(resolved, {
    platform,
    env,
    homedir,
    allowHome: false,
  });
  if (staticReason) {
    throw invalidPath(
      `${staticReason}: каталог финального бэкапа недопустим — ${resolved}`,
      { path: resolved, reason: staticReason },
    );
  }
  if (
    resolvedApp &&
    (samePath(resolved, resolvedApp, platform) ||
      isPathInside(resolvedApp, resolved, platform))
  ) {
    throw invalidPath(
      `финальный бэкап не может находиться внутри папки приложения (её удалит деинсталлятор): ${resolved}`,
      { path: resolved, appDir: resolvedApp },
    );
  }
  for (const dataDir of dataDirs) {
    if (
      typeof dataDir === 'string' &&
      (samePath(resolved, dataDir, platform) ||
        isPathInside(dataDir, resolved, platform))
    ) {
      throw invalidPath(
        `финальный бэкап не может находиться внутри каталога данных: ${resolved}`,
        { path: resolved, dataDir },
      );
    }
  }
  for (const backupDir of deletedBackupDirs) {
    if (
      typeof backupDir === 'string' &&
      (samePath(resolved, backupDir, platform) ||
        isPathInside(backupDir, resolved, platform))
    ) {
      throw invalidPath(
        `финальный бэкап не может находиться внутри удаляемого каталога бэкапов: ${resolved}`,
        { path: resolved, backupDir },
      );
    }
  }
  const stat = lstatOrNull(resolved, lstat);
  if (stat && (stat.isSymbolicLink() || !stat.isDirectory())) {
    throw invalidPath(
      `каталог финального бэкапа уже существует и не является каталогом: ${resolved}`,
      { path: resolved },
    );
  }
  return resolved;
}

function assertTargetsDisjoint({ dataDirs, backupDirs }, platform) {
  for (const data of dataDirs) {
    for (const backup of backupDirs) {
      if (pathsOverlap(data, backup, platform)) {
        throw invalidPath(
          `каталог данных и каталог бэкапов не должны пересекаться: ${data} / ${backup}`,
          { paths: [data, backup] },
        );
      }
    }
  }
  const checkList = (list, label) => {
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        if (pathsOverlap(list[i], list[j], platform)) {
          throw invalidPath(`${label} пересекаются: ${list[i]} / ${list[j]}`, {
            paths: [list[i], list[j]],
          });
        }
      }
    }
  };
  checkList(dataDirs, 'цели данных');
  checkList(backupDirs, 'цели бэкапов');
}

// ── разрешение целей ────────────────────────────────────────────────────────

function resolveOptions(options = {}) {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const homedir = options.homedir ?? os.homedir();
  const invocationCwd = options.invocationCwd ?? process.cwd();
  const p = platformPath(platform);
  const appDir = resolveAppDir(options.appDir, platform, invocationCwd);
  const defaultSettingsFile = resolveDesktopPaths({
    platform,
    env,
    homedir,
  }).settingsFile;
  const settingsFile =
    typeof options.settingsFile === 'string' &&
    options.settingsFile.trim() !== ''
      ? p.resolve(invocationCwd, options.settingsFile.trim())
      : defaultSettingsFile;
  return { platform, env, homedir, invocationCwd, appDir, settingsFile };
}

function readSettingsForUninstall({ settingsFile, platform }) {
  if (!existsSync(settingsFile)) {
    return { exists: false, settings: defaultDesktopSettings() };
  }
  let text;
  try {
    text = readFileSync(settingsFile, 'utf8');
  } catch (error) {
    throw invalidPath(
      `desktop.json не читается (${settingsFile}): ${errorMessage(error)}; удаление отменено`,
      { settingsFile, causeCode: errorCode(error) },
    );
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw invalidPath(
      `desktop.json повреждён (не JSON): ${settingsFile}; удаление отменено, чтобы не тронуть чужие каталоги`,
      { settingsFile },
    );
  }
  try {
    return {
      exists: true,
      settings: normalizeDesktopSettings(raw, { platform }),
    };
  } catch (error) {
    throw invalidPath(
      `desktop.json не прошёл проверку (${settingsFile}): ${errorMessage(error)}; удаление отменено`,
      { settingsFile, causeCode: errorCode(error) },
    );
  }
}

function backupDirForUninstall({
  dataDir,
  settings,
  env,
  platform,
  invocationCwd,
}) {
  const p = platformPath(platform);
  if (
    typeof settings.backupDir === 'string' &&
    settings.backupDir.trim() !== ''
  ) {
    return p.resolve(settings.backupDir.trim());
  }
  const fromEnv =
    typeof env.DCS_BACKUP_DIR === 'string' ? env.DCS_BACKUP_DIR.trim() : '';
  if (fromEnv !== '') {
    return p.resolve(invocationCwd, fromEnv);
  }
  return p.join(p.dirname(dataDir), 'backups');
}

/**
 * Разрешить цели удаления: effective dataDir/backupDir (desktop.json или
 * дефолты) + portable `appDir/data`, если существует и не совпал. Пути не
 * валидируются на безопасность здесь — это делают `inspectUninstall` и
 * `runUninstall`; `--inspect` без desktop.json работает на дефолтах.
 */
export function resolveUninstallTargets(options = {}) {
  const ctx = resolveOptions(options);
  const p = platformPath(ctx.platform);
  const loaded = readSettingsForUninstall(ctx);
  const settings = loaded.settings;
  let dataDir;
  if (typeof settings.dataDir === 'string' && settings.dataDir.trim() !== '') {
    dataDir = p.resolve(settings.dataDir.trim());
  } else {
    dataDir = resolveDataDir({
      platform: ctx.platform,
      env: ctx.env,
      homedir: ctx.homedir,
      appDir: ctx.appDir,
      invocationCwd: ctx.invocationCwd,
    }).dataDir;
  }
  const backupDir = backupDirForUninstall({
    dataDir,
    settings,
    env: ctx.env,
    platform: ctx.platform,
    invocationCwd: ctx.invocationCwd,
  });
  if (isPathInside(dataDir, backupDir, ctx.platform)) {
    throw invalidPath(
      `каталог бэкапов находится внутри каталога данных: ${backupDir} (data: ${dataDir}); удаление отменено`,
      { path: backupDir, dataDir },
    );
  }
  const portableDataDir = p.join(ctx.appDir, 'data');
  const dataDirs = [dataDir];
  if (
    !samePath(portableDataDir, dataDir, ctx.platform) &&
    isRealDirectory(portableDataDir)
  ) {
    dataDirs.push(portableDataDir);
  }
  return {
    ...ctx,
    settingsExisted: loaded.exists,
    settings,
    dataDirs,
    backupDirs: [backupDir],
    portableDataDir,
  };
}

// ── инспекция ───────────────────────────────────────────────────────────────

function isRealDirectory(target, lstat = lstatSync) {
  const stat = lstatOrNull(target, lstat);
  return Boolean(stat && !stat.isSymbolicLink() && stat.isDirectory());
}

function directoryBytes(root, lstat = lstatSync, readdir = readdirSync) {
  let total = 0;
  const stack = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    let names;
    try {
      names = readdir(current);
    } catch {
      if (current === root) return null;
      continue;
    }
    for (const name of names) {
      const child = path.join(current, name);
      let stat;
      try {
        stat = lstat(child);
      } catch {
        continue;
      }
      if (stat.isSymbolicLink()) continue;
      if (stat.isDirectory()) {
        stack.push(child);
      } else if (stat.isFile()) {
        total += stat.size;
      }
    }
  }
  return total;
}

function targetInfo(target, { lstat = lstatSync, readdir = readdirSync } = {}) {
  const stat = lstatOrNull(target, lstat);
  if (!stat) return { path: target, exists: false };
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    return { path: target, exists: true };
  }
  const bytes = directoryBytes(target, lstat, readdir);
  return { path: target, exists: true, ...(bytes === null ? {} : { bytes }) };
}

function validateResolvedTargets(targets) {
  const ctx = {
    appDir: targets.appDir,
    platform: targets.platform,
    env: targets.env,
    homedir: targets.homedir,
    invocationCwd: targets.invocationCwd,
  };
  for (const target of [...targets.dataDirs, ...targets.backupDirs]) {
    validateUninstallTarget(target, ctx);
  }
  assertTargetsDisjoint(targets, targets.platform);
}

/**
 * `--inspect`: ничего не меняет. Возвращает `{ok:true, appDir, dataDirs,
 * backupDirs, hasData, hasBackups}`; `bytes` считается только для настоящих
 * каталогов. Небезопасные цели (root/home/Desktop/app и т.п.) — `invalid_path`,
 * чтобы UI не предлагал удаление, которое всё равно будет отклонено.
 */
export function inspectUninstall(options = {}) {
  const targets = resolveUninstallTargets(options);
  validateResolvedTargets(targets);
  const dataDirs = targets.dataDirs.map((target) => targetInfo(target));
  const backupDirs = targets.backupDirs.map((target) => targetInfo(target));
  return {
    ok: true,
    appDir: targets.appDir,
    dataDirs,
    backupDirs,
    hasData: dataDirs.some((entry) => entry.exists),
    hasBackups: backupDirs.some((entry) => entry.exists),
  };
}

// ── удаление и финальный бэкап ──────────────────────────────────────────────

function defaultRemovePath(target) {
  rmSync(target, {
    recursive: true,
    force: true,
    maxRetries: 3,
    retryDelay: 100,
  });
}

function assertSelectedTargetIsDirectory(target, lstat = lstatSync) {
  const stat = lstatOrNull(target, lstat);
  if (!stat) return false;
  if (stat.isSymbolicLink()) {
    throw invalidPath(
      `цель удаления — символическая ссылка, удаление отменено: ${target}`,
      { path: target },
    );
  }
  if (!stat.isDirectory()) {
    throw invalidPath(
      `цель удаления существует и не является каталогом, удаление отменено: ${target}`,
      { path: target },
    );
  }
  return true;
}

async function removeDirectoryTargets({ targets, removePath, lstat }) {
  const deleted = [];
  const remaining = [];
  const errors = [];
  for (const target of targets) {
    const before = lstatOrNull(target, lstat);
    if (!before) continue;
    let failure = null;
    try {
      await removePath(target);
    } catch (error) {
      failure = error;
    }
    const after = lstatOrNull(target, lstat);
    if (after) {
      remaining.push(target);
      errors.push({
        path: target,
        message: failure
          ? `не удалось удалить ${target}: ${errorMessage(failure)}`
          : `каталог остался после удаления: ${target}`,
        ...(failure ? { causeCode: errorCode(failure) } : {}),
      });
    } else {
      deleted.push(target);
    }
  }
  return { deleted, remaining, errors };
}

function finalBackupPayload(entry) {
  return { path: entry.path, sha256: entry.sha256, entries: entry.entries };
}

async function createFinalBackups({
  dataDirs,
  finalBackupDir,
  ctx,
  createBackupImpl,
  lstat,
}) {
  const existingData = dataDirs.filter((dataDir) =>
    isRealDirectory(dataDir, lstat),
  );
  if (existingData.length === 0) {
    return {
      finalBackups: [],
      warnings: ['данные для финального бэкапа не найдены — архив не создан'],
    };
  }
  try {
    mkdirSync(finalBackupDir, { recursive: true });
  } catch (error) {
    throw new OpsError(
      'backup_failed',
      `не удалось создать каталог финального бэкапа ${finalBackupDir}: ${errorMessage(error)}; данные и бэкапы не удалены`,
      { finalBackupDir, causeCode: errorCode(error) },
    );
  }
  const finalBackups = [];
  for (const dataDir of existingData) {
    let archive;
    try {
      archive = await createBackupImpl({
        appDir: ctx.appDir,
        dataDir,
        backupDir: finalBackupDir,
        platform: ctx.platform,
        env: ctx.env,
        // Финальный архив в пользовательской папке не должен ротировать
        // старые/чужие архивы в ней: храним всё.
        keep: RETENTION_UNLIMITED,
      });
    } catch (error) {
      const exitCode = error?.details?.exitCode;
      throw new OpsError(
        'backup_failed',
        `финальный бэкап каталога ${dataDir} не создан: ${errorMessage(error)}; данные и бэкапы не удалены`,
        {
          dataDir,
          finalBackupDir,
          causeCode: errorCode(error),
          ...(exitCode !== undefined && exitCode !== null ? { exitCode } : {}),
        },
      );
    }
    finalBackups.push({
      path: archive.path,
      sha256: archive.sha256,
      entries: archive.entries,
      dataDir,
    });
  }
  const warnings = [];
  if (finalBackups.length > 1) {
    warnings.push(
      `финальный бэкап создан для ${finalBackups.length} каталогов данных; основным возвращён архив для ${finalBackups[0].dataDir}`,
    );
  }
  return { finalBackups, warnings };
}

/**
 * Выполнить удаление выбранных целей (`--delete-data`/`--delete-backups`)
 * с предварительным финальным бэкапом. Возвращает `{ok:true, finalBackup,
 * finalBackups, deletedData, deletedBackups, keptData, keptBackups,
 * warnings}`; при любой ошибке бросает `OpsError` (`invalid_path`,
 * `backup_failed`, `delete_failed`, `bad_request`), и до финального бэкапа
 * ничего не удаляется.
 */
export async function runUninstall(options = {}) {
  const deleteData = options.deleteData === true;
  const deleteBackups = options.deleteBackups === true;
  if (!deleteData && !deleteBackups) {
    throw badRequest(
      'нужен хотя бы один из флагов --delete-data/--delete-backups; без них доступен только --inspect',
    );
  }
  const ctx = resolveOptions(options);
  const targets = resolveUninstallTargets(options);
  validateResolvedTargets(targets);
  const lstat = options.lstat ?? lstatSync;
  const removePath = options.removePath ?? defaultRemovePath;
  const createBackupImpl = options.createBackupImpl ?? createBackup;

  const selectedData = deleteData ? targets.dataDirs : [];
  const selectedBackups = deleteBackups ? targets.backupDirs : [];
  // Существующие цели обязаны быть настоящими каталогами: файл/симлинк не
  // удаляем и не бэкапим — отказ до любых изменений.
  for (const target of [...selectedData, ...selectedBackups]) {
    assertSelectedTargetIsDirectory(target, lstat);
  }

  let finalBackupDir = null;
  if (
    typeof options.finalBackupDir === 'string' &&
    options.finalBackupDir.trim() !== ''
  ) {
    finalBackupDir = validateFinalBackupDir(options.finalBackupDir, {
      appDir: ctx.appDir,
      dataDirs: targets.dataDirs,
      deletedBackupDirs: deleteBackups ? targets.backupDirs : [],
      platform: ctx.platform,
      env: ctx.env,
      homedir: ctx.homedir,
      invocationCwd: ctx.invocationCwd,
      lstat,
    });
  }

  // 1. Финальный бэкап — строго до удаления; ошибка отменяет всё.
  let finalBackups = [];
  let warnings = [];
  if (finalBackupDir !== null) {
    const result = await createFinalBackups({
      dataDirs: targets.dataDirs,
      finalBackupDir,
      ctx,
      createBackupImpl,
      lstat,
    });
    finalBackups = result.finalBackups;
    warnings = result.warnings;
  }

  // 2. Удаление выбранных целей; частичные ошибки собираем и отдаём в
  // delete_failed, не скрывая, что уже удалено, а что осталось.
  const dataResult = await removeDirectoryTargets({
    targets: selectedData,
    removePath,
    lstat,
  });
  const backupResult = await removeDirectoryTargets({
    targets: selectedBackups,
    removePath,
    lstat,
  });
  if (dataResult.errors.length > 0 || backupResult.errors.length > 0) {
    const errors = [...dataResult.errors, ...backupResult.errors];
    const remaining = [...dataResult.remaining, ...backupResult.remaining];
    const deleted = [...dataResult.deleted, ...backupResult.deleted];
    throw new OpsError(
      'delete_failed',
      `удаление выполнено частично; осталось: ${remaining.join(', ') || '—'}; ошибки: ${errors.map((item) => item.message).join('; ')}`,
      {
        deletedData: dataResult.deleted,
        deletedBackups: backupResult.deleted,
        remainingData: dataResult.remaining,
        remainingBackups: backupResult.remaining,
        deleted,
        remaining,
        errors,
      },
    );
  }

  const keptData = targets.dataDirs.filter(
    (target) => !deleteData && lstatOrNull(target, lstat) !== null,
  );
  const keptBackups = targets.backupDirs.filter(
    (target) => !deleteBackups && lstatOrNull(target, lstat) !== null,
  );
  const primary = finalBackups.length > 0 ? finalBackups[0] : null;
  return {
    ok: true,
    finalBackup: primary ? finalBackupPayload(primary) : null,
    finalBackups,
    deletedData: dataResult.deleted,
    deletedBackups: backupResult.deleted,
    keptData,
    keptBackups,
    warnings,
  };
}

// ── CLI ─────────────────────────────────────────────────────────────────────

/**
 * Разобрать argv. Без delete-флагов (или с `--inspect`) — режим inspect;
 * `--inspect` несовместим с удалением/финальным бэкапом; `--final-backup-dir`
 * без удаления — `bad_request`. `--app-dir` обязателен.
 */
export function parseUninstallArgs(argv = []) {
  const parsed = {
    inspect: false,
    deleteData: false,
    deleteBackups: false,
    appDir: null,
    settingsFile: null,
    finalBackupDir: null,
  };
  const readValue = (index, name, inline) => {
    if (inline !== null) {
      if (inline === '') throw badRequest(`флаг ${name} требует значение`);
      return inline;
    }
    const next = argv[index + 1];
    if (typeof next !== 'string' || next.startsWith('--')) {
      throw badRequest(`флаг ${name} требует значение`);
    }
    return next;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (typeof arg !== 'string' || arg === '') {
      throw badRequest('пустой аргумент командной строки');
    }
    let name = arg;
    let inline = null;
    if (arg.startsWith('--') && arg.includes('=')) {
      const at = arg.indexOf('=');
      name = arg.slice(0, at);
      inline = arg.slice(at + 1);
    }
    switch (name) {
      case '--inspect':
        if (inline !== null)
          throw badRequest('--inspect не принимает значение');
        parsed.inspect = true;
        break;
      case '--delete-data':
        if (inline !== null) {
          throw badRequest('--delete-data не принимает значение');
        }
        parsed.deleteData = true;
        break;
      case '--delete-backups':
        if (inline !== null) {
          throw badRequest('--delete-backups не принимает значение');
        }
        parsed.deleteBackups = true;
        break;
      case '--app-dir':
        parsed.appDir = readValue(i, name, inline);
        if (inline === null) i += 1;
        break;
      case '--settings':
        parsed.settingsFile = readValue(i, name, inline);
        if (inline === null) i += 1;
        break;
      case '--final-backup-dir':
        parsed.finalBackupDir = readValue(i, name, inline);
        if (inline === null) i += 1;
        break;
      default:
        throw badRequest(`неизвестный аргумент: ${arg}`);
    }
  }
  if (typeof parsed.appDir !== 'string' || parsed.appDir.trim() === '') {
    throw badRequest('не передан обязательный --app-dir DIR');
  }
  const hasDelete = parsed.deleteData || parsed.deleteBackups;
  if (parsed.inspect) {
    if (hasDelete || parsed.finalBackupDir !== null) {
      throw badRequest(
        '--inspect несовместим с --delete-data/--delete-backups/--final-backup-dir',
      );
    }
    parsed.mode = 'inspect';
  } else if (hasDelete) {
    parsed.mode = 'execute';
  } else {
    if (parsed.finalBackupDir !== null) {
      throw badRequest(
        '--final-backup-dir допустим только вместе с --delete-data/--delete-backups',
      );
    }
    parsed.mode = 'inspect';
  }
  return parsed;
}

function cliErrorInfo(error) {
  if (error instanceof OpsError) {
    const details = error.details;
    const hasDetails =
      details && typeof details === 'object' && Object.keys(details).length > 0;
    return {
      code: error.code,
      message: error.message,
      ...(hasDetails ? { details } : {}),
    };
  }
  if (errorCode(error)) {
    return { code: errorCode(error), message: errorMessage(error) };
  }
  return { code: 'internal_error', message: errorMessage(error) };
}

/**
 * CLI: одна JSON-строка в stdout, код возврата 0/1. Ошибки (включая
 * неверные аргументы и небезопасные пути) — `{ok:false, error:{code,message,
 * details?}}`; данные при этом не меняются.
 */
export async function runUninstallCli(
  argv = process.argv.slice(2),
  {
    stdout = process.stdout,
    env = process.env,
    homedir = os.homedir(),
    cwd = process.cwd(),
    platform = process.platform,
  } = {},
) {
  const write = (payload) => {
    stdout.write(`${JSON.stringify(payload)}\n`);
  };
  try {
    const parsed = parseUninstallArgs(argv);
    const common = {
      appDir: parsed.appDir,
      settingsFile: parsed.settingsFile,
      platform,
      env,
      homedir,
      invocationCwd: cwd,
      cwd,
    };
    const payload =
      parsed.mode === 'inspect'
        ? inspectUninstall(common)
        : await runUninstall({
            ...common,
            deleteData: parsed.deleteData,
            deleteBackups: parsed.deleteBackups,
            finalBackupDir: parsed.finalBackupDir,
          });
    write(payload);
    return 0;
  } catch (error) {
    write({ ok: false, error: cliErrorInfo(error) });
    return 1;
  }
}

function isMainModule() {
  if (!process.argv[1]) return false;
  const self = fileURLToPath(import.meta.url);
  try {
    return realpathSync(process.argv[1]) === realpathSync(self);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(self);
  }
}

if (isMainModule()) {
  process.exitCode = await runUninstallCli(process.argv.slice(2));
}
