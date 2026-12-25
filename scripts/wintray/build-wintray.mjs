#!/usr/bin/env node
/**
 * Сборка нативного трея dcs-tray.exe (C++17, Win32, без внешних библиотек и
 * runtime): x86_64-w64-mingw32-g++ + windres, статическая линковка CRT.
 *
 *   node scripts/wintray/build-wintray.mjs
 *
 * Вход: *.cpp/*.h, tray.rc, tray.manifest, assets/*.ico, package.json.
 * Выход: scripts/wintray/build/dcs-tray.exe + build/tray-version.h (версия и
 * издатель из package.json) + объектные файлы и ресурс.
 *
 * Почему MinGW, а не MSVC: поставка собирается на Linux/CI и не тянет
 * Visual Studio; C++-код использует Win32 CreateThread/CRITICAL_SECTION, а не
 * std::thread, поэтому win32-модель потоков компилятора подходит и не требует
 * winpthreads. Отсутствие компилятора — явная ошибка (не тихий пропуск).
 * После линковки PE проверяется verify-pe.mjs (x64, GUI-subsystem, импорты,
 * ресурсы, версия/издатель, per-monitor DPI манифест).
 *
 * Переопределение тулчейна: MINGW_CXX, MINGW_WINDRES (например, для
 * x86_64-w64-mingw32-g++-posix). Компилятор обязан быть x86_64-w64-mingw32
 * GCC >= 12; иначе — понятная ошибка.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  defaultExpectations,
  parseVersion,
  verifyTrayExe,
} from './verify-pe.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const BUILD_DIR = join(HERE, 'build');
const OBJ_DIR = join(BUILD_DIR, 'obj');
const EXE_PATH = join(BUILD_DIR, 'dcs-tray.exe');
// Линкуем во временный файл и переименовываем: читатель (fake-kit, тесты,
// параллельная сборка) никогда не видит отсутствующий/недописанный exe.
const EXE_TMP = join(BUILD_DIR, 'dcs-tray.exe.tmp');
const VERSION_HEADER = join(BUILD_DIR, 'tray-version.h');
const RESOURCE_OBJECT = join(BUILD_DIR, 'tray.res.o');

const SOURCES = [
  'json.cpp',
  'protocol.cpp',
  'strings.cpp',
  'win-util.cpp',
  'agent.cpp',
  'autostart.cpp',
  'picker.cpp',
  'language.cpp',
  'uninstall.cpp',
  'tray-app.cpp',
  'cli.cpp',
  'main.cpp',
];

const ASSETS = [
  'assets/app.ico',
  'assets/tray-neutral.ico',
  'assets/tray-running.ico',
  'assets/tray-stopped.ico',
  'assets/tray-degraded.ico',
  'assets/tray-error.ico',
  'tray.rc',
  'tray.manifest',
  'resource.h',
  'tray-constants.h',
  'version-info.h',
  ...SOURCES,
];

function fail(message) {
  console.error(`Ошибка сборки dcs-tray.exe: ${message}`);
  process.exit(1);
}

function runTool(tool, args, label, cwd = HERE) {
  const result = spawnSync(tool, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) {
    fail(
      `${label}: не удалось запустить ${tool} (${result.error.message}). ` +
        'Установите MinGW-w64 или задайте MINGW_CXX/MINGW_WINDRES.',
    );
  }
  return result;
}

function runToolAsync(tool, args, cwd = HERE) {
  return new Promise((resolvePromise) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let child;
    try {
      child = spawn(tool, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      resolvePromise({ status: null, stdout: '', stderr: error.message });
      return;
    }
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      resolvePromise({
        status: null,
        stdout,
        stderr: `${stderr}${error.message}`,
      });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      resolvePromise({ status: code, stdout, stderr });
    });
  });
}

/**
 * Компилировать файлы параллельно: один g++ на windows.h/STL занимает 1–4 с,
 * последовательная сборка — ~15 с, параллельная — ~4–5 с на 6 ядрах.
 */
async function compileSources(toolchain, commonFlags) {
  const results = new Array(SOURCES.length);
  let next = 0;
  const concurrency = Math.max(
    2,
    Math.min(SOURCES.length, os.availableParallelism?.() ?? 4),
  );
  const workers = Array.from({ length: concurrency }, async () => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= SOURCES.length) return;
      const source = SOURCES[index];
      const object = join(OBJ_DIR, source.replace(/\.cpp$/, '.o'));
      results[index] = {
        source,
        object,
        result: await runToolAsync(toolchain.cxx, [
          ...commonFlags,
          '-c',
          join(HERE, source),
          '-o',
          object,
        ]),
      };
    }
  });
  await Promise.all(workers);
  return results;
}

