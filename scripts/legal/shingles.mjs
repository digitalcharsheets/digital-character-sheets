#!/usr/bin/env node
/**
 * ─── LANDMARK: CONTENT SIMILARITY SCAN ──────────────────────────────────────
 * Похожесть поставляемого текста на приватный книжный корпус: шинглы
 * (n-граммы слов) и два 32-битных кольцевых хеша. Дополняет
 * `scripts/legal/scan.mjs`: маркеры ловят заранее известные фразы, шинглы —
 * перепечатку с заменой слов, склейкой абзацев и правкой окончаний.
 *
 * Корпус и индекс живут ВНЕ репозитория: проект не знает, откуда они взяты.
 * Оператор собирает индекс один раз и передаёт путь через `--index` или
 * `DCS_LEGAL_SHINGLES`; без переменной шаг пропускается, как и у маркеров.
 *
 *   node scripts/legal/shingles.mjs index --corpus <dir> --out <file>
 *   node scripts/legal/shingles.mjs check
 *   node scripts/legal/shingles.mjs check --index ../legal/shingles.bin
 *
 * Код возврата: 0 — чисто/пропуск, 1 — найдено, 2 — ошибка входа.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAGIC = 'DCSSH1\n';
const DEFAULT_N = 10;
const DEFAULT_MIN_HITS = 2;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const BINARY_EXT =
  /\.(png|jpe?g|webp|gif|ico|woff2?|ttf|otf|pdf|zip|gz|tgz|mp4|mp3|wasm|avif|xlsx|docx?|pptx?)$/i;

/** Нормализация: регистр, ё→е, всё несловесное — пробел. */
export function normalizeText(text) {
  return text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function tokenize(text) {
  const normalized = normalizeText(text);
  return normalized.length === 0 ? [] : normalized.split(' ');
}

/** FNV-1a 32 по кодовым единицам токена. */
export function tokenHash(token) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < token.length; index += 1) {
    hash ^= token.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

const BASE_SECOND = 0x9e3779b1;

function buildPowers(n) {
  const powers = { first: new Uint32Array(n), second: new Uint32Array(n) };
  let power = 1;
  for (let index = n - 1; index >= 0; index -= 1) {
    powers.first[index] = power >>> 0;
    power = Math.imul(power, 0x01000193);
  }
  power = 1;
  for (let index = n - 1; index >= 0; index -= 1) {
    powers.second[index] = power >>> 0;
    power = Math.imul(power, BASE_SECOND);
  }
  return powers;
}

/**
 * Пары хешей всех окон длины `n` (перекрывающиеся окна, как есть).
 * Полиномиальный кольцевой хеш по 2^32: O(1) на сдвиг, две базы дают
 * 64-битный ключ — коллизий на порядки меньше, чем у одного 32-битного.
 */
export function windowHashes(tokens, n) {
  if (tokens.length < n)
    return { first: new Uint32Array(0), second: new Uint32Array(0) };
  const count = tokens.length - n + 1;
  const powers = buildPowers(n);
  const first = new Uint32Array(count);
  const second = new Uint32Array(count);

  const hashes = new Uint32Array(tokens.length);
  for (let index = 0; index < tokens.length; index += 1) {
    hashes[index] = tokenHash(tokens[index]);
  }

  let h1 = 0;
  let h2 = 0;
  for (let index = 0; index < n; index += 1) {
    h1 = (Math.imul(h1, 0x01000193) + hashes[index]) | 0;
    h2 = (Math.imul(h2, BASE_SECOND) + hashes[index]) | 0;
  }
  first[0] = h1 >>> 0;
  second[0] = h2 >>> 0;

  for (let offset = 1; offset < count; offset += 1) {
    const old = hashes[offset - 1];
    const next = hashes[offset + n - 1];
    h1 = Math.imul((h1 - Math.imul(old, powers.first[0])) | 0, 0x01000193);
    h1 = (h1 + next) | 0;
    h2 = Math.imul((h2 - Math.imul(old, powers.second[0])) | 0, BASE_SECOND);
    h2 = (h2 + next) | 0;
    first[offset] = h1 >>> 0;
    second[offset] = h2 >>> 0;
  }

  return { first, second };
}

/**
 * Маска «прозаических» окон: минимум n-2 токенов с буквами. Таблицы чисел,
 * QR-коды и последовательности «0 1 2 3…» не должны совпадать с книгой.
 */
export function proseMask(tokens, n) {
  const count = Math.max(0, tokens.length - n + 1);
  const mask = new Uint8Array(count);
  if (count === 0) return mask;
  const word = tokens.map((token) =>
    token.length >= 2 && /\p{L}/u.test(token) ? 1 : 0,
  );
  const needed = Math.max(1, n - 2);
  let words = 0;
  for (let index = 0; index < n; index += 1) words += word[index];
  mask[0] = words >= needed ? 1 : 0;
  for (let index = 1; index < count; index += 1) {
    words += word[index + n - 1] - word[index - 1];
    mask[index] = words >= needed ? 1 : 0;
  }
  return mask;
}

/** Индекс: уникальные пары хешей, отсортированные по (first, second). */
export function buildIndex(texts, n = DEFAULT_N) {
  const chunks = [];
  let windows = 0;
  for (const text of texts) {
    const tokens = tokenize(text);
    const pair = windowHashes(tokens, n);
    if (pair.first.length === 0) continue;
    const mask = proseMask(tokens, n);
    let kept = 0;
    for (let index = 0; index < mask.length; index += 1) kept += mask[index];
    if (kept === 0) continue;
    const firstText = new Uint32Array(kept);
    const secondText = new Uint32Array(kept);
    let target = 0;
    for (let index = 0; index < mask.length; index += 1) {
      if (!mask[index]) continue;
      firstText[target] = pair.first[index];
      secondText[target] = pair.second[index];
      target += 1;
    }
    chunks.push(firstText, secondText);
    windows += kept;
  }

  const first = new Uint32Array(windows);
  const second = new Uint32Array(windows);
  let cursor = 0;
  for (let index = 0; index < chunks.length; index += 2) {
    first.set(chunks[index], cursor);
    second.set(chunks[index + 1], cursor);
    cursor += chunks[index].length;
  }

  const order = new Uint32Array(windows);
  for (let index = 0; index < windows; index += 1) order[index] = index;
  order.sort((a, b) => {
    if (first[a] !== first[b]) return first[a] - first[b];
    return second[a] - second[b];
  });

  let unique = 0;
  for (let index = 0; index < windows; index += 1) {
    if (index > 0) {
      const previous = order[index - 1];
      const current = order[index];
      if (
        first[previous] === first[current] &&
        second[previous] === second[current]
      ) {
        continue;
      }
    }
    unique += 1;
  }

  const sortedFirst = new Uint32Array(unique);
  const sortedSecond = new Uint32Array(unique);
  let target = 0;
  for (let index = 0; index < windows; index += 1) {
    const current = order[index];
    if (index > 0) {
      const previous = order[index - 1];
      if (
        first[previous] === first[current] &&
        second[previous] === second[current]
      ) {
        continue;
      }
    }
    sortedFirst[target] = first[current];
    sortedSecond[target] = second[current];
    target += 1;
  }

  return {
    n,
    first: sortedFirst,
    second: sortedSecond,
    texts: texts.length,
    windows,
  };
}

/** Записать индекс: заголовок строкой JSON, затем два массива uint32 LE. */
export function writeIndex(file, index) {
  const header = Buffer.from(
    JSON.stringify({
      version: 1,
      n: index.n,
      texts: index.texts,
      windows: index.windows,
      shingles: index.first.length,
      endianness: os.endianness(),
    }),
    'utf8',
  );
  const body = Buffer.allocUnsafe(index.first.length * 8);
  for (let offset = 0; offset < index.first.length; offset += 1) {
    body.writeUInt32LE(index.first[offset], offset * 8);
    body.writeUInt32LE(index.second[offset], offset * 8 + 4);
  }
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(
    file,
    Buffer.concat([
      Buffer.from(MAGIC, 'utf8'),
      header,
      Buffer.from('\n'),
      body,
    ]),
  );
}

export function readIndex(file) {
  const buffer = fs.readFileSync(file);
  const magic = Buffer.from(MAGIC, 'utf8');
  if (!buffer.subarray(0, magic.length).equals(magic)) {
    throw new Error(`не индекс шинглов: ${file}`);
  }
  const end = buffer.indexOf(0x0a, magic.length);
  if (end === -1) throw new Error(`битый заголовок индекса: ${file}`);
  const header = JSON.parse(
    buffer.subarray(magic.length, end).toString('utf8'),
  );
  if (header.endianness !== 'LE') {
    throw new Error('индекс собран на big-endian машине; пересоберите его');
  }
  const body = buffer.subarray(end + 1);
  const count = header.shingles;
  if (body.length !== count * 8) {
    throw new Error(`индекс повреждён: ожидалось ${count * 8} байт тела`);
  }
  const first = new Uint32Array(count);
  const second = new Uint32Array(count);
  for (let offset = 0; offset < count; offset += 1) {
    first[offset] = body.readUInt32LE(offset * 8);
    second[offset] = body.readUInt32LE(offset * 8 + 4);
  }
  return {
    n: header.n,
    first,
    second,
    texts: header.texts,
    windows: header.windows,
  };
}

/** Есть ли пара в отсортированном индексе. */
export function hasShingle(index, a, b) {
  let low = 0;
  let high = index.first.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const valueFirst = index.first[middle];
    if (valueFirst < a) {
      low = middle + 1;
      continue;
    }
    if (valueFirst > a) {
      high = middle - 1;
      continue;
    }
    const valueSecond = index.second[middle];
    if (valueSecond < b) {
      low = middle + 1;
      continue;
    }
    if (valueSecond > b) {
      high = middle - 1;
      continue;
    }
    return true;
  }
  return false;
}

