import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  defaultExpectations,
  parseVersion,
  verifyTrayExe,
} from '../../scripts/wintray/verify-pe.mjs';

/**
 * ─── LANDMARK: WINTRAY PE BUILD ────────────────────────────────────────────
 * Сборка dcs-tray.exe проверяется без Windows: build-wintray.mjs кросс-собирает
 * PE x64 MinGW-w64, а verify-pe.mjs разбирает заголовки/ресурсы/импорты.
 * Контракт поставки: GUI-subsystem (без консоли), только системные/CRT
 * импорты (без libstdc++/libgcc/libwinpthread), per-monitor DPI манифест с
 * asInvoker, иконки статусов, версия/издатель из package.json.
 *
 * Без MinGW тест сборки условно пропускается с явной причиной; проверки
 * ассетов и «нет компилятора — явная ошибка» идут всегда.
 */

const ROOT = process.cwd();
const WINTRAY = path.join(ROOT, 'scripts/wintray');
const BUILD_SCRIPT = path.join(WINTRAY, 'build-wintray.mjs');
const EXE = path.join(WINTRAY, 'build', 'dcs-tray.exe');
const workDir = mkdtempSync(path.join(tmpdir(), 'dcs-wintray-pe-'));

const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const CXX = process.env.MINGW_CXX || 'x86_64-w64-mingw32-g++';
const WINDRES = process.env.MINGW_WINDRES || 'x86_64-w64-mingw32-windres';
const hasMinGW =
  spawnSync(CXX, ['-dumpmachine'], { encoding: 'utf8' }).status === 0 &&
  spawnSync(WINDRES, ['--version'], { encoding: 'utf8' }).status === 0;

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe('wintray: иконки и ассеты', () => {
  it('иконки статусов закоммичены как ICO 16/20/24/32/48/64/256 и различаются', () => {
    const names = ['neutral', 'running', 'stopped', 'degraded', 'error'];
    const digests = new Set<string>();
    for (const name of names) {
      const file = path.join(WINTRAY, 'assets', `tray-${name}.ico`);
      const buffer = readFileSync(file);
      expect(buffer.readUInt16LE(0), `${name}: reserved`).toBe(0);
      expect(buffer.readUInt16LE(2), `${name}: type icon`).toBe(1);
      const count = buffer.readUInt16LE(4);
      expect(count, `${name}: число кадров`).toBe(7);
      let offset = 6 + count * 16;
      const sizes: number[] = [];
      for (let i = 0; i < count; i += 1) {
        const entry = 6 + i * 16;
        const width = buffer.readUInt8(entry) || 256;
        const height = buffer.readUInt8(entry + 1) || 256;
        const bytes = buffer.readUInt32LE(entry + 8);
        const dataOffset = buffer.readUInt32LE(entry + 12);
        expect(width, `${name}: ширина кадра`).toBe(height);
        sizes.push(width);
        expect(dataOffset, `${name}: смещение кадра`).toBe(offset);
        expect(
          buffer.subarray(dataOffset, dataOffset + 8).equals(PNG_SIGNATURE),
          `${name}: кадр ${width}px должен быть PNG`,
        ).toBe(true);
        offset += bytes;
      }
      expect(offset, `${name}: суммарный размер кадров`).toBe(buffer.length);
      expect(sizes).toEqual([16, 20, 24, 32, 48, 64, 256]);
      digests.add(createHash('sha256').update(buffer).digest('hex'));
    }
    // Нейтральная и четыре статусные иконки обязаны различаться: состояние
    // передаётся формой бейджа, а не только подписью в tooltip.
    expect(digests.size).toBe(names.length);
  });

  it('иконка приложения — favicon приложения; мастера бейджей на месте', () => {
    expect(
      readFileSync(path.join(WINTRAY, 'assets', 'app.ico')).equals(
        readFileSync(path.join(ROOT, 'src/app/favicon.ico')),
      ),
    ).toBe(true);
    for (const badge of ['running', 'stopped', 'degraded', 'error']) {
      const svg = readFileSync(
        path.join(WINTRAY, 'assets', `badge-${badge}.svg`),
        'utf8',
      );
      expect(svg, `badge-${badge}.svg`).toContain('<svg');
    }
  });

  it('сборка не зависит от ImageMagick/sharp: иконки читаются из assets', () => {
    const script = readFileSync(BUILD_SCRIPT, 'utf8');
    expect(script).not.toMatch(/from ['"]sharp['"]/);
    expect(script).not.toContain('make-icons');
    expect(script).not.toMatch(/ImageMagick|rsvg-convert|\bconvert\b/);
    for (const asset of [
      'app.ico',
      'tray-neutral.ico',
      'tray-running.ico',
      'tray-stopped.ico',
      'tray-degraded.ico',
      'tray-error.ico',
    ]) {
      expect(existsSync(path.join(WINTRAY, 'assets', asset))).toBe(true);
    }
  });

  it('parseVersion разбирает prerelease и отвергает мусор', () => {
    expect(parseVersion('0.59.0-rc.2')).toEqual({
      major: 0,
      minor: 59,
      patch: 0,
    });
    expect(parseVersion('1.2.3')).toEqual({ major: 1, minor: 2, patch: 3 });
    expect(() => parseVersion('dev')).toThrow(/версия/);
    expect(defaultExpectations(ROOT)).toMatchObject({
      version: pkg.version,
      publisher: pkg.author,
      productName: 'Digital Character Sheets',
    });
  });
});

describe('wintray: сборка PE через MinGW', () => {
  it('без компилятора падает явной ошибкой и не трогает готовый PE', () => {
    const existed = existsSync(EXE);
    const beforeMtime = existed ? statSync(EXE).mtimeMs : null;
    const run = spawnSync(process.execPath, [BUILD_SCRIPT], {
      encoding: 'utf8',
      env: {
        ...process.env,
        MINGW_CXX: path.join(workDir, 'no-such-mingw-g++'),
      },
    });
    const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
    expect(run.status, output).not.toBe(0);
    expect(output).toContain('Ошибка сборки dcs-tray.exe');
    expect(output).toMatch(/MINGW_CXX|MinGW/);
    if (existed) {
      expect(existsSync(EXE)).toBe(true);
      expect(statSync(EXE).mtimeMs).toBe(beforeMtime);
    }
  });

  it('build-wintray.mjs собирает x64 GUI PE; версия, ресурсы и манифест сходятся', (ctx) => {
    if (!hasMinGW) {
      ctx.skip(
        `MinGW-w64 (${CXX}/${WINDRES}) не установлен — сборка PE пропущена`,
      );
      return;
    }
    const script = readFileSync(BUILD_SCRIPT, 'utf8');
    const run = spawnSync(process.execPath, [BUILD_SCRIPT], {
      encoding: 'utf8',
      timeout: 180_000,
    });
    const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
    expect(run.status, output).toBe(0);
    expect(output).toContain('Собрано:');
    expect(output).toContain('PE: GUI, machine x64');
    expect(existsSync(EXE)).toBe(true);

    const report = verifyTrayExe(EXE, defaultExpectations(ROOT));
    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.info.machine).toBe(0x8664);
    expect(report.info.isPe32Plus).toBe(true);
    expect(report.info.subsystem).toBe(2);
    expect(report.info.subsystemVersion).toBe('6.1');
    expect(report.info.imports).toContain('KERNEL32.dll');
    expect(report.info.imports).toContain('USER32.dll');
    // Этап 4: IShellLinkW/IPersistFile для Startup-ярлыка.
    expect(
      report.info.imports?.some((name: string) => /^ole32\.dll$/i.test(name)),
      'PE должен импортировать ole32.dll (автозапуск)',
    ).toBe(true);
    expect(script).toContain('autostart.cpp');
    expect(script).toContain('picker.cpp');
    expect(script).toContain('uninstall.cpp');
    expect(script).toContain('language.cpp');
    expect(script).toContain('-lole32');
    expect(script).toContain('-luuid');
    expect(
      report.info.imports?.some((name: string) =>
        /^(libstdc\+\+|libgcc|libwinpthread)/i.test(name),
      ),
    ).toBe(false);
    expect(report.info.resources).toEqual({
      icons: 41,
      groupIcons: 6,
      manifests: 1,
      versions: 1,
    });
    expect(report.info.version?.strings).toMatchObject({
      CompanyName: pkg.author,
      ProductName: 'Digital Character Sheets',
      FileVersion: pkg.version,
      ProductVersion: pkg.version,
      OriginalFilename: 'dcs-tray.exe',
      InternalName: 'dcs-tray',
    });
    expect(report.info.manifest).toMatchObject({
      dpiAwareness: true,
      dpiAwareLegacy: true,
      asInvoker: true,
      requiresAdmin: false,
      commonControls: true,
    });
    // Версия/издатель в сгенерированном заголовке и SHA-256 в выводе сборки.
    const header = readFileSync(
      path.join(WINTRAY, 'build', 'tray-version.h'),
      'utf8',
    );
    expect(header).toContain(`"${pkg.version}"`);
    expect(header).toContain(`"${pkg.author}"`);
    const digest = createHash('sha256').update(readFileSync(EXE)).digest('hex');
    expect(output).toContain(digest.slice(0, 16));
  }, 180_000);
});