function findCompiler() {
  const cxx = process.env.MINGW_CXX || 'x86_64-w64-mingw32-g++';
  const windres = process.env.MINGW_WINDRES || 'x86_64-w64-mingw32-windres';

  const machine = runTool(cxx, ['-dumpmachine'], 'проверка компилятора');
  if (machine.status !== 0) {
    fail(
      `компилятор ${cxx} не найден или не работает. ` +
        'Установите MinGW-w64 (GCC 12, x86_64-w64-mingw32) или задайте ' +
        'MINGW_CXX/MINGW_WINDRES. Вывод: ' +
        `${(machine.stderr || machine.stdout || '').trim()}`,
    );
  }
  const target = machine.stdout.trim();
  if (!/^x86_64-w64-mingw32/.test(target)) {
    fail(
      `компилятор ${cxx} целится в ${target || '?'}, нужен x86_64-w64-mingw32 ` +
        '(x64 Windows; 32-битный PE не поддерживается).',
    );
  }
  const versionResult = runTool(cxx, ['-dumpversion'], 'версия компилятора');
  const versionText = versionResult.stdout.trim();
  const major = Number.parseInt(versionText.split('.')[0], 10);
  if (!Number.isFinite(major) || major < 12) {
    fail(
      `GCC ${versionText || '?'} слишком старый: нужен GCC >= 12 ` +
        '(проверено на 12-win32), иначе возможны отличия в C++17/PE.',
    );
  }
  const verbose = runTool(cxx, ['-v'], 'thread model компилятора');
  const threadModel =
    /Thread model:\s*(\S+)/.exec(`${verbose.stderr}\n${verbose.stdout}`)?.[1] ??
    'неизвестно';

  const windresVersion = runTool(windres, ['--version'], 'проверка windres');
  if (windresVersion.status !== 0) {
    fail(
      `windres ${windres} не найден или не работает. ` +
        'Установите MinGW-w64 или задайте MINGW_WINDRES. Вывод: ' +
        `${(windresVersion.stderr || windresVersion.stdout || '').trim()}`,
    );
  }
  return {
    cxx,
    windres,
    target,
    gccVersion: versionText,
    threadModel,
    windresVersion: (windresVersion.stdout || windresVersion.stderr || '')
      .trim()
      .split('\n')[0],
  };
}

/** Экранировать строку для C/RC-литерала (без кавычек). */
function escapeCLiteral(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/[\r\n]+/g, ' ');
}

function generateVersionHeader(pkg, expectations) {
  const numeric = parseVersion(pkg.version);
  const lines = [
    '// Сгенерировано scripts/wintray/build-wintray.mjs из package.json.',
    '// Не редактировать вручную: версия и издатель — единый источник package.json.',
    '#pragma once',
    '',
    `#define DCS_VERSION_MAJOR ${numeric.major}`,
    `#define DCS_VERSION_MINOR ${numeric.minor}`,
    `#define DCS_VERSION_PATCH ${numeric.patch}`,
    `#define DCS_VERSION_STRING "${escapeCLiteral(expectations.version)}"`,
    `#define DCS_VERSION_WSTRING L"${escapeCLiteral(expectations.version)}"`,
    `#define DCS_PUBLISHER "${escapeCLiteral(expectations.publisher)}"`,
    `#define DCS_PUBLISHER_W L"${escapeCLiteral(expectations.publisher)}"`,
    `#define DCS_PRODUCT_NAME "${escapeCLiteral(expectations.productName)}"`,
    `#define DCS_PRODUCT_NAME_W L"${escapeCLiteral(expectations.productName)}"`,
    `#define DCS_FILE_DESCRIPTION "Digital Character Sheets Tray"`,
    '',
  ];
  writeFileSync(VERSION_HEADER, lines.join('\n'), 'utf8');
}

