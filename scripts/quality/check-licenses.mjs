#!/usr/bin/env node
/**
 * ─── LANDMARK: LICENSE COMPLIANCE GATE ──────────────────────────────────────
 * Инвентаризация лицензий зависимостей и гейт политики: читает
 * `package-lock.json`, сверяет каждую лицензию с allowlist
 * (`scripts/quality/licenses/policy.mjs`) и держит в актуальном состоянии
 * `THIRD-PARTY-NOTICES.md`.
 *
 * Зачем свои 150 строк, а не ScanCode/FOSSA: у проекта один lockfile и
 * политика из пяти строк. Полный SCA-сканер тянет docker, минуты прогона и
 * шум на пакетах без поля `license`, а решение всё равно принимается по
 * allowlist. Формат CycloneDX при необходимости снимается отдельно (`syft`),
 * гейт от него не зависит.
 *
 *   npm run licenses:check        # проверка + актуальность notices
 *   npm run licenses:write        # перегенерировать THIRD-PARTY-NOTICES.md
 *
 * Код возврата: 0 — чисто, 1 — нарушение политики или устаревший notices,
 * 2 — ошибка входа (нет lockfile, неизвестный флаг).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ATTRIBUTION,
  evaluateExpression,
  explainDenial,
  RESTRICTED,
} from './licenses/policy.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const NOTICES_PATH = path.join(ROOT, 'THIRD-PARTY-NOTICES.md');

const args = process.argv.slice(2);
const unknown = args.filter((arg) => arg !== '--write');
if (unknown.length > 0) {
  console.error(`licenses: неизвестный флаг: ${unknown.join(' ')}`);
  console.error(
    'Использование: node scripts/quality/check-licenses.mjs [--write]',
  );
  process.exit(2);
}
const writeMode = args.includes('--write');

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
}

function fail(message) {
  console.error(`licenses:check: ${message}`);
  process.exit(1);
}

function usage(message) {
  console.error(`licenses:check: ${message}`);
  process.exit(2);
}

let lock;
let manifest;
try {
  lock = readJson('package-lock.json');
  manifest = readJson('package.json');
} catch (error) {
  usage(`не читается package.json/package-lock.json: ${error.message}`);
}

if (!lock.packages || typeof lock.packages !== 'object') {
  usage('нужен package-lock.json версии 2+ (поле "packages")');
}

const direct = new Set([
  ...Object.keys(manifest.dependencies ?? {}),
  ...Object.keys(manifest.devDependencies ?? {}),
]);

/** Имя пакета из ключа lockfile: `node_modules/a/node_modules/@s/b` → `@s/b`. */
function packageName(key) {
  return key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
}

/** Лицензия из lockfile, а при её отсутствии — из манифеста пакета. */
function resolveLicense(entry, key) {
  const fromLock = entry.license;
  if (typeof fromLock === 'string' && fromLock.length > 0) return fromLock;
  if (fromLock && typeof fromLock.type === 'string') return fromLock.type;

  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(ROOT, key, 'package.json'), 'utf8'),
    );
    if (typeof pkg.license === 'string') return pkg.license;
    if (pkg.license && typeof pkg.license.type === 'string') {
      return pkg.license.type;
    }
    if (Array.isArray(pkg.licenses) && pkg.licenses.length > 0) {
      return pkg.licenses
        .map((item) => (typeof item === 'string' ? item : item.type))
        .filter(Boolean)
        .join(' OR ');
    }
  } catch {
    // Пакет не установлен (чистый checkout без node_modules): остаётся
    // пометить лицензию неизвестной, гейт не должен молча пропускать.
  }

  return 'UNKNOWN';
}

function scopeOf(entry) {
  if (entry.dev)
    return entry.optional ? 'development, optional' : 'development';
  return entry.optional ? 'production, optional' : 'production';
}

const packages = [];
for (const [key, entry] of Object.entries(lock.packages)) {
  if (key === '') continue;
  const name = packageName(key);
  const version = entry.version ?? '0.0.0';
  packages.push({
    name,
    version,
    license: resolveLicense(entry, key),
    scope: scopeOf(entry),
    direct: direct.has(name),
  });
}

const unique = new Map();
for (const item of packages) {
  const id = `${item.name}@${item.version}`;
  const known = unique.get(id);
  if (!known) {
    unique.set(id, item);
    continue;
  }
  if (!known.scope.includes(item.scope)) {
    known.scope = `${known.scope} + ${item.scope}`;
  }
  known.direct ||= item.direct;
}
const inventory = [...unique.values()].sort((a, b) =>
  a.name === b.name
    ? a.version.localeCompare(b.version)
    : a.name.localeCompare(b.name),
);

const violations = [];
for (const item of inventory) {
  if (item.license === 'UNKNOWN') {
    violations.push({
      ...item,
      reason: 'нет поля license в lockfile и в манифесте пакета',
    });
    continue;
  }
  const result = evaluateExpression(item.license, item.name);
  if (!result.ok) {
    const detail =
      result.error ?? result.failing.map((id) => explainDenial(id)).join('; ');
    violations.push({ ...item, reason: detail });
  }
}

if (violations.length > 0) {
  console.error(
    `licenses:check: ${violations.length} нарушений политики лицензий`,
  );
  for (const item of violations.slice(0, 25)) {
    console.error(
      `  - ${item.name}@${item.version} — ${item.license} (${item.scope})`,
    );
    console.error(`    ${item.reason}`);
  }
  if (violations.length > 25) {
    console.error(`  ... и ещё ${violations.length - 25}`);
  }
  console.error(
    'Допустимые лицензии и исключения: scripts/quality/licenses/policy.mjs',
  );
  process.exit(1);
}

