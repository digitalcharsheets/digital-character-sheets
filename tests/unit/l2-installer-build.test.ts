import { spawnSync } from 'node:child_process';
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
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import {
  buildPayloadManifest,
  buildWindowsInstaller,
  findMakensis,
  renderInstallerScript,
  REQUIRED_KIT_FILES,
  signInstaller,
  validateKitDir,
} from '../../scripts/l2/build-windows-installer.mjs';

/**
 * ─── LANDMARK: L2 WINDOWS INSTALLER BUILD TESTS ────────────────────────────
 * Сборщик setup.exe: проверка комплекта (без data/), манифест установленных
 * файлов (F|/D|, глубже первыми) и аварийный список, подстановка шаблона вместе
 * с helper трея (`TRAY_HELPER` для `$PLUGINSDIR`), поиск makensis,
 * необязательная подпись DCS_SIGN_CMD и интеграционная сборка PE-установщика с
 * makensis (7z-листинг проверяет состав payload и helper в `$PLUGINSDIR`;
 * встроенный uninstall.exe проверяется по шаблону: 7-Zip < 26 его не показывает).
 */

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = join(HERE, '..', '..');
const template = readFileSync(
  join(ROOT, 'scripts', 'l2', 'installer.nsi'),
  'utf8',
);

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
  mkdirSync(join(kit, 'docs'), { recursive: true });
  writeFileSync(join(kit, 'docs', 'lan.md'), 'fake lan\n');
  return kit;
}

function toolAvailable(command: string, args: string[]): boolean {
  const result = spawnSync(command, args, { stdio: 'ignore' });
  return !result.error && result.status === 0;
}

