import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { translations } from '@/lib/i18n/translations';

/**
 * ─── LANDMARK: SANDBOX DICTIONARY USAGE GUARD ────────────────────────────
 * Обратная проверка к конформансу: тот требует одинаковый набор ключей в
 * en/ru, этот — чтобы каждый ключ где-то применялся. Без него словарь
 * обрастает остатками переименованных секций, и шаблон копируют вместе с
 * мусором.
 *
 * Сканер видит статические литералы и шаблонные префиксы. Всё, что
 * собирается в рантайме, объявляется в DYNAMIC_PREFIXES; ключи контракта
 * (имя/описание/система) живут в манифесте и проверяются отдельно.
 */
const ROOT = process.cwd();
const DYNAMIC_PREFIXES: readonly string[] = ['sandbox.stat.'];
const CONTRACT_KEYS: readonly string[] = [
  'sandbox.name',
  'sandbox.description',
  'sandbox.systemName',
];

function codeText(): string {
  return fs
    .readdirSync(path.join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })
    .map((file) => path.join(ROOT, 'src', file))
    .filter((file) => /\.(ts|tsx)$/.test(file))
    .filter((file) => !file.includes(`${path.sep}i18n${path.sep}`))
    .filter((file) => !file.includes(`${path.sep}tests${path.sep}`))
    .filter((file) => !file.endsWith('.generated.ts'))
    .map((file) => fs.readFileSync(file, 'utf8'))
    .join('\n');
}

describe('sandbox: словарь без мёртвых ключей', () => {
  it('каждый ключ sandbox.* применяется в коде', () => {
    const text = codeText();
    const literals = new Set<string>();
    for (const match of text.matchAll(
      /['"`]((?:[A-Za-z][A-Za-z0-9_-]*\.)+[A-Za-z0-9_.-]+)['"`]/g,
    )) {
      literals.add(match[1]);
    }
    const prefixes = new Set<string>();
    for (const match of text.matchAll(
      /`((?:[A-Za-z][A-Za-z0-9_-]*\.)+[A-Za-z0-9_.-]*)\$\{/g,
    )) {
      prefixes.add(match[1]);
    }

    expect(literals.size, 'сканер не нашёл литералов').toBeGreaterThan(40);

    const dictionaryKeys = Object.keys(translations.en)
      .filter((key) => key.startsWith('sandbox.'))
      .sort();
    expect(dictionaryKeys.length).toBeGreaterThan(80);

    const dynamic = [...DYNAMIC_PREFIXES, ...prefixes];
    const unused = dictionaryKeys.filter(
      (key) =>
        !literals.has(key) &&
        !CONTRACT_KEYS.includes(key) &&
        !dynamic.some((prefix) => key.startsWith(prefix)),
    );
    expect(
      unused,
      'ключи без применения: удалить из en/ru или объявить динамическое семейство',
    ).toEqual([]);
  });
});
