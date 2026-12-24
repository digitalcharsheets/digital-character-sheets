#!/usr/bin/env node
/**
 * Собрать компактный «фейковый kit» для Windows-smoke трея:
 *
 *   scripts/wintray/build/win11-smoke/fake-kit/
 *     dcs-tray.exe        — собранный трей (build-wintray.mjs)
 *     launcher.mjs        — копия fake-agent.mjs (NDJSON-заглушка агента)
 *     runtime/node.exe    — настоящий Node из кэша win-x64 (нужен для запуска
 *                           launcher.mjs и как «сервер»-заглушка)
 *     package.json        — только версия для hello/state
 *   scripts/wintray/build/win11-smoke/fake-kit.zip — то же для push на Win11
 *
 * Настоящий Next/агент не нужны: сценарий проверяет трей (окно/иконка/меню/
 * команды/Job Object/выход), а не приложение. Реальный kit собирает release.
 *
 * Запуск (из корня репозитория):
 *   node scripts/wintray/tests/windows/prepare-fake-kit.mjs
 *   node scripts/wintray/tests/windows/prepare-fake-kit.mjs --node /path/to/node.exe
 *
 * Node.exe ищется в `--node`, `WIN_NODE_EXE` или в кэше win-x64 комплектов
 * (`../DigitalCharsheets-workspace/.temp/rel-*\/dcs-*-win-x64.zip`, через
 * `unzip`). Для zip нужен `python3` (или `zip`); `--no-zip` пропускает упаковку.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '../../../..');
const WORKSPACE_ROOT = resolve(REPO_ROOT, '../DigitalCharsheets-workspace');
const WINTRAY_DIR = resolve(REPO_ROOT, 'scripts/wintray');
const DEFAULT_OUT = join(WINTRAY_DIR, 'build', 'win11-smoke');
const BUILD_SCRIPT = join(WINTRAY_DIR, 'build-wintray.mjs');
const FAKE_AGENT = join(HERE, 'fake-agent.mjs');

function parseArgs(argv) {
  const options = {
    node: process.env.WIN_NODE_EXE || '',
    out: DEFAULT_OUT,
    zip: '',
    noZip: false,
    skipBuild: false,
    build: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--node') {
      options.node = argv[++i] ?? '';
    } else if (arg === '--out') {
      options.out = resolve(argv[++i] ?? '');
    } else if (arg === '--zip') {
      options.zip = resolve(argv[++i] ?? '');
    } else if (arg === '--no-zip') {
      options.noZip = true;
    } else if (arg === '--skip-build') {
      options.skipBuild = true;
    } else if (arg === '--build') {
      options.build = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Использование: node scripts/wintray/tests/windows/prepare-fake-kit.mjs ' +
          '[--node <node.exe>] [--out <dir>] [--zip <file>] [--no-zip] [--build] [--skip-build]',
      );
      process.exit(0);
    } else {
      console.error(`Неизвестный аргумент: ${arg}`);
      process.exit(64);
    }
  }
  if (!options.zip) options.zip = join(options.out, 'fake-kit.zip');
  return options;
}

function fail(message) {
  console.error(`Ошибка подготовки фейкового kit: ${message}`);
  process.exit(1);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: options.encoding ?? 'utf8',
    maxBuffer: 512 * 1024 * 1024,
    ...options,
  });
  if (result.error) {
    return { status: null, error: result.error, stdout: '', stderr: '' };
  }
  return result;
}

function runTrayBuild() {
  console.log('Сборка dcs-tray.exe через build-wintray.mjs...');
  const result = run(process.execPath, [BUILD_SCRIPT], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    fail(`build-wintray.mjs завершился с кодом ${result.status}`);
  }
}

function loadTrayExe(options) {
  const exe = join(WINTRAY_DIR, 'build', 'dcs-tray.exe');
  if (options.build || (!existsSync(exe) && !options.skipBuild)) {
    runTrayBuild();
  }
  // Сборка атомарная (tmp + rename), но если exe удалили между проверкой и
  // чтением (параллельная сборка/очистка) — один раз пересобираем.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const buffer = readFileSync(exe);
      if (
        buffer.length < 100 * 1024 ||
        buffer[0] !== 0x4d ||
        buffer[1] !== 0x5a
      ) {
        fail(`${exe} не похож на PE-файл (MZ, >100 КБ)`);
      }
      return { buffer, path: exe };
    } catch (error) {
      if (attempt === 0 && !options.skipBuild) {
        runTrayBuild();
        continue;
      }
      fail(
        `нет ${exe}: ${error.message}. Соберите трей: ` +
          'node scripts/wintray/build-wintray.mjs (или уберите --skip-build)',
      );
    }
  }
  return null;
}

function findNodeFromCache() {
  const tempRoot = join(WORKSPACE_ROOT, '.temp');
  if (!existsSync(tempRoot)) return null;
  const candidates = [];
  for (const entry of readdirSync(tempRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('rel-')) continue;
    const dir = join(tempRoot, entry.name);
    let files = [];
    try {
      files = readdirSync(dir);
    } catch {
      continue;
    }
    for (const file of files) {
      if (/^dcs-.*-win-x64\.zip$/.test(file)) {
        const zipPath = join(dir, file);
        candidates.push({ path: zipPath, mtime: statSync(zipPath).mtimeMs });
      }
    }
  }
  candidates.sort((a, b) => b.mtime - a.mtime);
  if (candidates.length === 0) return null;
  const unzip = run('unzip', ['-v']);
  if (unzip.status === null || unzip.status !== 0) {
    return { error: 'unzip не найден, а node.exe в кэше лежит внутри zip' };
  }
  for (const candidate of candidates) {
    const result = run('unzip', ['-p', candidate.path, '*/runtime/node.exe'], {
      encoding: 'buffer',
    });
    if (result.status === 0 && result.stdout.length > 10 * 1024 * 1024) {
      return { buffer: result.stdout, source: candidate.path };
    }
  }
  return { error: 'в кэше не найден runtime/node.exe' };
}

