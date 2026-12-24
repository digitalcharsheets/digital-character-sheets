#!/usr/bin/env node
/**
 * ─── LANDMARK: RELEASE ARCHIVE ──────────────────────────────────────────────
 * Собирает автономный релизный архив: `next build` с `output: 'standalone'`,
 * затем `dcs-<version>/` с `server.js`, статикой, `public/`, операторским
 * набором `ops/` и документацией для запуска. Архивный `README.md` и
 * `RUNNING.md` рендерятся из шаблонов `scripts/release/templates/` (с версией,
 * коммитом и датой сборки), а не копируются из dev-README; `ops/` собирается
 * из `scripts/` по `ARCHIVE_OPS_SOURCES`. Перед упаковкой link-check проверяет
 * ссылки, команды и упоминания файлов в операторских документах. На выходе —
 * `.tar.gz`, `.zip` и `SHA256SUMS`.
 *
 * С флагом `--kits` после L0-архивов собираются L1-комплекты (win-x64,
 * mac-arm64, linux-x64): к payload добавляется закреплённый Node.js из
 * `scripts/runtime.json`, а сами комплекты входят в `SHA256SUMS` и подпись.
 * Кэш рантайма — `RUNTIME_CACHE` или `--runtime-cache DIR` (по умолчанию
 * `.cache/runtime`).
 *
 * Запуск: `node scripts/release.mjs` (сборка) или
 * `node scripts/release.mjs --skip-build` (готовый `.next`).
 * `--kits` — дополнительно собрать L1-комплекты; `--installer` — дополнительно
 * собрать L2 Windows x64 установщик `dcs-<version>-win-x64-setup.exe` (NSIS,
 * per-user, из комплекта win-x64; `scripts/l2/`, нужен `makensis`/NSIS 3;
 * необязательная подпись — `DCS_SIGN_CMD`); `--runtime-cache DIR` — каталог
 * кэша Node.js.
 * Требуется Node.js >= 22.12; для zip — `zip` или Python 3; для комплектов —
 * ещё `tar` и (для zip) `python3`/`zip`.
 */
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildWindowsInstaller } from './l2/build-windows-installer.mjs';
import {
  ARCHIVE_COPIED_FILES,
  ARCHIVE_GENERATED_DOCS,
  ARCHIVE_LAUNCHER_SOURCES,
  ARCHIVE_OPS_FILES,
  ARCHIVE_OPS_SOURCES,
  renderArchiveDocs,
} from './release/archive-docs.mjs';
import { checkArchiveLinks } from './release/archive-links.mjs';
import {
  assertComplete,
  collectLicenseBundle,
  LicenseBundleError,
} from './release/licenses.mjs';
import {
  buildKits,
  formatSha256Sums,
  loadRuntimeManifest,
} from './release/runtime.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const folder = `dcs-${version}`;
const distDir = join(root, 'dist');
const stageDir = join(distDir, folder);
const skipBuild = process.argv.includes('--skip-build');
const withKits = process.argv.includes('--kits');
const withInstaller = process.argv.includes('--installer');

function fail(message) {
  console.error(`release: ${message}`);
  process.exit(1);
}

/** Значение флага `--flag VALUE` / `--flag=VALUE`; без значения — ошибка. */
function optionValue(flag) {
  for (let index = 0; index < process.argv.length; index += 1) {
    const arg = process.argv[index];
    if (arg === flag) {
      const value = process.argv[index + 1];
      if (!value || value.startsWith('--')) {
        fail(`${flag} требует значение — путь к каталогу кэша рантайма`);
      }
      return value;
    }
    if (arg.startsWith(`${flag}=`)) {
      const value = arg.slice(flag.length + 1);
      if (!value) {
        fail(`${flag} требует значение — путь к каталогу кэша рантайма`);
      }
      return value;
    }
  }
  return undefined;
}

