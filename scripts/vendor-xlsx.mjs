/**
 * Собирает браузерный бандл SheetJS из установленного npm-пакета.
 *
 * В репозитории остаётся один источник версии — `vendor/xlsx-0.20.3.tgz` и
 * запись `"xlsx": "file:vendor/..."` в package.json. Публичная копия для
 * classic-воркера (`public/vendor/xlsx/xlsx.full.min.js`) — производный файл:
 * её не коммитим, а генерируем из `node_modules/xlsx/dist/` перед dev/build.
 *
 * Хеш и версия закреплены: обновление xlsx должно быть осознанным изменением
 * этого файла и README, иначе сборка падает.
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const version = '0.20.3';
const sha256 =
  'cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41';

const pkgPath = join(root, 'node_modules', 'xlsx', 'package.json');
const source = join(root, 'node_modules', 'xlsx', 'dist', 'xlsx.full.min.js');
const target = join(root, 'public', 'vendor', 'xlsx', 'xlsx.full.min.js');

function fail(message) {
  console.error(`vendor-xlsx: ${message}`);
  process.exit(1);
}

if (!existsSync(pkgPath) || !existsSync(source)) {
  fail('xlsx не установлен: выполните npm ci');
}

const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
if (pkg.version !== version) {
  fail(`ожидалась версия ${version}, установлена ${pkg.version}`);
}

const hash = createHash('sha256').update(readFileSync(source)).digest('hex');
if (hash !== sha256) {
  fail(`хеш xlsx.full.min.js не совпал: ${hash}`);
}

if (process.argv.includes('--check')) {
  if (!existsSync(target)) fail('нет public/vendor/xlsx/xlsx.full.min.js');
  const current = createHash('sha256')
    .update(readFileSync(target))
    .digest('hex');
  if (current !== sha256) fail(`публичный бандл устарел: ${current}`);
  console.log('vendor-xlsx: публичный бандл совпадает с npm-пакетом');
  process.exit(0);
}

mkdirSync(dirname(target), { recursive: true });
copyFileSync(source, target);
console.log(
  `vendor-xlsx: xlsx@${version} (${(statSync(target).size / 1024).toFixed(0)} KiB) → public/vendor/xlsx/`,
);