function resolveNode(options, outDir) {
  if (options.node) {
    if (!existsSync(options.node)) fail(`--node: нет файла ${options.node}`);
    const data = readFileSync(options.node);
    if (
      data.length < 10 * 1024 * 1024 ||
      data[0] !== 0x4d ||
      data[1] !== 0x5a
    ) {
      fail(`--node: ${options.node} не похож на Windows node.exe (MZ, >10 МБ)`);
    }
    return {
      buffer: data,
      source: options.node,
      note: 'передан через --node/WIN_NODE_EXE',
    };
  }
  const cached = findNodeFromCache();
  if (cached && cached.buffer) {
    const extracted = join(outDir, 'node.exe');
    writeFileSync(extracted, cached.buffer);
    return {
      buffer: cached.buffer,
      source: cached.source,
      note: 'извлечён из кэша win-x64 комплекта',
    };
  }
  const reason = cached?.error ?? 'кэш win-x64 комплектов не найден';
  fail(
    `не найден runtime/node.exe (${reason}). Укажите --node /path/to/node.exe ` +
      '(например, распакуйте runtime/node.exe из win-x64 zip) или задайте WIN_NODE_EXE.',
  );
  return null;
}

function makeZip(outDir, zipPath, kitName) {
  if (existsSync(zipPath)) rmSync(zipPath, { force: true });
  const zipCli = run('zip', ['-v']);
  if (zipCli.status === 0) {
    const result = run('zip', ['-r', '-q', '-9', zipPath, kitName], {
      cwd: outDir,
    });
    if (result.status === 0 && existsSync(zipPath)) return 'zip';
  }
  const py = run('python3', ['--version']);
  if (py.status === 0) {
    const result = run('python3', ['-m', 'zipfile', '-c', zipPath, kitName], {
      cwd: outDir,
    });
    if (result.status === 0 && existsSync(zipPath)) return 'python3 zipfile';
    return { error: `${result.stderr || result.stdout || ''}` };
  }
  return { error: 'нет ни zip, ни python3' };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const tray = loadTrayExe(options);
  const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));

  const outDir = options.out;
  const kitDir = join(outDir, 'fake-kit');
  rmSync(kitDir, { recursive: true, force: true });
  mkdirSync(join(kitDir, 'runtime'), { recursive: true });
  mkdirSync(outDir, { recursive: true });

  const node = resolveNode(options, outDir);
  writeFileSync(join(kitDir, 'dcs-tray.exe'), tray.buffer);
  copyFileSync(FAKE_AGENT, join(kitDir, 'launcher.mjs'));
  writeFileSync(join(kitDir, 'runtime', 'node.exe'), node.buffer);
  writeFileSync(
    join(kitDir, 'package.json'),
    `${JSON.stringify(
      {
        name: 'dcs-wintray-fake-kit',
        version: pkg.version,
        private: true,
        description:
          'Fake kit for dcs-tray Windows smoke (launcher.mjs is a protocol stub)',
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  writeFileSync(
    join(kitDir, 'README.txt'),
    [
      'Fake kit for dcs-tray Windows smoke tests.',
      'launcher.mjs is a protocol stub (fake-agent.mjs), not the real agent.',
      'runtime/node.exe is only used to run the stub and its dummy child.',
      `version: ${pkg.version}`,
      '',
    ].join('\r\n'),
    'utf8',
  );
  // Убираем временный node.exe, если он извлекался в outDir (уже скопирован).
  rmSync(join(outDir, 'node.exe'), { force: true });

  const trayHash = createHash('sha256')
    .update(readFileSync(join(kitDir, 'dcs-tray.exe')))
    .digest('hex');
  const nodeHash = createHash('sha256').update(node.buffer).digest('hex');

  console.log(`Фейковый kit: ${kitDir}`);
  console.log(
    `  dcs-tray.exe  ${statSync(join(kitDir, 'dcs-tray.exe')).size} Б, sha256 ${trayHash.slice(0, 16)}…`,
  );
  console.log(
    `  runtime/node.exe  ${node.buffer.length} Б, sha256 ${nodeHash.slice(0, 16)}… (${node.note})`,
  );
  console.log(`  источник node.exe: ${node.source}`);

  if (!options.noZip) {
    const zipped = makeZip(outDir, options.zip, 'fake-kit');
    if (typeof zipped === 'string') {
      const zipHash = createHash('sha256')
        .update(readFileSync(options.zip))
        .digest('hex');
      console.log(
        `Архив для Windows: ${options.zip} (${statSync(options.zip).size} Б, sha256 ${zipHash.slice(0, 16)}…; ${zipped})`,
      );
    } else {
      console.warn(
        `Не удалось собрать zip (${zipped.error}); kit лежит в ${kitDir}. ` +
          'Установите zip/python3 или упакуйте каталог вручную.',
      );
    }
  }
  console.log('');
  console.log('Дальше (пример для win11-stand):');
  console.log(
    `  tools/win11-stand/win11-stand.sh push ${options.zip} '%TEMP%\\dcs-win11-stand\\fake-kit.zip'`,
  );
  console.log(
    '  tools/win11-stand/win11-stand.sh exec --file scripts/wintray/tests/windows/win11-smoke.ps1 ' +
      `-KitZip '%TEMP%\\dcs-win11-stand\\fake-kit.zip'`,
  );
  console.log(
    '  (или одной командой: bash scripts/wintray/tests/windows/run-win11-smoke.sh)',
  );
}

main();