const runtimeCacheArg = optionValue('--runtime-cache');
if (process.argv.includes('--sfx')) {
  fail(
    '--sfx удалён: Windows ставится NSIS-установщиком, используйте --installer',
  );
}
if (withInstaller && !withKits) {
  fail(
    '--installer требует --kits: установщик собирается из L1-комплекта win-x64',
  );
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error) fail(`${command}: ${result.error.message}`);
  if (result.status !== 0) fail(`${command} exited with ${result.status}`);
}

function gitCommit() {
  const result = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
  });
  return result.status === 0 ? result.stdout.trim() : '';
}

const releaseCommit = process.env.DCS_GIT_COMMIT?.trim() || gitCommit();
const buildDate =
  process.env.DCS_BUILD_DATE?.trim() || new Date().toISOString();

/*
  Состав архива, операторские документы и ops-исходники проверяем до сборки
  и очистки dist: отсутствие docs/lan.md, приватного пресета, бэкапа,
  data-upgrade или unit должно падать с понятным сообщением до `next build` и
  до удаления прошлых архивов, а не после.
*/
const archiveSourceFiles = [
  ...ARCHIVE_COPIED_FILES,
  ...ARCHIVE_OPS_SOURCES.map((entry) => entry.source),
  ...ARCHIVE_LAUNCHER_SOURCES.map((entry) => entry.source),
];
const missingArchiveSources = archiveSourceFiles.filter(
  (relative) => !existsSync(join(root, relative)),
);
if (missingArchiveSources.length > 0) {
  fail(
    `в репозитории нет файлов для архива: ${missingArchiveSources.join(', ')}; ` +
      'подготовьте docs/lan.md, .env.example, приватный пресет, ops-скрипты и unit',
  );
}

