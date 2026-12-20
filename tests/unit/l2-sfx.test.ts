import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  APP_TARGET,
  buildWindowsSfx,
  concatenateSfx,
  DEFAULT_STUB,
  findSevenZip,
  INSTALL_CONFIG_MARKER,
  listArchive,
  renderInstallCmd,
  renderSfxConfig,
  REQUIRED_KIT_FILES,
  validateKitDir,
} from '../../scripts/l2/build-windows-sfx.mjs';

/**
 * ─── LANDMARK: L2 WINDOWS SFX TESTS ────────────────────────────────────────
 * Контракт сборщика одного Windows `.exe`: install.cmd копирует приложение в
 * `%LOCALAPPDATA%\DigitalCharsheets\app` и запускает start.cmd (или выходит
 * после копирования при DCS_SFX_NO_START=1); config запускает install.cmd
 * через cmd.exe; SFX = stub + config + 7z; данные пользователя (data/) в
 * архив не попадают.
 */

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeKit(root: string): string {
  const kit = join(root, 'dcs-0.57.0-win-x64');
  for (const relative of REQUIRED_KIT_FILES) {
    const target = join(kit, ...relative.split('/'));
    mkdirSync(join(target, '..'), { recursive: true });
    writeFileSync(target, `fake ${relative}\n`);
  }
  writeFileSync(join(kit, 'README.md'), 'fake readme\n');
  return kit;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('L2 Windows SFX: install.cmd и config', () => {
  it('install.cmd копирует приложение в %LOCALAPPDATA%\\DigitalCharsheets\\app и запускает start.cmd', () => {
    const cmd = renderInstallCmd();
    expect(cmd).toContain(`set "TARGET=${APP_TARGET}"`);
    expect(cmd).toContain('if not defined LOCALAPPDATA');
    expect(cmd).toContain('robocopy "%~dp0." "%TARGET%" /MIR');
    expect(cmd).toContain('if errorlevel 8');
    expect(cmd).toContain('start "" "%TARGET%\\start.cmd"');
    expect(cmd).toContain('exit /b 0');
    // cmd.exe разбирает LF-многострочники со сдвигом: в архиве только CRLF.
    expect(cmd.split('\r\n').length).toBeGreaterThan(5);
    expect(cmd.replaceAll('\r\n', '')).not.toContain('\n');
  });

  it('install.cmd не оставляет приложение в temp: запускается копия из TARGET', () => {
    const cmd = renderInstallCmd();
    expect(cmd).not.toContain('start "" "%~dp0start.cmd"');
    expect(cmd).not.toContain('start "" "start.cmd"');
    expect(cmd).toContain('start "" "%TARGET%\\start.cmd"');
  });

  it('install.cmd поддерживает headless-установку DCS_SFX_NO_START=1 без запуска start.cmd', () => {
    const cmd = renderInstallCmd();
    expect(cmd).toContain('if "%DCS_SFX_NO_START%"=="1"');
    const copy = cmd.indexOf('robocopy "%~dp0." "%TARGET%" /MIR');
    const hook = cmd.indexOf('if "%DCS_SFX_NO_START%"=="1"');
    const start = cmd.indexOf('start "" "%TARGET%\\start.cmd"');
    // Opt-out срабатывает после успешного копирования и до штатного запуска:
    // иначе CI проверял бы пустой каталог или поднял бы лаунчер с браузером.
    expect(copy).toBeGreaterThanOrEqual(0);
    expect(hook).toBeGreaterThan(copy);
    expect(start).toBeGreaterThan(hook);
    expect(cmd.slice(hook, start)).toMatch(/exit \/b 0/);
    // Обычный путь для пользователя остаётся прежним.
    expect(cmd.slice(start)).toContain('start "" "%TARGET%\\start.cmd"');
    expect(cmd).toContain('exit /b 0');
  });

  it('config запускает cmd.exe /c install.cmd без интерактивного BeginPrompt', () => {
    const config = renderSfxConfig({ version: '0.57.0' });
    expect(config.startsWith(INSTALL_CONFIG_MARKER)).toBe(true);
    expect(config).toContain('Title="Digital Character Sheets 0.57.0"');
    expect(config).toContain('ExecuteFile="cmd.exe"');
    expect(config).toContain('ExecuteParameters="/c install.cmd"');
    expect(config).not.toContain('BeginPrompt');
    expect(config).toContain(';!@InstallEnd@!');
    expect(config).toContain('\r\n');
  });
});

describe('L2 Windows SFX: комплект и склейка', () => {
  it('validateKitDir требует обязательные файлы L1-комплекта', () => {
    const root = makeTempDir('dcs-l2-kit-');
    const kit = makeKit(root);
    expect(validateKitDir(kit)).toEqual({
      dir: kit,
      required: REQUIRED_KIT_FILES.length,
    });

    rmSync(join(kit, 'start.js'));
    expect(() => validateKitDir(kit)).toThrow(
      /нет обязательных файлов.*start\.js/,
    );
  });

  it('validateKitDir отвергает data/ внутри комплекта', () => {
    const root = makeTempDir('dcs-l2-kit-');
    const kit = makeKit(root);
    mkdirSync(join(kit, 'data'));
    writeFileSync(join(kit, 'data', 'users.json'), '{}');
    expect(() => validateKitDir(kit)).toThrow(/data\//);
  });

  it('concatenateSfx пишет stub + config + archive и считает SHA-256', () => {
    const root = makeTempDir('dcs-l2-sfx-');
    const stub = join(root, 'stub.sfx');
    const archive = join(root, 'payload.7z');
    const out = join(root, 'out.exe');
    writeFileSync(stub, Buffer.from('MZ-test-stub'));
    writeFileSync(archive, Buffer.from('7z-archive-bytes'));
    const config = renderSfxConfig({ version: '0.57.0' });

    const report = concatenateSfx({
      stubPath: stub,
      config,
      archivePath: archive,
      outPath: out,
    });
    const bytes = readFileSync(out);
    expect(report.path).toBe(out);
    expect(report.size).toBe(bytes.length);
    expect(bytes.subarray(0, 2).toString()).toBe('MZ');
    expect(bytes.subarray(0, 12).toString()).toBe('MZ-test-stub');
    expect(bytes.toString('utf8')).toContain(INSTALL_CONFIG_MARKER);
    expect(bytes.subarray(-'7z-archive-bytes'.length).toString()).toBe(
      '7z-archive-bytes',
    );
    expect(report.sha256).toBe(
      createHash('sha256').update(bytes).digest('hex'),
    );
  });

  it('concatenateSfx отвергает не-PE stub', () => {
    const root = makeTempDir('dcs-l2-sfx-');
    const stub = join(root, 'stub.sfx');
    const archive = join(root, 'payload.7z');
    writeFileSync(stub, 'not-a-pe');
    writeFileSync(archive, '7z');
    expect(() =>
      concatenateSfx({
        stubPath: stub,
        config: renderSfxConfig(),
        archivePath: archive,
        outPath: join(root, 'out.exe'),
      }),
    ).toThrow(/не PE-файл/);
  });

  it('завендоренный 7zSD.sfx — PE и совпадает с зафиксированным SHA-256', () => {
    const stub = readFileSync(DEFAULT_STUB);
    expect(stub.subarray(0, 2).toString()).toBe('MZ');
    expect(createHash('sha256').update(stub).digest('hex')).toBe(
      'd8849be5b6f5fbe1362a4f464ee10955ce4c58db8b1da84e7c9135e1afc68d78',
    );
    expect(existsSync(join(DEFAULT_STUB, '..', 'License-7-Zip.txt'))).toBe(
      true,
    );
  });
});

describe('L2 Windows SFX: поиск 7z и сборка', () => {
  it('findSevenZip: DCS_7ZA важнее PATH, ошибка объясняет установку', () => {
    const seen: string[] = [];
    const bin = findSevenZip({
      env: { DCS_7ZA: '/opt/7za', NODE_ENV: 'test' },
      probe: (command: string) => {
        seen.push(command);
        return command === '/opt/7za';
      },
    });
    expect(bin).toBe('/opt/7za');
    expect(seen).toEqual(['/opt/7za']);
    expect(() =>
      findSevenZip({ env: { NODE_ENV: 'test' }, probe: () => false }),
    ).toThrow(/не найден 7z\/7za/);
  });

  const sevenZip = (() => {
    try {
      return findSevenZip();
    } catch {
      return null;
    }
  })();

  it('buildWindowsSfx собирает PE-SFX из комплекта и 7z видит install.cmd и runtime', (ctx) => {
    if (sevenZip === null) {
      ctx.skip(
        '7z/7za не установлен в окружении — интеграционная сборка пропущена',
      );
      return;
    }
    {
      const root = makeTempDir('dcs-l2-build-');
      const kit = makeKit(root);
      const out = join(root, 'dcs-0.57.0-win-x64-sfx.exe');
      const report = buildWindowsSfx({
        kitDir: kit,
        outPath: out,
        sevenZip: sevenZip ?? undefined,
        version: '0.57.0',
      });
      const bytes = readFileSync(out);
      expect(bytes.subarray(0, 2).toString()).toBe('MZ');
      expect(report.size).toBe(bytes.length);
      expect(report.entries).toBeGreaterThan(REQUIRED_KIT_FILES.length);
      const entries = listArchive(sevenZip ?? '7z', out);
      for (const required of ['install.cmd', 'start.cmd', 'runtime/node.exe']) {
        expect(entries, required).toContain(required);
      }
      expect(entries).not.toContain('data');
    }
  });
});