/**
 * Совпадения в тексте: неперекрывающиеся окна (после попадания шаг на n),
 * чтобы один скопированный абзац не превращался в десятки «хитов».
 */
export function findMatches(text, index) {
  const tokens = tokenize(text);
  const n = index.n;
  if (tokens.length < n) return { count: 0, samples: [] };
  const { first, second } = windowHashes(tokens, n);
  const mask = proseMask(tokens, n);
  let count = 0;
  const samples = [];
  for (let offset = 0; offset < first.length;) {
    if (mask[offset] && hasShingle(index, first[offset], second[offset])) {
      count += 1;
      if (samples.length < 3) {
        samples.push(tokens.slice(offset, offset + n).join(' '));
      }
      offset += n;
    } else {
      offset += 1;
    }
  }
  return { count, samples };
}

// ── CLI ─────────────────────────────────────────────────────────────────────

function argument(name) {
  const argv = process.argv.slice(2);
  const index = argv.indexOf(name);
  return index === -1 ? undefined : argv[index + 1];
}

function listTextFiles(directory) {
  const files = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '.git') continue;
        walk(full);
        continue;
      }
      if (BINARY_EXT.test(entry.name)) continue;
      const stat = fs.statSync(full);
      if (stat.size > MAX_FILE_BYTES) continue;
      files.push(full);
    }
  };
  walk(directory);
  return files;
}