/*
  Манифест рантайма проверяем до сборки и очистки dist: опечатка в версии,
  URL или SHA-256 должна ронять `--kits` сразу, а не после `next build` и
  удаления прошлых архивов.
*/
let runtimeManifest = null;
if (withKits) {
  try {
    runtimeManifest = loadRuntimeManifest(root);
  } catch (error) {
    fail(
      `L1-комплекты: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/*
  L1/L2: нативный трей собирается до `next build` и до очистки dist. Без
  MinGW-w64 это явная ошибка сборки (не тихий пропуск): win-x64 kit без
  dcs-tray.exe неполон. L0-архив трей не требует.
*/
let trayExePath = null;
if (withKits) {
  const trayScript = join(root, 'scripts', 'wintray', 'build-wintray.mjs');
  if (!existsSync(trayScript)) {
    fail(
      'L1/L2: нет scripts/wintray/build-wintray.mjs (нужен для dcs-tray.exe)',
    );
  }
  console.log('release: сборка dcs-tray.exe (MinGW-w64)');
  const trayBuild = spawnSync(process.execPath, [trayScript], {
    cwd: root,
    stdio: 'inherit',
  });
  if (trayBuild.error) {
    fail(`dcs-tray.exe: сборщик не запущен: ${trayBuild.error.message}`);
  }
  if (trayBuild.status !== 0) {
    fail(
      `dcs-tray.exe не собран (код ${trayBuild.status}): установите MinGW-w64 ` +
        '(g++-mingw-w64-x86-64, windres) или проверьте scripts/wintray/README.md',
    );
  }
  trayExePath = join(root, 'scripts', 'wintray', 'build', 'dcs-tray.exe');
  if (!existsSync(trayExePath)) {
    fail(`dcs-tray.exe не найден после сборки: ${trayExePath}`);
  }
}

let archiveDocs;
try {
  archiveDocs = renderArchiveDocs({
    version,
    commit: releaseCommit || 'unknown',
    buildDate,
  });
} catch (error) {
  fail(
    `не удалось собрать архивные документы: ${
      error instanceof Error ? error.message : String(error)
    }`,
  );
}

if (!skipBuild) {
  console.log(
    `release: building ${version}${releaseCommit ? ` at ${releaseCommit.slice(0, 7)}` : ''}`,
  );
  run('npm', ['run', 'build'], {
    cwd: root,
    env: {
      ...process.env,
      DCS_GIT_COMMIT: releaseCommit,
      DCS_BUILD_DATE: buildDate,
    },
  });
}

const standalone = join(root, '.next', 'standalone');
const staticDir = join(root, '.next', 'static');
if (!existsSync(join(standalone, 'server.js'))) {
  fail(
    'нет .next/standalone/server.js — проверьте output: "standalone" и сборку',
  );
}
if (!existsSync(staticDir)) fail('нет .next/static — сборка неполная');

/*
  next build кладёт в `.next/standalone` не только сервер, но и корень
  проекта: `.git`, `data` с секретами, `tests`, `src`. Для архива нужны
  только `server.js`, `package.json`, `node_modules` и `.next`; остальное
  удаляем до копирования.
*/
for (const entry of readdirSync(standalone, { withFileTypes: true })) {
  if (
    !['server.js', 'package.json', 'node_modules', '.next'].includes(entry.name)
  ) {
    rmSync(join(standalone, entry.name), { recursive: true, force: true });
  }
}

console.log(`release: staging ${folder}`);
rmSync(distDir, { recursive: true, force: true });
mkdirSync(stageDir, { recursive: true });

/*
  Копируем только работающий standalone, а не весь каталог: Next кладёт туда
  трассированные файлы проекта (`.git`, `data`, `tests`, `src`), включая
  секреты. Архив обязан содержать server.js, его node_modules, серверные
  чанки, статику и public.
*/
const nextOut = join(standalone, '.next');
const nextServer = join(nextOut, 'server');
if (!existsSync(nextServer)) fail('нет .next/standalone/.next/server');

cpSync(join(standalone, 'server.js'), join(stageDir, 'server.js'));
cpSync(join(standalone, 'package.json'), join(stageDir, 'package.json'));
cpSync(join(standalone, 'node_modules'), join(stageDir, 'node_modules'), {
  recursive: true,
});
cpSync(nextServer, join(stageDir, '.next', 'server'), { recursive: true });
for (const entry of readdirSync(nextOut, { withFileTypes: true })) {
  if (entry.isFile()) {
    cpSync(join(nextOut, entry.name), join(stageDir, '.next', entry.name));
  }
}

cpSync(staticDir, join(stageDir, '.next', 'static'), { recursive: true });
cpSync(join(root, 'public'), join(stageDir, 'public'), { recursive: true });

/*
  Документы и шаблоны конфигурации копируются по единому списку: он же
  проверяется до сборки и служит целями ссылок из RUNNING.md. Корневой
  README.md — dev-README репозитория — сюда не входит; архивный README
  рендерится ниже из шаблона.
*/
for (const relative of ARCHIVE_COPIED_FILES) {
  const target = join(stageDir, relative);
  mkdirSync(dirname(target), { recursive: true });
  cpSync(join(root, relative), target);
}

/*
  Операторский набор `ops/`: в репозитории у скриптов и unit свои имена и
  каталоги, в архив они ложатся под операторскими путями из RUNNING.md.
  Источник и цель берутся из одного списка (ARCHIVE_OPS_SOURCES), чтобы
  копирование, проверка состава и link-check не разъехались.
*/
for (const { source, target } of ARCHIVE_OPS_SOURCES) {
  const targetPath = join(stageDir, target);
  mkdirSync(dirname(targetPath), { recursive: true });
  cpSync(join(root, source), targetPath);
}

/*
  Лаунчер и обёртки запуска: в L0-архиве они работают с установленным Node.js,
  в L1-комплекте обёртки предпочитают `runtime/`. start.command/start.sh
  должны быть исполняемыми в архиве; zip-шаг сохраняет режим файла.
*/
for (const { source, target } of ARCHIVE_LAUNCHER_SOURCES) {
  const targetPath = join(stageDir, target);
  mkdirSync(dirname(targetPath), { recursive: true });
  cpSync(join(root, source), targetPath);
}
for (const target of ['start.command', 'start.sh']) {
  chmodSync(join(stageDir, target), 0o755);
}

// LAN-режим: start.js подключает шим рядом с собой, а не из scripts/.
cpSync(
  join(root, 'scripts', 'lan-edge-shim.cjs'),
  join(stageDir, 'lan-edge-shim.cjs'),
);

const keysSource = join(root, 'keys');
if (existsSync(join(keysSource, 'release-signing.pub'))) {
  mkdirSync(join(stageDir, 'keys'), { recursive: true });
  for (const file of ['release-signing.pub', 'allowed_signers', 'README.md']) {
    if (existsSync(join(keysSource, file))) {
      cpSync(join(keysSource, file), join(stageDir, 'keys', file));
    }
  }
}

const forbidden = [
  'data',
  '.git',
  '.env',
  '.env.local',
  '.env.production',
  'dcs.config.json',
  'tests',
  'src',
  'scripts',
  'vendor',
  'playwright-report',
  'test-results',
];
for (const name of forbidden) {
  if (existsSync(join(stageDir, name))) {
    fail(`в архив попал запрещённый путь: ${name}`);
  }
}

/*
  README.md и RUNNING.md приходят из шаблонов: dev-README репозитория и старая
  короткая инструкция не описывают LAN, бэкап и управление архивом. Тексты
  уже отрендерены и провалидированы до сборки (renderArchiveDocs).
*/
writeFileSync(join(stageDir, 'README.md'), archiveDocs.readme);
writeFileSync(join(stageDir, 'RUNNING.md'), archiveDocs.running);

/*
  start.js архива: preflight Node, graceful shutdown и LAN-шим.
  Шаблон держим одной строкой-константой без подстановок, кроме коммита и
  даты: тест извлекает его из исходника, проверяет `node --check` и запускает
  с подменённой версией Node, чтобы preflight срабатывал до require server.
*/
const START_SCRIPT_TEMPLATE = `process.env.DCS_GIT_COMMIT ||= __DCS_GIT_COMMIT__;
process.env.DCS_BUILD_DATE ||= __DCS_BUILD_DATE__;
// Preflight до require('next/...'): standalone-сервер и его зависимости
// требуют Node.js >= 22.12 (package.json engines). На старом Node падение
// случилось бы позже и выглядело как ошибка модуля или синтаксиса внутри next.
const MIN_NODE_VERSION = '22.12';
const nodeParts = String(process.versions.node || '')
  .replace(/^v/, '')
  .split('.')
  .map((part) => parseInt(part, 10));
const minNodeParts = MIN_NODE_VERSION.split('.').map((part) => parseInt(part, 10));
const nodeOk =
  nodeParts.length >= 2 &&
  nodeParts.every((part) => Number.isFinite(part)) &&
  (nodeParts[0] > minNodeParts[0] ||
    (nodeParts[0] === minNodeParts[0] && nodeParts[1] >= minNodeParts[1]));
if (!nodeOk) {
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      severity: 'error',
      event: 'start.node_version',
      required: '>=' + MIN_NODE_VERSION,
      actual: String(process.versions.node || 'unknown'),
    }),
  );
  console.error(
    'Digital Character Sheets требует Node.js >= ' +
      MIN_NODE_VERSION +
      ', запущен ' +
      (process.versions.node ? 'v' + process.versions.node : 'неизвестный Node') +
      '. Установите Node.js 22.12+ (LTS 24) и запустите node start.js снова; в комплекте L1 используется runtime/node.',
  );
  process.exit(1);
}
// Standalone server.js не вешает SIGTERM сам. Перехватываем startServer,
// чтобы закрыть listener, дать текущим ответам дописаться и выйти.
const { spawnSync } = require('child_process');
const path = require('path');
const autoRaw = String(process.env.DCS_AUTO_UPGRADE || '').trim().toLowerCase();
if (!['0', 'false', 'off', 'no'].includes(autoRaw)) {
  const upgrade = spawnSync(
    process.execPath,
    [path.join(__dirname, 'ops', 'data-upgrade.mjs'), '--auto'],
    { stdio: 'inherit', env: process.env },
  );
  if (upgrade.error || upgrade.status !== 0) {
    console.error(JSON.stringify({
      ts: new Date().toISOString(),
      severity: 'error',
      event: 'start.data_upgrade',
      status: upgrade.status,
      signal: upgrade.signal || null,
    }));
    console.error(
      'Digital Character Sheets: data-upgrade --auto завершился с ошибкой; сервер не запущен. ' +
        'Проверьте data-dir и запустите ops/data-upgrade.mjs --dry-run (см. RUNNING.md).',
    );
    process.exit(1);
  }
}
const http = require('http');
const startServerModule = require('next/dist/server/lib/start-server');
const originalStartServer = startServerModule.startServer;
let httpServer = null;
// startServer не возвращает http.Server, поэтому ловим его при создании.
const originalCreateServer = http.createServer;
http.createServer = (...args) => {
  httpServer = originalCreateServer(...args);
  return httpServer;
};
startServerModule.startServer = async (...args) => {
  const result = await originalStartServer(...args);
  httpServer = result && typeof result.close === 'function' ? result : result?.server ?? null;
  return result;
};
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(JSON.stringify({ ts: new Date().toISOString(), severity: 'info', event: 'shutdown.start', signal }));
  if (!httpServer || typeof httpServer.close !== 'function') {
    console.error(JSON.stringify({ ts: new Date().toISOString(), severity: 'error', event: 'shutdown.no_server', signal }));
    process.exit(1);
  }
  httpServer.close(() => {
    console.log(JSON.stringify({ ts: new Date().toISOString(), severity: 'info', event: 'shutdown.done', signal }));
    process.exit(0);
  });
  if (typeof httpServer.closeIdleConnections === 'function') httpServer.closeIdleConnections();
  setTimeout(() => {
    console.error(JSON.stringify({ ts: new Date().toISOString(), severity: 'error', event: 'shutdown.timeout', signal }));
    if (typeof httpServer.closeAllConnections === 'function') httpServer.closeAllConnections();
    process.exit(1);
  }, 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
// Windows не доставляет SIGTERM, поэтому лаунчер/агент шлют команду по Node IPC.
// Обрыв канала — смерть родителя: сервер не должен оставаться сиротой.
process.on('message', (message) => {
  if (message && message.type === 'shutdown') shutdown('ipc');
});
process.on('disconnect', () => shutdown('ipc-disconnect'));
// LAN-режим: шим ставит x-real-ip из сокета и убирает клиентский XFF;
// в proxy он ничего не меняет.
require('./lan-edge-shim.cjs');
require('./server.js');
`;
const startScript = START_SCRIPT_TEMPLATE.replace('__DCS_GIT_COMMIT__', () =>
  JSON.stringify(releaseCommit),
).replace('__DCS_BUILD_DATE__', () => JSON.stringify(buildDate));
writeFileSync(join(stageDir, 'start.js'), startScript);

/*
  Комплект сторонних лицензий: тексты по фактической поставке, вендоренные
  ассеты и OFL шрифтов. Генерируется из stage, потому что трассировка Next не
  копирует LICENSE-файлы пакетов: список пакетов берётся из поставки, тексты —
  из установленного node_modules с проверкой версий. Неполный комплект роняет
  упаковку до создания архивов.
*/
const noticesPath = join(root, 'THIRD-PARTY-NOTICES.md');
if (!existsSync(noticesPath)) {
  fail('нет THIRD-PARTY-NOTICES.md — запустите `npm run licenses:write`');
}
let licenseBundle;
try {
  licenseBundle = collectLicenseBundle({ stageDir, repoRoot: root });
  assertComplete(licenseBundle);
} catch (error) {
  if (error instanceof LicenseBundleError) fail(error.message);
  throw error;
}
for (const file of licenseBundle.files) {
  const target = join(stageDir, file.path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, file.content);
}
cpSync(noticesPath, join(stageDir, 'THIRD-PARTY-NOTICES.md'));
/*
  Гейт проверяет не только собранный в памяти комплект, но и то, что каждый
  файл реально лёг в stage: опечатка в пути или неудачная запись не должны
  оставить «почти полный» архив.
*/
for (const relative of [
  'THIRD-PARTY-NOTICES.md',
  ...licenseBundle.files.map((file) => file.path),
]) {
  if (!existsSync(join(stageDir, relative))) {
    fail(`в stage нет ${relative} — комплект лицензий неполон`);
  }
}
console.log(
  `release: лицензии — пакетов ${licenseBundle.report.packages.length}, ` +
    `вендоренных ассетов ${licenseBundle.report.vendored.length}, ` +
    `шрифтов ${licenseBundle.report.fonts.length}`,
);

/*
  Гейт состава архива: операторские документы, ops-набор, шаблоны конфигов,
  start.js и LAN-шим должны реально лежать в stage. Опечатка в списке
  копирования или неудачная запись не должны оставить «почти полный» архив,
  который упадёт у оператора.
*/
for (const relative of [
  ...ARCHIVE_COPIED_FILES,
  ...ARCHIVE_OPS_FILES,
  ...ARCHIVE_GENERATED_DOCS,
  'start.js',
  'lan-edge-shim.cjs',
]) {
  if (!existsSync(join(stageDir, relative))) {
    fail(`в stage нет ${relative} — архив неполон`);
  }
}

/*
  Link-check — релизный гейт операторской документации: markdown-ссылки,
  команды `node ...` и упоминания файлов в RUNNING/README/docs/lan/ops должны
  вести на реальные файлы stage, а не в репозиторий. Запускается после
  лицензий и проверки состава (в stage уже есть keys/, licenses/, ops/), но
  до упаковки: битая инструкция не должна попасть в архив.
*/
const linkReport = checkArchiveLinks(stageDir);
if (!linkReport.ok) {
  for (const error of linkReport.errors) {
    console.error(`release: link-check: ${error}`);
  }
  fail(
    `link-check архива: ${linkReport.errors.length} ошибок — исправьте ссылки, команды и ops до упаковки`,
  );
}
console.log(
  `release: link-check — документов ${linkReport.checked.docs.length}, ` +
    `ссылок ${linkReport.checked.links}, путей ${linkReport.checked.paths}, ` +
    `ops-файлов ${linkReport.checked.opsFiles.length}`,
);

const tarPath = join(distDir, `${folder}-node.tar.gz`);
console.log('release: packing tar.gz');
run('tar', ['-czf', tarPath, '-C', distDir, folder]);

const zipPath = join(distDir, `${folder}-node.zip`);
console.log('release: packing zip');
const zip = spawnSync('zip', ['-qr', zipPath, folder], {
  cwd: distDir,
  stdio: 'inherit',
});
if (zip.error?.code === 'ENOENT') {
  run('python3', ['-m', 'zipfile', '-c', zipPath, folder], { cwd: distDir });
} else if (zip.status !== 0) {
  fail(`zip exited with ${zip.status}`);
}

/*
  L1-комплекты собираются после L0-архивов и до SHA256SUMS: иначе их хэши не
  попадут в контрольную сумму и подпись. Каждый комплект — копия того же
  stage плюс закреплённый рантайм; stage при этом не меняется. `--kits`
  выключен — сюда не заходим, L0-артефакты и SHA256SUMS прежние.
*/
const artifactPaths = [tarPath, zipPath];
let kitReport;
if (withKits) {
  try {
    kitReport = await buildKits({
      root,
      stageDir,
      distDir,
      folder,
      version,
      cacheDir:
        runtimeCacheArg ?? (process.env.RUNTIME_CACHE?.trim() || undefined),
      manifest: runtimeManifest,
      trayExe: trayExePath,
      log: (message) => console.log(`release: ${message}`),
    });
  } catch (error) {
    fail(
      `L1-комплекты не собраны: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  for (const archive of kitReport.archives) artifactPaths.push(archive.path);
  console.log(
    `release: L1-комплекты — ${kitReport.archives.map((item) => item.file).join(', ')}`,
  );
}

