/**
 * ─── LANDMARK: DESKTOP SETTINGS ─────────────────────────────────────────────
 * Локальная конфигурация tray-режима: `%LOCALAPPDATA%\DigitalCharsheets\desktop.json`
 * (на Linux/macOS — каталог конфигурации пользователя). Файл хранит только
 * пути, порт и отметки первого запуска; паролей, токенов и данных здесь нет.
 *
 * Приоритет путей: явные `dataDir`/`backupDir` из desktop.json перекрывают
 * окружение; пока их нет, действуют правила лаунчера (`DCS_DATA_DIR`/
 * `DCS_BACKUP_DIR`/профиль), а effective-поля — снимок фактически выбранных
 * путей для деинсталлятора и диагностики. `--portable`/`--data-dir` к
 * tray-режиму не применяются: это настройки консольных запусков.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isPathInside, resolveBackupDir, resolveDataDir } from './launcher.mjs';

export const DESKTOP_SETTINGS_VERSION = 1;
export const DESKTOP_SETTINGS_FILE = 'desktop.json';
export const DATA_MOVE_JOURNAL_FILE = 'data-move.json';

/** Язык интерфейса трея/установщика: `auto` — как в Windows. */
export const DESKTOP_LANGUAGES = Object.freeze(['auto', 'en', 'ru']);

/** Ошибка настроек/путей с машинным кодом для протокола и UI. */
export class SettingsError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.name = 'SettingsError';
    this.code = code;
  }
}

function envString(env, key) {
  const value = env?.[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function platformPath(platform) {
  return platform === 'win32' ? path.win32 : path.posix;
}

function isAbsoluteForPlatform(value, platform) {
  return platformPath(platform).isAbsolute(value);
}

/** Каталог конфигурации приложения (desktop.json и журнал переноса). */
export function resolveDesktopDir({
  platform = process.platform,
  env = process.env,
  homedir = os.homedir(),
} = {}) {
  const p = platformPath(platform);
  if (platform === 'win32') {
    const local =
      envString(env, 'LOCALAPPDATA') ??
      envString(env, 'LocalAppData') ??
      p.join(homedir, 'AppData', 'Local');
    return p.resolve(local, 'DigitalCharsheets');
  }
  if (platform === 'darwin') {
    return p.resolve(
      homedir,
      'Library',
      'Application Support',
      'DigitalCharsheets',
    );
  }
  const xdg = envString(env, 'XDG_CONFIG_HOME');
  const base = xdg && p.isAbsolute(xdg) ? xdg : p.join(homedir, '.config');
  return p.resolve(base, 'digital-charsheets');
}

/** Полный путь desktop.json (и каталог для data-move.json). */
export function resolveDesktopPaths(options = {}) {
  const platform = options.platform ?? process.platform;
  const p = platformPath(platform);
  const desktopDir = resolveDesktopDir(options);
  return {
    desktopDir,
    settingsFile: p.join(desktopDir, DESKTOP_SETTINGS_FILE),
    moveJournalFile: p.join(desktopDir, DATA_MOVE_JOURNAL_FILE),
  };
}

/**
 * Проверить язык из команды `setLanguage`. В отличие от `desktop.json`, где
 * отсутствие/`null`/`''` означают `auto`, команда обязана прислать одно из
 * значений `DESKTOP_LANGUAGES`; иначе — `SettingsError('invalid_language')`.
 * @param {unknown} raw
 * @returns {'auto' | 'en' | 'ru'}
 */
export function validateLanguageSetting(raw) {
  if (typeof raw === 'string' && DESKTOP_LANGUAGES.includes(raw)) {
    return /** @type {'auto' | 'en' | 'ru'} */ (raw);
  }
  const shown =
    typeof raw === 'string'
      ? raw
      : raw === undefined
        ? 'ничего'
        : JSON.stringify(raw);
  throw new SettingsError(
    'invalid_language',
    `язык должен быть одним из: ${DESKTOP_LANGUAGES.join(', ')}; получено: ${shown}`,
  );
}

/** Значения по умолчанию: пустые явные настройки, авто-порт, язык auto, первый вход не отмечен. */
export function defaultDesktopSettings() {
  return {
    version: DESKTOP_SETTINGS_VERSION,
    dataDir: '',
    backupDir: '',
    port: 0,
    language: 'auto',
    firstRunSeen: false,
    effectiveDataDir: '',
    effectiveBackupDir: '',
  };
}

/**
 * Проверить и нормализовать desktop.json. Неизвестные поля отбрасываются,
 * строки путей — абсолютные (относительный путь из ручной правки не должен
 * молча считаться от случайного cwd).
 * @param {unknown} raw
 * @param {{ platform?: string }} [options]
 */
export function normalizeDesktopSettings(
  raw,
  { platform = process.platform } = {},
) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new SettingsError(
      'settings_corrupt',
      'desktop.json: ожидался объект',
    );
  }
  const source = /** @type {Record<string, unknown>} */ (raw);
  const version =
    source.version === undefined ? DESKTOP_SETTINGS_VERSION : source.version;
  if (!Number.isInteger(version) || version < 1) {
    throw new SettingsError(
      'settings_corrupt',
      `desktop.json: недопустимая версия ${String(version)}`,
    );
  }
  if (version > DESKTOP_SETTINGS_VERSION) {
    throw new SettingsError(
      'settings_unsupported',
      `desktop.json версии ${version} новее поддерживаемой ${DESKTOP_SETTINGS_VERSION}`,
    );
  }

  const readPath = (field) => {
    const value = source[field];
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') {
      throw new SettingsError(
        'settings_corrupt',
        `desktop.json: ${field} должен быть строкой`,
      );
    }
    const trimmed = value.trim();
    if (trimmed === '') return '';
    if (!isAbsoluteForPlatform(trimmed, platform)) {
      throw new SettingsError(
        'settings_corrupt',
        `desktop.json: ${field} должен быть абсолютным путём`,
      );
    }
    return trimmed;
  };

  const portRaw = source.port === undefined ? 0 : source.port;
  const port =
    typeof portRaw === 'number'
      ? portRaw
      : typeof portRaw === 'string' && /^\d+$/.test(portRaw.trim())
        ? Number(portRaw.trim())
        : NaN;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new SettingsError(
      'settings_corrupt',
      `desktop.json: port должен быть целым 0..65535, получено ${String(portRaw)}`,
    );
  }

  // Установщик на чистой установке пишет минимальный файл
  // `{"version":1,"language":"ru"}`; старый desktop.json без поля — `auto`.
  const languageRaw = source.language;
  let language;
  if (languageRaw === undefined || languageRaw === null || languageRaw === '') {
    language = 'auto';
  } else if (
    typeof languageRaw === 'string' &&
    DESKTOP_LANGUAGES.includes(languageRaw)
  ) {
    language = languageRaw;
  } else {
    throw new SettingsError(
      'settings_corrupt',
      `desktop.json: language должен быть одним из: ${DESKTOP_LANGUAGES.join(', ')}; получено: ${String(languageRaw)}`,
    );
  }

  const firstRunRaw = source.firstRunSeen;
  if (firstRunRaw !== undefined && typeof firstRunRaw !== 'boolean') {
    throw new SettingsError(
      'settings_corrupt',
      'desktop.json: firstRunSeen должен быть boolean',
    );
  }

  const effective = (field) =>
    typeof source[field] === 'string' ? source[field].trim() : '';

  return {
    version: DESKTOP_SETTINGS_VERSION,
    dataDir: readPath('dataDir'),
    backupDir: readPath('backupDir'),
    port,
    language,
    firstRunSeen: firstRunRaw === true,
    effectiveDataDir: effective('effectiveDataDir'),
    effectiveBackupDir: effective('effectiveBackupDir'),
  };
}