function licenseSummary() {
  const counts = new Map();
  for (const item of inventory) {
    counts.set(item.license, (counts.get(item.license) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function listNames(items) {
  const names = [...new Set(items.map((item) => item.name))];
  if (names.length <= 6) return names.join(', ');
  return `${names.slice(0, 6).join(', ')} и ещё ${names.length - 6}`;
}

function attributionNotes() {
  const licences = new Map();
  for (const item of inventory) {
    if (!licences.has(item.license)) licences.set(item.license, []);
    licences.get(item.license).push(item);
  }
  const lines = [];

  for (const [id, note] of ATTRIBUTION) {
    const items = licences.get(id);
    if (!items) continue;
    lines.push(`- **${id}** — ${listNames(items)}: ${note}.`);
  }

  for (const rule of RESTRICTED) {
    const items = inventory.filter(
      (item) => item.license.includes(rule.idPrefix) && rule.test(item.name),
    );
    if (items.length === 0) continue;
    const ids = [
      ...new Set(
        items.flatMap(
          (item) => item.license.match(/LGPL-[0-9.]+(?:-or-later)?/g) ?? [],
        ),
      ),
    ];
    lines.push(
      `- **${ids.join(', ')}** — ${listNames(items)}: ${rule.reason}.`,
    );
  }

  lines.push(
    '- **SheetJS (xlsx) 0.20.3** — Apache-2.0. В репозитории это dev-зависимость',
    '  (тесты и сборка вендоренного бандла, `vendor/xlsx-0.20.3.tgz`); в поставку',
    '  попадает только сгенерированный `public/vendor/xlsx/xlsx.mini.min.js`,',
    '  текст лицензии — `public/vendor/xlsx/LICENSE`, в архиве —',
    '  `licenses/vendor/xlsx.txt`.',
  );
  lines.push(
    '- **Inter, Manrope, Cormorant Garamond, Cormorant SC, Forum** — SIL OFL 1.1;',
    '  тексты лежат рядом со шрифтами (`src/app/fonts/OFL-*.txt`,',
    '  `src/games/*/assets/OFL.txt`), в архиве — `licenses/fonts/`.',
  );
  lines.push(
    '- **MinGW-w64 runtime (GCC 12, win32 threads)** — в Windows-поставку',
    '  (`dcs-tray.exe`, `win-x64` kit и `setup.exe`) статически линкуются',
    '  `libgcc` и `libstdc++` из MinGW-w64; `winpthreads` не используется.',
    '  Это не npm-пакет: байты runtime попадают в PE, поэтому раздел добавлен',
    '  сюда отдельно от таблицы пакетов. `libgcc`/`libstdc++` распространяются',
    '  по GPL-3.0-or-later с GCC Runtime Library Exception (компиляция и',
    '  линковка бинарника не делают его производным произведением GPL);',
    '  заголовки и импортные библиотеки MinGW-w64 — по их permissive-лицензии',
    '  (ZPL/MIT-подобные). Исходники runtime: https://gcc.gnu.org/ и',
    '  https://www.mingw-w64.org/; `LICENSE`/`NOTICE` проекта не меняются.',
  );

  return lines;
}

function renderNotices() {
  const lines = [
    '# Third-party notices',
    '',
    '<!-- Сгенерировано `npm run licenses:write`. Править вручную нельзя: -->',
    '<!-- гейт `npm run licenses:check` сверяет файл с package-lock.json. -->',
    '',
    'Digital Character Sheets распространяется по лицензии MIT (см. `LICENSE`).',
    'Ниже — сторонние пакеты, их лицензии и обязательства по атрибуции.',
    'Полные тексты лицензий лежат в самих пакетах',
    '(`node_modules/<пакет>/LICENSE*`).',
    '',
    `Всего пакетов: ${inventory.length}.`,
    '',
    '## Сводка',
    '',
    '| Лицензия | Пакетов |',
    '| --- | --- |',
    ...licenseSummary().map(([id, count]) => `| ${id} | ${count} |`),
    '',
    '## Пакеты',
    '',
    '| Пакет | Версия | Лицензия | Область |',
    '| --- | --- | --- | --- |',
    ...inventory.map(
      (item) =>
        `| ${item.name} | ${item.version} | ${item.license} | ${item.scope} |`,
    ),
    '',
    '## Обязательства по атрибуции',
    '',
    ...attributionNotes(),
    '',
  ];
  return lines.join('\n');
}

const rendered = renderNotices();
const current = fs.existsSync(NOTICES_PATH)
  ? fs.readFileSync(NOTICES_PATH, 'utf8').replace(/\r\n/g, '\n').trimEnd()
  : null;

if (writeMode) {
  if (current === rendered.trimEnd()) {
    console.log(`licenses:write: без изменений (${inventory.length} пакетов)`);
    process.exit(0);
  }
  fs.writeFileSync(NOTICES_PATH, `${rendered.trimEnd()}\n`);
  console.log(
    `licenses:write: THIRD-PARTY-NOTICES.md обновлён (${inventory.length} пакетов)`,
  );
  process.exit(0);
}

if (current === null) {
  fail('нет THIRD-PARTY-NOTICES.md — запустите `npm run licenses:write`');
}
if (current !== rendered.trimEnd()) {
  fail(
    'THIRD-PARTY-NOTICES.md устарел относительно package-lock.json — запустите `npm run licenses:write`',
  );
}

console.log(
  `licenses:check: ${inventory.length} пакетов, политика соблюдена, notices актуален`,
);