const makensis = (() => {
  try {
    return findMakensis();
  } catch {
    return null;
  }
})();
const sevenZip = ['7z', '7za'].find((bin) => toolAvailable(bin, ['i'])) ?? null;

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('L2 installer: сборщик, манифест, makensis и подпись', () => {
  it('validateKitDir требует обязательные файлы и отвергает data/', () => {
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

    const noTray = makeKit(makeTempDir('dcs-l2-kit-tray-'));
    rmSync(join(noTray, 'dcs-tray.exe'));
    expect(() => validateKitDir(noTray)).toThrow(
      /нет обязательных файлов.*dcs-tray\.exe/,
    );

    const withData = makeKit(makeTempDir('dcs-l2-kit-data-'));
    mkdirSync(join(withData, 'data'));
    writeFileSync(join(withData, 'data', 'users.json'), '{}');
    expect(() => validateKitDir(withData)).toThrow(/data\//);
  });

  it('buildPayloadManifest: файлы F|, папки D| глубже первыми, без data', () => {
    const root = makeTempDir('dcs-l2-manifest-');
    const kit = makeKit(root);
    expect(REQUIRED_KIT_FILES).toContain('desktop-uninstall.mjs');
    const payload = buildPayloadManifest(kit);
    expect(payload.files).toContain('server.js');
    expect(payload.files).toContain('desktop-ops.mjs');
    expect(payload.files).toContain('desktop-uninstall.mjs');
    expect(payload.files).toContain('lan-access.cmd');
    expect(payload.files).toContain('runtime\\node.exe');
    expect(payload.files).toContain('docs\\lan.md');
    expect(payload.files).not.toContain('data');
    expect(payload.files.join('\n')).not.toContain('data');
    expect(payload.dirs).toContain('docs');
    expect(payload.dirs).toContain('runtime');
    // Родительские папки идут после вложенных (глубже первыми).
    expect(payload.dirs.indexOf('runtime')).toBeGreaterThan(
      payload.dirs.indexOf('docs'),
    );
    expect(payload.manifest).toContain('F|server.js');
    expect(payload.manifest).toContain('F|lan-access.cmd');
    expect(payload.manifest).toContain('D|docs');
    // Аварийный список (если манифест удалили) не содержит data.
    expect(payload.uninstallFallback).toContain('Delete "$INSTDIR\\server.js"');
    expect(payload.uninstallFallback).not.toContain('data');
    expect(payload.uninstallFallback).toContain('lan-access.cmd');
    expect(payload.bytes).toBeGreaterThan(0);
  });

  it('renderInstallerScript подставляет значения и падает на пропуске', () => {
    const base = {
      template,
      payloadGlob: '/tmp/kit/*',
      outPath: '/tmp/setup.exe',
      iconFile: '/tmp/icon.ico',
      trayHelper: '/tmp/dcs-tray.exe',
      lanHelper: '/tmp/lan-access.cmd',
      manifestFile: '/tmp/manifest.txt',
    };
    const script = renderInstallerScript({
      ...base,
      version: '0.57.0-rc.5',
      estimatedSizeKb: 1234,
      customUninstallFallback: '      Delete "$INSTDIR\\server.js"',
    });
    expect(script).toContain('!define VERSION "0.57.0-rc.5"');
    expect(script).toContain('!define VERSION4 "0.57.0.0"');
    expect(script).toContain('!define PAYLOAD_GLOB "/tmp/kit/*"');
    expect(script).toContain('!define OUT_FILE "/tmp/setup.exe"');
    expect(script).toContain('!define TRAY_HELPER "/tmp/dcs-tray.exe"');
    expect(script).toContain('!define LAN_HELPER "/tmp/lan-access.cmd"');
    expect(script).toContain('!define ESTIMATED_SIZE_KB "1234"');
    expect(script).toContain('Delete "$INSTDIR\\server.js"');
    expect(
      script.match(/WriteUninstaller "\$DCS_STAGING\\uninstall\.exe"/g),
    ).toHaveLength(2);
    expect(script).not.toMatch(/\{\{[A-Z0-9_]+\}\}/);
    expect(() =>
      renderInstallerScript({ ...base, outPath: '', version: '0.57.0' }),
    ).toThrow(/не задан outPath/);
    expect(() =>
      renderInstallerScript({ ...base, trayHelper: '', version: '0.57.0' }),
    ).toThrow(/не задан trayHelper/);
    expect(() => renderInstallerScript({ ...base, version: 'bad' })).toThrow(
      /не в формате X\.Y\.Z/,
    );
  });

  it('findMakensis: DCS_MAKENSIS важнее PATH, ошибка объясняет установку', () => {
    const seen: string[] = [];
    const bin = findMakensis({
      env: { DCS_MAKENSIS: '/opt/makensis', NODE_ENV: 'test' },
      probe: (command: string) => {
        seen.push(command);
        return command === '/opt/makensis';
      },
    });
    expect(bin).toBe('/opt/makensis');
    expect(seen).toEqual(['/opt/makensis']);
    expect(() =>
      findMakensis({ env: { NODE_ENV: 'test' }, probe: () => false }),
    ).toThrow(/не найден makensis.*apt-get install -y nsis/);
  });

  it('signInstaller: без DCS_SIGN_CMD не подписывает, с командой — вызывает её с путём', () => {
    const root = makeTempDir('dcs-l2-sign-');
    const exe = join(root, 'setup.exe');
    writeFileSync(exe, 'MZ-fake-setup');
    const helper = join(root, 'sign-helper.cjs');
    writeFileSync(
      helper,
      "require('node:fs').appendFileSync(process.argv[2], 'SIGNED');\n",
    );

    const logs: string[] = [];
    const unsigned = signInstaller({
      exePath: exe,
      signCommand: '',
      log: (line: string) => logs.push(line),
    });
    expect(unsigned.signed).toBe(false);
    expect(logs.join('\n')).toContain('DCS_SIGN_CMD не задан');
    expect(logs.join('\n')).toContain('не подписан');

    const signed = signInstaller({
      exePath: exe,
      signCommand: `"${process.execPath}" "${helper}" {file}`,
      log: (line: string) => logs.push(line),
    });
    expect(signed.signed).toBe(true);
    expect(readFileSync(exe, 'utf8')).toBe('MZ-fake-setupSIGNED');
    expect(logs.join('\n')).toContain('DCS_SIGN_CMD выполнен');
    // Команда подписи может содержать пароль сертификата и в лог не попадает.
    expect(logs.join('\n')).not.toContain('sign-helper');

    expect(() =>
      signInstaller({
        exePath: exe,
        signCommand: `"${process.execPath}" -e "process.exit(3)"`,
      }),
    ).toThrow(/DCS_SIGN_CMD завершился с кодом 3/);
  });

  it('buildWindowsInstaller собирает PE-setup из комплекта (нужен makensis)', (ctx) => {
    if (makensis === null) {
      ctx.skip(
        'makensis не установлен в окружении — интеграционная сборка пропущена',
      );
      return;
    }
    const root = makeTempDir('dcs-l2-build-');
    const kit = makeKit(root);
    const out = join(root, 'dcs-0.57.0-win-x64-setup.exe');
    const logs: string[] = [];
    const report = buildWindowsInstaller({
      kitDir: kit,
      outPath: out,
      version: '0.57.0',
      makensis: makensis ?? undefined,
      signCommand: '',
      log: (line: string) => logs.push(line),
      verbose: false,
    });
    const bytes = readFileSync(out);
    expect(bytes.subarray(0, 2).toString()).toBe('MZ');
    expect(report.path).toBe(out);
    expect(report.size).toBe(bytes.length);
    expect(report.sha256).toBe(
      createHash('sha256').update(bytes).digest('hex'),
    );
    expect(report.signed).toBe(false);
    expect(report.files).toBeGreaterThan(REQUIRED_KIT_FILES.length);
    expect(logs.join('\n')).toContain('не подписан');
    if (sevenZip !== null) {
      const listing = spawnSync(sevenZip, ['l', '-ba', out], {
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
      });
      expect(listing.status).toBe(0);
      const entries = listing.stdout
        .split(/\r?\n/)
        .map((row) => row.trim().split(/\s+/).at(-1) ?? '')
        .filter(Boolean);
      // NSIS складывает файлы секции в служебный каталог вида `$_13_/`;
      // сравниваем имена без этого префикса, не завязываясь на его номер.
      const payload = entries.map((entry) => entry.replace(/^\$_\d+_\//, ''));
      // 7-Zip < 26 не показывает NSIS uninstaller в листинге; его наличие
      // проверяют WriteUninstaller-тесты шаблона и установочный smoke.
      for (const required of [
        'start.cmd',
        'runtime/node.exe',
        'dcs-tray.exe',
        'lan-access.cmd',
        '.dcs-installed-files.txt',
        'server.js',
      ]) {
        expect(payload, required).toContain(required);
      }
      // Helper для --shutdown/--allow-lan лежит отдельно в $PLUGINSDIR:
      // установленный helper старой версии может не понимать --report-running.
      expect(entries).toContain('$PLUGINSDIR/dcs-tray.exe');
      expect(
        payload.some((entry) => entry === 'data' || entry.startsWith('data/')),
      ).toBe(false);
    } else {
      expect(existsSync(out)).toBe(true);
    }
  });
});
