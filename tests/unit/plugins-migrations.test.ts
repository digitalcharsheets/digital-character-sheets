import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: PLUGIN MIGRATION WARNINGS ───────────────────────────────────
 * Baseline-семантика: пустая цепочка миграций — нормальная конфигурация
 * (`schemaVersion` и есть минимальная читаемая версия). Поэтому генератор не
 * предупреждает о ней и отчёт `buildRegistry` чист.
 */

type WarningPlugin = {
  dirName: string;
  manifest: { schemaVersion: number; migrations: unknown[] };
};

type Generator = {
  collectWarnings(plugins: WarningPlugin[]): string[];
  buildRegistry(options?: { gamesDir?: string; schemaPath?: string }): {
    plugins: { id: string; schemaVersion: number }[];
    warnings: string[];
  };
};

function plugin(dirName: string, schemaVersion: number, steps: number) {
  return {
    dirName,
    manifest: {
      schemaVersion,
      migrations: Array.from({ length: steps }, (_, index) => ({
        from: schemaVersion - steps + index,
        to: schemaVersion - steps + index + 1,
        entry: `index.ts#migrateV${index + 1}`,
      })),
    },
  };
}

describe('baseline: пустая цепочка миграций — норма', () => {
  it('collectWarnings не предупреждает о пустой цепочке', async () => {
    const { collectWarnings } =
      (await import('../../scripts/plugins/generate.mjs')) as unknown as Generator;
    const warnings = collectWarnings([
      plugin('empty-chain', 3, 0),
      plugin('v1-only', 1, 0),
      plugin('future-chain', 3, 2),
    ]);
    expect(warnings).toEqual([]);
  });

  it('в отчёте генератора предупреждений нет', async () => {
    const { buildRegistry } =
      (await import('../../scripts/plugins/generate.mjs')) as unknown as Generator;
    const { plugins, warnings } = buildRegistry();
    expect(plugins.length).toBeGreaterThan(0);
    expect(warnings).toEqual([]);
  });
});
