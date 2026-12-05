import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  buildIndex,
  findMatches,
  normalizeText,
  readIndex,
  tokenize,
  windowHashes,
  writeIndex,
} from '../../scripts/legal/shingles.mjs';

const N = 4;
const CORPUS = [
  'В мрачной тьме далёкого будущего есть только война. Ксеносы, еретики и демоны ' +
    'угрожают Империуму со всех сторон, и Инквизиция ведёт свою тайную войну.',
  'Космодесантник в силовой броне способен выжить там, где обычный человек погибает ' +
    'за несколько секунд. Броня питается от реактора спины и требует обучения.',
];

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('shingles: нормализация', () => {
  it('приводит регистр, ё и пунктуацию', () => {
    expect(normalizeText('Ёлка, МОРОЗ!')).toBe('елка мороз');
    expect(normalizeText('  ...  ')).toBe('');
  });

  it('делит текст на слова', () => {
    expect(tokenize('Слуга Императора — это щит.')).toEqual([
      'слуга',
      'императора',
      'это',
      'щит',
    ]);
  });
});

describe('shingles: хеши', () => {
  it('одинаковые окна дают одинаковые пары', () => {
    const tokens = tokenize(CORPUS[0]);
    const left = windowHashes(tokens, N);
    const right = windowHashes(tokens, N);
    expect(Array.from(left.first)).toEqual(Array.from(right.first));
    expect(Array.from(left.second)).toEqual(Array.from(right.second));
  });

  it('сдвиг текста не ломает окна внутри него', () => {
    const tokens = tokenize(CORPUS[0]);
    const shifted = windowHashes(tokens.slice(3), N);
    const full = windowHashes(tokens, N);
    const fullPair = `${full.first[0]}:${full.second[0]}`;
    const shiftedPairs = new Set(
      Array.from(
        shifted.first,
        (value, index) => `${value}:${shifted.second[index]}`,
      ),
    );
    expect(shiftedPairs.has(fullPair)).toBe(false);
    const inner = `${full.first[3]}:${full.second[3]}`;
    expect(shiftedPairs.has(inner)).toBe(true);
  });

  it('короткий текст не даёт окон', () => {
    expect(windowHashes(tokenize('два слова'), N).first.length).toBe(0);
  });
});

describe('shingles: поиск совпадений', () => {
  const index = buildIndex(CORPUS, N);

  it('находит точную копию фрагмента', () => {
    const result = findMatches(
      'Ксеносы, еретики и демоны угрожают Империуму.',
      index,
    );
    expect(result.count).toBeGreaterThan(0);
    expect(result.samples[0]).toContain('ксеносы');
  });

  it('находит перепечатку с заменой одного слова', () => {
    const result = findMatches(
      'Ксеносы, еретики и чудовища угрожают Империуму со всех сторон, и Инквизиция ' +
        'ведёт свою тайную войну.',
      index,
    );
    expect(result.count).toBeGreaterThan(0);
  });

  it('игнорирует окна из одних чисел', () => {
    const numeric = buildIndex(['0 1 2 3 4 5 6 7 8 9 10 11 12'], N);
    expect(numeric.first.length).toBe(0);
    const result = findMatches('0 1 2 3 4 5 6 7 8 9 10 11 12', index);
    expect(result.count).toBe(0);
  });

  it('не находит посторонний текст', () => {
    const result = findMatches(
      'Сегодня хорошая погода, птицы поют в саду.',
      index,
    );
    expect(result.count).toBe(0);
  });

  it('не считает одно окно дважды', () => {
    const phrase = 'Ксеносы еретики и демоны угрожают Империуму';
    const once = findMatches(phrase, index);
    expect(once.count).toBe(1);
  });
});

describe('shingles: файл индекса', () => {
  it('переживает запись и чтение', () => {
    const directory = mkdtempSync(join(tmpdir(), 'dcs-shingles-'));
    directories.push(directory);
    const file = join(directory, 'index.bin');
    const index = buildIndex(CORPUS, N);
    writeIndex(file, index);

    const restored = readIndex(file);
    expect(restored.n).toBe(N);
    expect(restored.first.length).toBe(index.first.length);
    expect(Array.from(restored.first)).toEqual(Array.from(index.first));
    expect(Array.from(restored.second)).toEqual(Array.from(index.second));
  });

  it('отвергает чужой файл', () => {
    const directory = mkdtempSync(join(tmpdir(), 'dcs-shingles-'));
    directories.push(directory);
    const file = join(directory, 'index.bin');
    writeIndex(file, buildIndex(CORPUS, N));
    expect(() => readIndex(`${file}.missing`)).toThrow();
  });
});
