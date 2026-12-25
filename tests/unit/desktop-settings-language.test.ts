import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { cleanupLauncherTemps, tempDir } from '@tests/support/desktop-ops';

import {
  defaultDesktopSettings,
  DESKTOP_LANGUAGES,
  DESKTOP_SETTINGS_VERSION,
  loadDesktopState,
  normalizeDesktopSettings,
  readDesktopSettings,
  SettingsError,
  validateLanguageSetting,
  writeDesktopSettings,
} from '../../scripts/desktop-settings.mjs';

/**
 * ─── LANDMARK: DESKTOP SETTINGS LANGUAGE ───────────────────────────────────
 * Язык интерфейса в desktop.json (0.60.0-rc.2): `language` из
 * `auto`/`en`/`ru`, default `auto`; минимальный файл установщика
 * `{"version":1,"language":"ru"}`; старый файл без поля → auto; иное значение
 * → `settings_corrupt`, команда `setLanguage` — `invalid_language`.
 */

afterAll(cleanupLauncherTemps);

describe('desktop-settings: язык интерфейса', () => {
  it('DESKTOP_LANGUAGES и validateLanguageSetting: только auto/en/ru, иначе invalid_language', () => {
    expect(DESKTOP_LANGUAGES).toEqual(['auto', 'en', 'ru']);
    for (const value of DESKTOP_LANGUAGES) {
      expect(validateLanguageSetting(value)).toBe(value);
    }
    for (const bad of [
      undefined,
      null,
      '',
      'fr',
      'AUTO',
      ' ru ',
      'de-DE',
      1,
      true,
      {},
      [],
    ]) {
      let caught: unknown = null;
      try {
        validateLanguageSetting(bad);
      } catch (error) {
        caught = error;
      }
      expect(caught, String(bad)).toBeInstanceOf(SettingsError);
      expect((caught as SettingsError).code).toBe('invalid_language');
    }
  });

  it('defaultDesktopSettings: language=auto, версия остаётся 1', () => {
    expect(defaultDesktopSettings()).toMatchObject({
      version: DESKTOP_SETTINGS_VERSION,
      language: 'auto',
    });
    expect(DESKTOP_SETTINGS_VERSION).toBe(1);
  });

  it('normalize: минимальный файл установщика, старый файл без языка и null/"" → auto', () => {
    // Установщик на чистой установке пишет только version+language.
    expect(normalizeDesktopSettings({ version: 1, language: 'ru' })).toEqual({
      version: 1,
      dataDir: '',
      backupDir: '',
      port: 0,
      language: 'ru',
      firstRunSeen: false,
      effectiveDataDir: '',
      effectiveBackupDir: '',
    });
    for (const legacy of [
      { version: 1 },
      { version: 1, port: 3000, firstRunSeen: true },
      { version: 1, dataDir: 'D:\\DCS\\data' },
    ]) {
      expect(
        normalizeDesktopSettings(legacy, { platform: 'win32' }).language,
      ).toBe('auto');
    }
    for (const auto of [undefined, null, '']) {
      expect(
        normalizeDesktopSettings({ version: 1, language: auto }).language,
      ).toBe('auto');
    }
    for (const language of ['auto', 'en', 'ru']) {
      expect(normalizeDesktopSettings({ version: 1, language }).language).toBe(
        language,
      );
    }
  });

  it('normalize: недопустимый language — settings_corrupt', () => {
    for (const bad of ['fr', 'AUTO', ' ru ', 'de-DE', 42, true, {}, []]) {
      expect(() =>
        normalizeDesktopSettings({ version: 1, language: bad as never }),
      ).toThrowError(SettingsError);
      try {
        normalizeDesktopSettings({ version: 1, language: bad as never });
      } catch (error) {
        expect((error as SettingsError).code, String(bad)).toBe(
          'settings_corrupt',
        );
      }
    }
  });

  it('read/write: минимальный файл читается, write сохраняет language, старый файл получает auto', () => {
    const dir = tempDir();
    const file = path.join(dir, 'desktop.json');
    fs.writeFileSync(file, JSON.stringify({ version: 1, language: 'ru' }));
    const loaded = readDesktopSettings({ file });
    expect(loaded.exists).toBe(true);
    expect(loaded.settings).toMatchObject({
      version: 1,
      language: 'ru',
      dataDir: '',
      backupDir: '',
      port: 0,
      firstRunSeen: false,
      effectiveDataDir: '',
      effectiveBackupDir: '',
    });
    expect(loaded.settings.dataDir).toBe('');
    expect(loaded.settings.effectiveDataDir).toBe('');

    // Запись сохраняет language и не меняет версию формата.
    const written = writeDesktopSettings(file, {
      ...loaded.settings,
      language: 'en',
      port: 3222,
    });
    expect(written.language).toBe('en');
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(raw).toMatchObject({ version: 1, language: 'en', port: 3222 });
    expect(readDesktopSettings({ file }).settings.language).toBe('en');

    // Минимальные входные данные write тоже дают полный файл с языком.
    const minimalFile = path.join(dir, 'minimal.json');
    const minimal = writeDesktopSettings(minimalFile, {
      version: 1,
      language: 'ru',
    });
    expect(minimal).toEqual({ ...defaultDesktopSettings(), language: 'ru' });
    expect(JSON.parse(fs.readFileSync(minimalFile, 'utf8'))).toEqual(minimal);

    // Старый файл без language: читается как auto, после записи поле есть.
    const legacyFile = path.join(dir, 'legacy.json');
    fs.writeFileSync(
      legacyFile,
      JSON.stringify({ version: 1, port: 3001, firstRunSeen: true }),
    );
    expect(readDesktopSettings({ file: legacyFile }).settings.language).toBe(
      'auto',
    );
    writeDesktopSettings(legacyFile, {
      ...readDesktopSettings({ file: legacyFile }).settings,
      dataDir: path.join(dir, 'данные'),
    });
    expect(JSON.parse(fs.readFileSync(legacyFile, 'utf8')).language).toBe(
      'auto',
    );
  });

  it('недопустимый language в файле: readDesktopSettings карантинит как settings_corrupt', () => {
    const dir = tempDir();
    const file = path.join(dir, 'desktop.json');
    fs.writeFileSync(file, JSON.stringify({ version: 1, language: 'fr' }));
    const loaded = readDesktopSettings({ file });
    expect(loaded.exists).toBe(false);
    expect(loaded.movedTo).toMatch(/desktop\.json\.corrupt-/);
    expect(loaded.settings.language).toBe('auto');
  });

  it('loadDesktopState: минимальный файл установщика даёт язык и effective-пути', () => {
    const root = tempDir('dcs settings lang-');
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: 'test',
      HOME: root,
      XDG_CONFIG_HOME: path.join(root, 'config'),
      XDG_DATA_HOME: path.join(root, 'data'),
    };
    const appDir = path.join(root, 'app');
    fs.mkdirSync(appDir, { recursive: true });
    const configDir = path.join(root, 'config', 'digital-charsheets');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(
      path.join(configDir, 'desktop.json'),
      JSON.stringify({ version: 1, language: 'ru' }),
    );
    const state = loadDesktopState({
      platform: 'linux',
      env,
      homedir: root,
      appDir,
      invocationCwd: appDir,
    });
    expect(state.exists).toBe(true);
    expect(state.settings).toMatchObject({
      version: 1,
      language: 'ru',
      dataDir: '',
      backupDir: '',
      port: 0,
      firstRunSeen: false,
    });
    expect(state.effective.dataDir).toBe(
      path.join(root, 'data', 'digital-charsheets', 'data'),
    );
    expect(state.settings.effectiveDataDir).toBe(state.effective.dataDir);
  });
});
