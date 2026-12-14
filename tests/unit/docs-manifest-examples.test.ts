import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: DOCS MANIFEST EXAMPLES ──────────────────────────────────────
 * Примеры манифестов в `docs/` — не иллюстрация, а копипаста: читатель
 * переносит их в `src/games/<id>/plugin.json`. Поэтому каждый пример обязан
 * проходить ту же схему и то же правило цепочки миграций, что и живой
 * манифест. Пустая цепочка — baseline: `schemaVersion` и есть минимальная
 * читаемая версия; непустая начинается со `schemaVersion` минус число шагов.
 */

type Manifest = Record<string, any>;
type Generator = {
  /** Возвращает список ошибок схемы; пустой массив — валидно. */
  createManifestValidator(schemaPath?: string): (manifest: unknown) => string[];
};

let cached: Promise<Generator> | undefined;
function generator(): Promise<Generator> {
  cached ??= import('../../scripts/plugins/generate.mjs').then(
    (module) => module as unknown as Generator,
  );
  return cached;
}

const DOC_FILES = ['docs/plugin-sdk.md', 'docs/game-modules.md'];

/** Все `json`-блоки документа, похожие на манифест плагина. */
function manifestExamples(): { file: string; manifest: Manifest }[] {
  const found: { file: string; manifest: Manifest }[] = [];
  for (const file of DOC_FILES) {
    const text = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
    for (const match of text.matchAll(/```json\n([\s\S]*?)```/g)) {
      const source = match[1];
      if (!source.includes('"manifestVersion"')) continue;
      found.push({ file, manifest: JSON.parse(source) });
    }
  }
  return found;
}

/**
 * Ошибки цепочки миграций. Пустая цепочка — baseline (`schemaVersion` и есть
 * минимум). Непустая начинается с `schemaVersion` минус число шагов, идёт
 * подряд по +1 и заканчивается `schemaVersion`.
 */
function migrationErrors(manifest: Manifest): string[] {
  const errors: string[] = [];
  const steps = [...(manifest.migrations ?? [])].sort(
    (a: Manifest, b: Manifest) => a.from - b.from,
  );
  if (steps.length === 0) return errors;
  const baseline = manifest.schemaVersion - steps.length;
  if (baseline < 1) {
    errors.push(
      `${steps.length} шагов не помещаются в schemaVersion ${manifest.schemaVersion}`,
    );
    return errors;
  }
  let expected = baseline;
  for (const step of steps) {
    if (step.from !== expected) {
      errors.push(`ожидался шаг с ${expected}, найден с ${step.from}`);
    }
    if (step.to !== step.from + 1) {
      errors.push(`шаг ${step.from} ведёт в ${step.to}`);
    }
    expected = step.to;
  }
  if (expected !== manifest.schemaVersion) {
    errors.push(
      `цепочка кончается на ${expected}, schemaVersion ${manifest.schemaVersion}`,
    );
  }
  return errors;
}

const examples = manifestExamples();

describe('примеры манифестов в docs/ валидны', () => {
  it('документы содержат хотя бы один пример', () => {
    expect(examples.length).toBeGreaterThanOrEqual(2);
  });

  it.each(examples.map((example) => [example.file, example] as const))(
    '%s: проходит JSON Schema',
    async (_file, example) => {
      const { createManifestValidator } = await generator();
      const validate = createManifestValidator();
      expect(validate(example.manifest)).toEqual([]);
    },
  );

  it.each(examples.map((example) => [example.file, example] as const))(
    '%s: цепочка миграций согласована с baseline',
    (_file, example) => {
      expect(migrationErrors(example.manifest)).toEqual([]);
    },
  );

  it.each(examples.map((example) => [example.file, example] as const))(
    '%s: словари в .json, а не в legacy .ts',
    (_file, example) => {
      for (const [locale, file] of Object.entries(example.manifest.i18n)) {
        expect(file, locale).toMatch(/\.json$/);
      }
    },
  );
});

describe('правило baseline-цепочки миграций', () => {
  it('пустая цепочка — baseline: schemaVersion и есть минимум', () => {
    expect(migrationErrors({ schemaVersion: 11, migrations: [] })).toEqual([]);
  });

  it('непустая цепочка начинается со schemaVersion минус число шагов', () => {
    expect(
      migrationErrors({
        schemaVersion: 13,
        migrations: [
          { from: 11, to: 12 },
          { from: 12, to: 13 },
        ],
      }),
    ).toEqual([]);
  });

  it('шаг не с baseline и разрыв цепочки ловятся', () => {
    expect(
      migrationErrors({
        schemaVersion: 13,
        migrations: [{ from: 10, to: 11 }],
      }),
    ).not.toEqual([]);
    expect(
      migrationErrors({
        schemaVersion: 14,
        migrations: [
          { from: 11, to: 12 },
          { from: 13, to: 14 },
        ],
      }),
    ).not.toEqual([]);
    expect(
      migrationErrors({
        schemaVersion: 1,
        migrations: [{ from: 1, to: 2 }],
      }),
    ).not.toEqual([]);
  });
});
