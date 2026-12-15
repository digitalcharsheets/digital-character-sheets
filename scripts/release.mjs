#!/usr/bin/env node
/**
 * ─── LANDMARK: RELEASE ARCHIVE ──────────────────────────────────────────────
 * Собирает автономный релизный архив: `next build` с `output: 'standalone'`,
 * затем `dcs-<version>/` с `server.js`, статикой, `public/` и документацией
 * для запуска. На выходе — `.tar.gz`, `.zip` и `SHA256SUMS`.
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

for (const file of [
  'README.md',
  'CHANGELOG.md',
  'LICENSE',
  'NOTICE',
  'dcs.config.example.json',
]) {
  cpSync(join(root, file), join(stageDir, file));
}
mkdirSync(join(stageDir, 'docs'), { recursive: true });
cpSync(
  join(root, 'docs', 'deployment.md'),
  join(stageDir, 'docs', 'deployment.md'),
);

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

writeFileSync(
  join(stageDir, 'RUNNING.md'),
  `# Digital Character Sheets ${version}

Standalone-архив: Node.js >= 22.12, без \`npm install\` и без сети.

\`\`\`bash
export DCS_DATA_DIR=/var/lib/dcs
export PORT=3000
export HOSTNAME=127.0.0.1
node start.js
\`\`\`

- \`DCS_DATA_DIR\` — записываемый каталог данных, снаружи архива.
- \`DCS_CONFIG_PATH\` — необязательный \`dcs.config.json\`; шаблон рядом.
- \`DCS_SESSION_SECRET\` — можно не задавать: секрет создастся в data-dir.
- Проверка: \`curl -fsS http://127.0.0.1:3000/api/health\`.
- Обратный прокси, TLS и бэкапы — на операторе; см. \`docs/deployment.md\`
  рядом.

## Обновление без git

1. Сделайте бэкап data-dir: \`bash scripts/dcs-backup.sh ...\` или свой.
2. Скачайте новый архив и \`SHA256SUMS\`/\`SHA256SUMS.sig\`, проверьте
   \`sha256sum -c\` и \`ssh-keygen -Y verify\`.
3. Распакуйте новую версию рядом со старой, например
   \`/opt/dcs/releases/dcs-X.Y.Z/\`.
4. Остановите сервис, переключите \`/opt/dcs/current\` на новый каталог
   (или \`WorkingDirectory\` в unit) — data-dir и \`dcs.config.json\` остаются
   снаружи и не меняются.
5. Запустите \`node start.js\` из нового каталога и проверьте
   \`/api/version\` и \`/api/health\`.
6. Старый каталог сохраните для отката. После миграций схемы откат на
   старую версию может быть несовместим — тогда восстанавливайте бэкап data.

Архив собран из коммита \`${releaseCommit || 'unknown'}\`.
`,
);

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
