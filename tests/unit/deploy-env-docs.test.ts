import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runtimeEnvSchema } from '@/lib/env';

/**
 * ─── LANDMARK: DOCS ENV CONTRACT ──────────────────────────────────────────
 * `docs/deployment.md` — единственная таблица переменных для оператора, а
 * `src/lib/env.ts` — источник истины схемы. Раньше таблица разошлась со
 * схемой на три поля (`DCS_CONTENT_DIR`, `DCS_QUIET_ADMIN_CREDS`,
 * `DCS_SERVER_DERIVE`), потому что сверялась глазами.
 *
 * Контракт: таблица `### Runtime schema` перечисляет ровно поля
 * `runtimeEnvSchema`, `.env.example` упоминает каждое из них, а обёрточные
 * `DCS_AUTO_UPGRADE`/`DCS_BACKUP_DIR` живут отдельной таблицей и в схему не
 * входят.
 */

const ROOT = process.cwd();
const DEPLOYMENT = fs.readFileSync(
  path.join(ROOT, 'docs', 'deployment.md'),
  'utf8',
);
const ENV_EXAMPLE = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');

const SCHEMA_KEYS = Object.keys(runtimeEnvSchema.shape).sort();
const WRAPPER_KEYS = ['DCS_AUTO_UPGRADE', 'DCS_BACKUP_DIR'];

/** Раздел от заголовка `### …` до следующего заголовка того же или верхнего уровня. */
function section(heading: string): string {
  const start = DEPLOYMENT.indexOf(`\n${heading}\n`);
  expect(start, `нет раздела ${heading}`).toBeGreaterThanOrEqual(0);
  const rest = DEPLOYMENT.slice(start + heading.length + 2);
  const end = rest.search(/\n#{2,3} /);
  return end === -1 ? rest : rest.slice(0, end);
}

/** Имена `DCS_*` из строк таблицы `| \`DCS_…\` | … |`. */
function tableDcsNames(text: string): string[] {
  return [...text.matchAll(/^\|\s*`(DCS_[A-Z0-9_]+)`\s*\|/gm)]
    .map((match) => match[1])
    .sort();
}

const schemaSection = section('### Runtime schema');
const wrapperSection = section('### Launch wrapper and process variables');

describe('docs/deployment.md: таблица env сходится со схемой', () => {
  it('таблица Runtime schema содержит все поля runtimeEnvSchema', () => {
    expect(SCHEMA_KEYS.length).toBeGreaterThan(20);
    expect(tableDcsNames(schemaSection)).toEqual(SCHEMA_KEYS);
  });

  it('в таблице Runtime schema нет дублей и обёрточных переменных', () => {
    const names = tableDcsNames(schemaSection);
    expect(new Set(names).size, 'дубли строк').toBe(names.length);
    for (const wrapper of WRAPPER_KEYS) {
      expect(names, `${wrapper} — не поле схемы`).not.toContain(wrapper);
      expect(
        SCHEMA_KEYS,
        `${wrapper} не должно быть в runtimeEnvSchema`,
      ).not.toContain(wrapper);
    }
  });

  it('обёрточные переменные вынесены в отдельную таблицу', () => {
    expect(tableDcsNames(wrapperSection)).toEqual([...WRAPPER_KEYS].sort());
  });

  it('.env.example упоминает каждое поле схемы и обе обёртки', () => {
    const mentioned = new Set(
      [...ENV_EXAMPLE.matchAll(/^#?\s*(DCS_[A-Z0-9_]+)=/gm)].map(
        (match) => match[1],
      ),
    );
    const missing = [...SCHEMA_KEYS, ...WRAPPER_KEYS].filter(
      (key) => !mentioned.has(key),
    );
    expect(missing, 'нет в .env.example').toEqual([]);
  });
});