/*
  L2 Windows x64: per-user NSIS installer (setup.exe) из комплекта win-x64.
  Собирается до SHA256SUMS, чтобы попасть в общую контрольную сумму и подпись
  stable-релиза: setup.exe обязан быть и в SHA256SUMS, и в ассетах Release.
  Подпись необязательна: `DCS_SIGN_CMD` выполняет сборщик; без переменной
  setup.exe остаётся неподписанным, о чём сборщик пишет в лог. Для 0.56.x флаг
  не передаётся (L2 выходит в 0.57.0).
*/
if (withInstaller) {
  const winKit = kitReport?.kits?.find((kit) => kit.target === 'win-x64');
  if (!winKit) {
    fail('L2 установщик: в отчёте L1-комплектов нет win-x64');
  }
  let installerReport;
  try {
    installerReport = buildWindowsInstaller({
      kitDir: winKit.dir,
      outPath: join(distDir, `${folder}-win-x64-setup.exe`),
      version,
      log: (message) => console.log(`release: ${message}`),
    });
  } catch (error) {
    fail(
      `L2 Windows установщик не собран: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  artifactPaths.push(installerReport.path);
  console.log(
    `release: L2 Windows установщик — ${basename(installerReport.path)} (${(installerReport.size / 1024 / 1024).toFixed(1)} MiB, SHA-256 ${installerReport.sha256}, подпись: ${installerReport.signed ? 'есть' : 'нет'})`,
  );
}

const sums = formatSha256Sums(artifactPaths);
const sumsPath = join(distDir, 'SHA256SUMS');
writeFileSync(sumsPath, sums);

const signingKey = process.env.DCS_RELEASE_SIGNING_KEY?.trim();
const signer =
  process.env.DCS_RELEASE_SIGNER?.trim() || 'release@digitalcharsheets';
if (signingKey) {
  if (!existsSync(signingKey)) fail(`нет ключа подписи: ${signingKey}`);
  run('ssh-keygen', ['-Y', 'sign', '-f', signingKey, '-n', 'file', sumsPath]);
  const signature = `${sumsPath}.sig`;
  const allowed = join(root, 'keys', 'allowed_signers');
  if (existsSync(allowed)) {
    const check = spawnSync(
      'ssh-keygen',
      [
        '-Y',
        'verify',
        '-f',
        allowed,
        '-I',
        signer,
        '-n',
        'file',
        '-s',
        signature,
      ],
      { input: readFileSync(sumsPath), stdio: ['pipe', 'inherit', 'inherit'] },
    );
    if (check.status !== 0) fail('подпись SHA256SUMS не прошла проверку');
    console.log(`release: подпись проверена ключом ${signer}`);
  } else {
    console.warn('release: keys/allowed_signers нет — подпись не проверена');
  }
  console.log('release: SHA256SUMS.sig');
} else {
  console.warn(
    'release: DCS_RELEASE_SIGNING_KEY не задан — SHA256SUMS без подписи',
  );
}

for (const file of artifactPaths) {
  console.log(
    `release: ${basename(file)} (${(readFileSync(file).byteLength / 1024 / 1024).toFixed(1)} MiB)`,
  );
}
console.log(`release: SHA256SUMS\n${sums.trimEnd()}`);
console.log(`release: ${folder} готов`);
