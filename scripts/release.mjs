#!/usr/bin/env node
/**
 * ─── LANDMARK: RELEASE ARCHIVE ──────────────────────────────────────────────
 * Собирает автономный релизный архив: `next build` с `output: 'standalone'`,
 * затем `dcs-<version>/` с `server.js`, статикой, `public/` и документацией
 * для запуска. Архивный `README.md` и `RUNNING.md` рендерятся из шаблонов
 * `scripts/release/templates/` (с версией, коммитом и датой сборки), а не
 * копируются из dev-README. На выходе — `.tar.gz`, `.zip` и `SHA256SUMS`.
 *
 * Запуск: `node scripts/release.mjs` (сборка) или
 * `node scripts/release.mjs --skip-build` (готовый `.next`).
 * Требуется Node.js >= 22.12; для zip — `zip` или Python 3.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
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

import {
  ARCHIVE_COPIED_FILES,
  ARCHIVE_GENERATED_DOCS,
  renderArchiveDocs,
} from './release/archive-docs.mjs';
import {
  assertComplete,
  collectLicenseBundle,
  LicenseBundleError,
} from './release/licenses.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const folder = `dcs-${version}`;
const distDir = join(root, 'dist');
const stageDir = join(distDir, folder);
const skipBuild = process.argv.includes('--skip-build');

function fail(message) {
  console.error(`release: ${message}`);
  process.exit(1);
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
  Состав архива и операторские документы проверяем до сборки и очистки dist:
  отсутствие docs/lan.md или приватного пресета должно падать с понятным
  сообщением до `next build` и до удаления прошлых архивов, а не после.
*/
const missingArchiveSources = ARCHIVE_COPIED_FILES.filter(
  (relative) => !existsSync(join(root, relative)),
);
if (missingArchiveSources.length > 0) {
  fail(
    `в репозитории нет файлов для архива: ${missingArchiveSources.join(', ')}; ` +
      'подготовьте docs/lan.md, .env.example, приватный пресет и остальные документы',
  );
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

writeFileSync(
  join(stageDir, 'start.js'),
  `process.env.DCS_GIT_COMMIT ||= ${JSON.stringify(releaseCommit)};\n` +
    `process.env.DCS_BUILD_DATE ||= ${JSON.stringify(buildDate)};\n` +
    `// Standalone server.js не вешает SIGTERM сам. Перехватываем startServer,\n` +
    `// чтобы закрыть listener, дать текущим ответам дописаться и выйти.\n` +
    `const http = require('http');\n` +
    `const startServerModule = require('next/dist/server/lib/start-server');\n` +
    `const originalStartServer = startServerModule.startServer;\n` +
    `let httpServer = null;\n` +
    `// startServer не возвращает http.Server, поэтому ловим его при создании.\n` +
    `const originalCreateServer = http.createServer;\n` +
    `http.createServer = (...args) => {\n` +
    `  httpServer = originalCreateServer(...args);\n` +
    `  return httpServer;\n` +
    `};\n` +
    `startServerModule.startServer = async (...args) => {\n` +
    `  const result = await originalStartServer(...args);\n` +
    `  httpServer = result && typeof result.close === 'function' ? result : result?.server ?? null;\n` +
    `  return result;\n` +
    `};\n` +
    `let shuttingDown = false;\n` +
    `function shutdown(signal) {\n` +
    `  if (shuttingDown) return;\n` +
    `  shuttingDown = true;\n` +
    `  console.log(JSON.stringify({ ts: new Date().toISOString(), severity: 'info', event: 'shutdown.start', signal }));\n` +
    `  if (!httpServer || typeof httpServer.close !== 'function') {\n` +
    `    console.error(JSON.stringify({ ts: new Date().toISOString(), severity: 'error', event: 'shutdown.no_server', signal }));\n` +
    `    process.exit(1);\n` +
    `  }\n` +
    `  httpServer.close(() => {\n` +
    `    console.log(JSON.stringify({ ts: new Date().toISOString(), severity: 'info', event: 'shutdown.done', signal }));\n` +
    `    process.exit(0);\n` +
    `  });\n` +
    `  if (typeof httpServer.closeIdleConnections === 'function') httpServer.closeIdleConnections();\n` +
    `  setTimeout(() => {\n` +
    `    console.error(JSON.stringify({ ts: new Date().toISOString(), severity: 'error', event: 'shutdown.timeout', signal }));\n` +
    `    if (typeof httpServer.closeAllConnections === 'function') httpServer.closeAllConnections();\n` +
    `    process.exit(1);\n` +
    `  }, 10000).unref();\n` +
    `}\n` +
    `process.on('SIGTERM', () => shutdown('SIGTERM'));\n` +
    `process.on('SIGINT', () => shutdown('SIGINT'));\n` +
    `// LAN-режим: шим ставит x-real-ip из сокета и убирает клиентский XFF;\n` +
    `// в proxy он ничего не меняет.\n` +
    `require('./lan-edge-shim.cjs');\n` +
    `require('./server.js');\n`,
);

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
  Гейт состава архива: операторские документы, шаблоны конфигов, start.js и
  LAN-шим должны реально лежать в stage. Опечатка в списке копирования или
  неудачная запись не должны оставить «почти полный» архив, который упадёт у
  оператора. Link-check ссылок добавится вместе с копированием `ops/`.
*/
for (const relative of [
  ...ARCHIVE_COPIED_FILES,
  ...ARCHIVE_GENERATED_DOCS,
  'start.js',
  'lan-edge-shim.cjs',
]) {
  if (!existsSync(join(stageDir, relative))) {
    fail(`в stage нет ${relative} — архив неполон`);
  }
}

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

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

const sums = [tarPath, zipPath]
  .map((file) => `${sha256(file)}  ${basename(file)}`)
  .join('\n');
const sumsPath = join(distDir, 'SHA256SUMS');
writeFileSync(sumsPath, `${sums}\n`);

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

for (const file of [tarPath, zipPath]) {
  console.log(
    `release: ${basename(file)} (${(readFileSync(file).byteLength / 1024 / 1024).toFixed(1)} MiB)`,
  );
}
console.log(`release: SHA256SUMS\n${sums}`);
console.log(`release: ${folder} готов`);