function trackedFiles() {
  const output = execFileSync('git', ['ls-files', '-z'], {
    encoding: 'buffer',
    maxBuffer: 64 * 1024 * 1024,
  });
  return output
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    .filter((file) => !BINARY_EXT.test(file))
    .map((file) => path.resolve(file))
    .filter((file) => fs.existsSync(file))
    .filter((file) => fs.statSync(file).size <= MAX_FILE_BYTES);
}

function runIndex() {
  const corpus = argument('--corpus');
  const out = argument('--out');
  const n = Number(argument('--n') ?? DEFAULT_N);
  if (!corpus || !out) {
    console.error('shingles:index: нужны --corpus <dir> и --out <file>');
    process.exit(2);
  }
  if (!Number.isInteger(n) || n < 4 || n > 40) {
    console.error('shingles:index: --n должен быть целым 4..40');
    process.exit(2);
  }
  if (!fs.existsSync(corpus)) {
    console.error(`shingles:index: нет каталога корпуса: ${corpus}`);
    process.exit(2);
  }

  const files = listTextFiles(corpus);
  const texts = [];
  let bytes = 0;
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    bytes += text.length;
    texts.push(text);
  }

  const index = buildIndex(texts, n);
  writeIndex(out, index);
  console.log(
    `shingles:index: ${files.length} файлов, ${(bytes / 1024 / 1024).toFixed(1)} МБ текста, ` +
      `${index.windows} окон, ${index.first.length} уникальных шинглов → ${out}`,
  );
  process.exit(0);
}

function runCheck() {
  const indexFile = argument('--index') ?? process.env.DCS_LEGAL_SHINGLES;
  const buildDir = argument('--build');
  const minHits = Number(
    argument('--min-hits') ??
      process.env.DCS_LEGAL_SHINGLES_MIN_HITS ??
      DEFAULT_MIN_HITS,
  );
  if (!indexFile) {
    console.log(
      'legal:shingles: индекс не задан (--index / DCS_LEGAL_SHINGLES) — пропуск',
    );
    process.exit(0);
  }
  if (!fs.existsSync(indexFile)) {
    console.error(`legal:shingles: нет файла индекса: ${indexFile}`);
    process.exit(2);
  }
  if (!Number.isInteger(minHits) || minHits < 1) {
    console.error('legal:shingles: --min-hits должен быть >= 1');
    process.exit(2);
  }

  let index;
  try {
    index = readIndex(indexFile);
  } catch (error) {
    console.error(`legal:shingles: ${error.message}`);
    process.exit(2);
  }

  const files = buildDir
    ? listTextFiles(path.resolve(buildDir))
    : trackedFiles();
  const hits = [];
  for (const file of files) {
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const result = findMatches(text, index);
    if (result.count >= minHits) {
      hits.push({ file: path.relative(process.cwd(), file), ...result });
    }
  }

  if (hits.length === 0) {
    console.log(
      `legal:shingles: ${files.length} файлов, шинглов ${index.first.length} — совпадений нет`,
    );
    process.exit(0);
  }

  console.error(
    `legal:shingles: ${hits.length} файлов похожи на приватный корпус (порог ${minHits})`,
  );
  for (const hit of hits.slice(0, 25)) {
    console.error(`  - ${hit.file}: ${hit.count} совпадений`);
    for (const sample of hit.samples.slice(0, 2)) {
      console.error(`    «${sample.slice(0, 140)}»`);
    }
  }
  if (hits.length > 25) console.error(`  ... и ещё ${hits.length - 25}`);
  process.exit(1);
}

function main() {
  const command = process.argv[2];
  if (command === 'index') {
    runIndex();
    return;
  }
  if (command === 'check') {
    runCheck();
    return;
  }
  console.error(
    'Использование: shingles.mjs index --corpus <dir> --out <file> | check [--index <file>] [--build <dir>] [--min-hits N]',
  );
  process.exit(2);
}

// Модуль импортируют unit-тесты: CLI срабатывает только при прямом запуске.
if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