/**
 * Прочитать desktop.json. Битый файл (не JSON/не проходит схему) не должен
 * навсегда ломать трей: он переименовывается в `desktop.json.corrupt-<время>`,
 * а настройки начинаются с умолчаний. Файл более новой версии не трогаем —
 * это ошибка `settings_unsupported`.
 * @param {object} options
 * @param {string} [options.file]
 */
export function readDesktopSettings({
  file,
  platform = process.platform,
  env = process.env,
  homedir = os.homedir(),
} = {}) {
  const resolved =
    file ?? resolveDesktopPaths({ platform, env, homedir }).settingsFile;
  if (!existsSync(resolved)) {
    return {
      file: resolved,
      settings: defaultDesktopSettings(),
      exists: false,
      movedTo: null,
    };
  }
  let text;
  try {
    text = readFileSync(resolved, 'utf8');
  } catch (error) {
    throw new SettingsError(
      'config_error',
      `desktop.json не читается (${resolved}): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return quarantineCorruptSettings(resolved);
  }
  try {
    return {
      file: resolved,
      settings: normalizeDesktopSettings(raw, { platform }),
      exists: true,
      movedTo: null,
    };
  } catch (error) {
    if (error instanceof SettingsError && error.code === 'settings_corrupt') {
      return quarantineCorruptSettings(resolved);
    }
    throw error;
  }
}

function quarantineCorruptSettings(file) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const movedTo = `${file}.corrupt-${stamp}`;
  try {
    renameSync(file, movedTo);
  } catch (error) {
    throw new SettingsError(
      'config_error',
      `desktop.json повреждён и не переименован (${file}): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return {
    file,
    settings: defaultDesktopSettings(),
    exists: false,
    movedTo,
  };
}

/**
 * Атомарно записать desktop.json: временный файл рядом + rename. Каталог
 * создаётся при необходимости; секретов в файле нет.
 * @param {string} file
 * @param {unknown} settings
 * @param {{ platform?: string }} [options]
 */
export function writeDesktopSettings(
  file,
  settings,
  { platform = process.platform } = {},
) {
  const normalized = normalizeDesktopSettings(settings, { platform });
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`;
  const body = `${JSON.stringify(normalized, null, 2)}\n`;
  try {
    writeFileSync(temp, body, { encoding: 'utf8', mode: 0o600 });
    renameSync(temp, file);
  } catch (error) {
    try {
      rmSync(temp, { force: true });
    } catch {
      /* временный файл уже удалён */
    }
    throw new SettingsError(
      'config_error',
      `desktop.json не записан (${file}): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return normalized;
}

/**
 * Действующие пути tray-режима: явные настройки > окружение/профиль.
 * Данные и бэкапы не могут находиться внутри папки приложения; бэкапы — внутри
 * data-dir. Явные настройки проверяются строже, чем env-пути консольного
 * запуска, потому что трей — штатный per-user режим.
 * @param {object} options
 */
export function computeEffectivePaths({
  settings,
  platform = process.platform,
  env = process.env,
  homedir = os.homedir(),
  appDir = process.cwd(),
  invocationCwd = appDir,
} = {}) {
  if (!settings || typeof settings !== 'object') {
    throw new SettingsError('settings_corrupt', 'desktop.json: нет настроек');
  }
  let dataDir;
  let dataDirSource;
  if (typeof settings.dataDir === 'string' && settings.dataDir.trim() !== '') {
    dataDir = platformPath(platform).resolve(settings.dataDir.trim());
    dataDirSource = 'settings';
  } else {
    const resolved = resolveDataDir({
      platform,
      env,
      homedir,
      appDir,
      invocationCwd,
    });
    dataDir = resolved.dataDir;
    dataDirSource = resolved.source;
  }
  if (appDir && isPathInside(appDir, dataDir, platform)) {
    throw new SettingsError(
      'invalid_path',
      `каталог данных не может находиться внутри папки приложения: ${dataDir}`,
    );
  }

  let backupDir;
  let backupDirSource;
  if (
    typeof settings.backupDir === 'string' &&
    settings.backupDir.trim() !== ''
  ) {
    backupDir = platformPath(platform).resolve(settings.backupDir.trim());
    backupDirSource = 'settings';
  } else {
    try {
      backupDir = resolveBackupDir({ dataDir, env, invocationCwd });
    } catch (error) {
      throw new SettingsError(
        'invalid_path',
        error instanceof Error ? error.message : String(error),
      );
    }
    backupDirSource = envString(env, 'DCS_BACKUP_DIR') ? 'env' : 'default';
  }
  if (isPathInside(dataDir, backupDir, platform)) {
    throw new SettingsError(
      'invalid_path',
      `каталог бэкапов не может находиться внутри каталога данных: ${backupDir}`,
    );
  }
  if (appDir && isPathInside(appDir, backupDir, platform)) {
    throw new SettingsError(
      'invalid_path',
      `каталог бэкапов не может находиться внутри папки приложения: ${backupDir}`,
    );
  }
  return { dataDir, backupDir, dataDirSource, backupDirSource };
}

/**
 * Прочитать настройки и посчитать действующие пути; effective-поля — снимок
 * последнего запуска, их агент записывает обратно в desktop.json.
 */
export function loadDesktopState({
  platform = process.platform,
  env = process.env,
  homedir = os.homedir(),
  appDir = process.cwd(),
  invocationCwd = appDir,
  file,
} = {}) {
  const paths = resolveDesktopPaths({ platform, env, homedir });
  const settingsFile = file ?? paths.settingsFile;
  const loaded = readDesktopSettings({
    file: settingsFile,
    platform,
    env,
    homedir,
  });
  const effective = computeEffectivePaths({
    settings: loaded.settings,
    platform,
    env,
    homedir,
    appDir,
    invocationCwd,
  });
  const p = platformPath(platform);
  const desktopDir = p.dirname(settingsFile);
  return {
    ...loaded,
    desktopDir,
    moveJournalFile: p.join(desktopDir, DATA_MOVE_JOURNAL_FILE),
    effective,
    settings: withEffectivePaths(loaded.settings, effective),
  };
}

/** Вернуть настройки с обновлёнными effective-полями. */
export function withEffectivePaths(settings, effective) {
  return {
    ...settings,
    effectiveDataDir: effective.dataDir,
    effectiveBackupDir: effective.backupDir,
  };
}

/** Проверить значение порта из команды setPort (0 — авто). */
export function validatePortSetting(raw) {
  const port =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && /^\d+$/.test(raw.trim())
        ? Number(raw.trim())
        : NaN;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new SettingsError(
      'invalid_port',
      `порт должен быть целым 0..65535 (0 — авто), получено ${String(raw)}`,
    );
  }
  return port;
}