async function main() {
  for (const asset of ASSETS) {
    const path = join(HERE, asset);
    if (!existsSync(path)) {
      fail(`нет обязательного файла ${path}`);
    }
  }
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  } catch (error) {
    fail(`не удалось прочитать package.json: ${error.message}`);
  }
  const expectations = defaultExpectations(ROOT);
  if (!expectations.version || !expectations.publisher) {
    fail('в package.json нет version/author — нечего писать в ресурсы версии');
  }

  const toolchain = findCompiler();
  console.log(`Компилятор: ${toolchain.cxx} (GCC ${toolchain.gccVersion})`);
  console.log(`Цель: ${toolchain.target}; потоки: ${toolchain.threadModel}`);
  console.log(`windres: ${toolchain.windresVersion || toolchain.windres}`);
  console.log(
    `Версия: ${expectations.version}; издатель: ${expectations.publisher}; ` +
      `продукт: ${expectations.productName}`,
  );

  mkdirSync(OBJ_DIR, { recursive: true });
  rmSync(EXE_TMP, { force: true });
  rmSync(RESOURCE_OBJECT, { force: true });
  generateVersionHeader(pkg, expectations);

  // Ресурсы: иконки, манифест и VERSIONINFO через windres (препроцессор
  // подставляет DCS_* из build/tray-version.h).
  const windresArgs = [
    '-I',
    HERE,
    '-I',
    BUILD_DIR,
    '-i',
    join(HERE, 'tray.rc'),
    '-o',
    RESOURCE_OBJECT,
    '-O',
    'coff',
  ];
  const windresResult = runTool(toolchain.windres, windresArgs, 'windres');
  if (windresResult.status !== 0) {
    fail(
      `windres завершился с кодом ${windresResult.status}:\n` +
        `${windresResult.stderr || windresResult.stdout || ''}`,
    );
  }

  const commonFlags = [
    '-std=c++17',
    '-O2',
    '-Wall',
    '-Wextra',
    '-DUNICODE',
    '-D_UNICODE',
    '-DWIN32_LEAN_AND_MEAN',
    '-DNOMINMAX',
    '-D_WIN32_WINNT=0x0A00',
    '-DWINVER=0x0A00',
    '-finput-charset=UTF-8',
    '-ffunction-sections',
    '-fdata-sections',
    '-municode',
    '-mwindows',
    '-I',
    HERE,
    '-I',
    BUILD_DIR,
  ];
  const compiled = await compileSources(toolchain, commonFlags);
  const failed = compiled.filter((entry) => entry.result.status !== 0);
  for (const entry of compiled) {
    if ((entry.result.stderr || '').trim() !== '') {
      console.log(`[${entry.source}] ${entry.result.stderr.trim()}`);
    }
  }
  if (failed.length > 0) {
    fail(
      'компиляция не удалась:\n' +
        failed
          .map(
            (entry) =>
              `  ${entry.source} (код ${entry.result.status}):\n${entry.result.stderr || entry.result.stdout || ''}`,
          )
          .join('\n'),
    );
  }
  const objects = compiled.map((entry) => entry.object);

  const linkArgs = [
    '-municode',
    '-mwindows',
    '-static',
    '-static-libgcc',
    '-static-libstdc++',
    '-Wl,--subsystem,windows',
    '-Wl,--major-subsystem-version,6',
    '-Wl,--minor-subsystem-version,1',
    '-Wl,--gc-sections',
    '-s',
    '-o',
    EXE_TMP,
    ...objects,
    RESOURCE_OBJECT,
    '-lcomctl32',
    '-lshell32',
    '-lole32',
    '-luuid',
    '-luser32',
    '-lgdi32',
    '-ladvapi32',
  ];
  const linkResult = runTool(toolchain.cxx, linkArgs, 'линковка');
  if (linkResult.status !== 0) {
    fail(
      `линковка не удалась (код ${linkResult.status}):\n` +
        `${linkResult.stderr || linkResult.stdout || ''}`,
    );
  }
  if (!existsSync(EXE_TMP)) fail(`после линковки нет ${EXE_TMP}`);

  const report = verifyTrayExe(EXE_TMP, expectations);
  if (!report.ok) {
    rmSync(EXE_TMP, { force: true });
    fail(
      'PE не прошёл проверку:\n' +
        report.errors.map((error) => `  - ${error}`).join('\n'),
    );
  }
  // Атомарная замена готового PE: старая версия остаётся до успешной проверки.
  renameSync(EXE_TMP, EXE_PATH);
  const buffer = readFileSync(EXE_PATH);
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  const size = statSync(EXE_PATH).size;
  console.log(
    `Собрано: ${EXE_PATH} (${size} байт, sha256 ${sha256.slice(0, 16)}…)`,
  );
  console.log(
    `PE: ${report.info.subsystem === 2 ? 'GUI' : '?'}, machine x64, ` +
      `импорты: ${(report.info.imports ?? []).join(', ')}`,
  );
  console.log(
    `Ресурсы: иконок ${report.info.resources?.icons ?? 0}, ` +
      `версия ${report.info.version?.strings?.FileVersion ?? '?'}, ` +
      `манифест PerMonitorV2=${report.info.manifest?.dpiAwareness ? 'да' : 'нет'}`,
  );
}

await main();
