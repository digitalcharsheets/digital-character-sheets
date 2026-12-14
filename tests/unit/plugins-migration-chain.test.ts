import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { gamePlugins } from '@/games/registry';
import { normalizeCharacterRecord } from '@/lib/characters';

import {
  cleanupTempDirs,
  loadPluginGenerator,
} from '@tests/support/plugin-generator';

/**
 * ─── LANDMARK: MIGRATION BASELINE ─────────────────────────────────────────
 * Цепочки миграций листов удалены из рантайма: у каждого плагина
 * `migrations: []`, а `schemaVersion` — минимальная читаемая версия (baseline).
 *
 * Проверяется:
 *   • реальные плагины объявляют baseline-версии и пустую цепочку;
 *   • нормализация принимает только текущую версию, старые/будущие листы не
 *     переписываются;
 *   • генератор понимает будущую baseline-семантику: пустая цепочка — норма,
 *     непустая начинается с `schemaVersion − число шагов`, идёт подряд по +1 и
 *     заканчивается `schemaVersion`.
 */

type Generator = {
  validatePluginFolder(input: {
    gamesDir: string;
    dirName: string;
    manifest: Record<string, unknown>;
  }): string[];
};

const generator = () => loadPluginGenerator<Generator>();

const tempDirs: string[] = [];
afterEach(() => {
  cleanupTempDirs(tempDirs);
});

/** Манифест фиктивного плагина с заданной цепочкой миграций. */
function manifestWith(
  schemaVersion: number,
  migrations: unknown[],
): Record<string, unknown> {
  return {
    manifestVersion: 3,
    pluginApi: '^2.0.0',
    id: 'probe',
    gameId: 'probeGame',
    shortCode: 'probe',
    version: '0.1.0',
    order: 90,
    defaultStatus: 'hidden',
    name: { en: 'Probe', ru: 'Проба' },
    description: { en: 'Probe plugin', ru: 'Пробный плагин' },
    tags: [],
    author: 'tests',
    license: 'MIT',
    schemaVersion,
    game: {
      id: 'probeGame',
      order: 90,
      name: { en: 'Probe game', ru: 'Пробная игра' },
      description: { en: 'Probe game', ru: 'Пробная игра' },
    },
    dependencies: { host: '^2.0.0', plugins: {} },
    entry: { module: 'index.ts#probeModule' },
    sheet: {
      mode: 'custom',
      client: 'sheet.tsx',
      createForm: 'create-form.tsx',
    },
    i18n: { en: 'i18n/en.json', ru: 'i18n/ru.json' },
    demo: { entry: 'index.ts#createDemo' },
    export: {
      json: 'index.ts#toPortableJson',
      excel: 'index.ts#buildExcelSections',
    },
    migrations,
    tests: { conformance: '>=1' },
  };
}

function makeGamesDir(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-baseline-'));
  tempDirs.push(root);
  const gamesDir = path.join(root, 'src/games');
  const pluginDir = path.join(gamesDir, 'probe');
  fs.mkdirSync(path.join(pluginDir, 'i18n'), { recursive: true });
  const files: Record<string, string> = {
    'index.ts': 'export const probeModule = {};\n',
    'sheet.tsx': 'export const ProbeSheet = () => null;\n',
    'create-form.tsx': 'export const ProbeForm = () => null;\n',
    'i18n/en.json': '{}\n',
    'i18n/ru.json': '{}\n',
  };
  for (const [file, source] of Object.entries(files)) {
    fs.writeFileSync(path.join(pluginDir, file), source, 'utf8');
  }
  return gamesDir;
}

async function errorsFor(
  schemaVersion: number,
  migrations: unknown[],
): Promise<string> {
  const { validatePluginFolder } = await generator();
  const gamesDir = makeGamesDir();
  return validatePluginFolder({
    gamesDir,
    dirName: 'probe',
    manifest: manifestWith(schemaVersion, migrations),
  }).join('\n');
}

describe('baseline: реальные плагины', () => {
  it('объявляют baseline-версии и пустую цепочку миграций', () => {
    for (const plugin of gamePlugins) {
      expect(plugin.manifest.schemaVersion, plugin.manifest.id).toBeGreaterThan(
        0,
      );
      expect(plugin.manifest.migrations, plugin.manifest.id).toEqual([]);
      expect(plugin.module.schemaVersion, plugin.manifest.id).toBe(
        plugin.manifest.schemaVersion,
      );
      expect(
        (plugin.module as unknown as Record<string, unknown>).migrations,
        plugin.manifest.id,
      ).toBeUndefined();
    }
  });
});

describe('baseline: нормализация листа', () => {
  it.each(gamePlugins.map((plugin) => [plugin.manifest.id, plugin] as const))(
    '%s: лист текущей версии нормализуется идемпотентно',
    (_id, plugin) => {
      const demo = {
        id: `${plugin.manifest.id}-baseline`,
        ...plugin.module.createDemo(),
      };
      const first = normalizeCharacterRecord(demo);
      expect(first.supported).toBe(true);
      expect(first.issues).toEqual([]);
      expect(first.character.schemaVersion).toBe(plugin.manifest.schemaVersion);
      expect(first.character.systemId).toBe(plugin.manifest.id);

      const second = normalizeCharacterRecord(
        first.character as unknown as Record<string, unknown>,
      );
      expect(second.changed).toBe(false);
      expect(second.issues).toEqual([]);
    },
  );

  it.each(gamePlugins.map((plugin) => [plugin.manifest.id, plugin] as const))(
    '%s: лист старой версии не переписывается',
    (_id, plugin) => {
      const old = {
        id: `${plugin.manifest.id}-old`,
        ...plugin.module.createDemo(),
        schemaVersion: plugin.manifest.schemaVersion - 1,
      };
      const result = normalizeCharacterRecord(old);
      expect(result.supported).toBe(false);
      expect(result.changed).toBe(false);
      expect(result.issues.join(' ')).toContain('ниже минимальной');
      expect(
        (result.character as unknown as Record<string, unknown>).schemaVersion,
      ).toBe(plugin.manifest.schemaVersion - 1);
    },
  );

  it.each(gamePlugins.map((plugin) => [plugin.manifest.id, plugin] as const))(
    '%s: лист более новой версии не трогается',
    (_id, plugin) => {
      const future = {
        id: `${plugin.manifest.id}-future`,
        ...plugin.module.createDemo(),
        schemaVersion: plugin.manifest.schemaVersion + 1,
      };
      const result = normalizeCharacterRecord(future);
      expect(result.supported).toBe(false);
      expect(result.issues.join(' ')).toContain('новее поддерживаемой');
    },
  );

  it('лист без systemId не угадывается', () => {
    const first = gamePlugins[0];
    const raw = {
      id: 'no-system',
      ...first.module.createDemo(),
      schemaVersion: first.manifest.schemaVersion,
    } as Record<string, unknown>;
    delete raw.systemId;
    const result = normalizeCharacterRecord(raw);
    expect(result.supported).toBe(false);
    expect(result.issues.join(' ')).toContain('нет systemId');
  });
});

describe('baseline: гейт генератора', () => {
  it('пустая цепочка — норма при любой schemaVersion', async () => {
    expect(await errorsFor(1, [])).toBe('');
    expect(await errorsFor(5, [])).toBe('');
  });

  it('непустая цепочка идёт от schemaVersion − число шагов до schemaVersion', async () => {
    const steps = [
      { from: 2, to: 3, entry: 'index.ts#migrateV2toV3' },
      { from: 3, to: 4, entry: 'index.ts#migrateV3toV4' },
    ];
    expect(await errorsFor(4, steps)).toBe('');
    // Два шага от baseline 1 (schemaVersion 3) тоже валидны.
    expect(
      await errorsFor(3, [
        { from: 1, to: 2, entry: 'index.ts#migrateV1toV2' },
        { from: 2, to: 3, entry: 'index.ts#migrateV2toV3' },
      ]),
    ).toBe('');
  });

  it('цепочка, начинающаяся не от baseline, отвергается', async () => {
    const errors = await errorsFor(4, [
      { from: 1, to: 2, entry: 'index.ts#migrateV1toV2' },
      { from: 2, to: 3, entry: 'index.ts#migrateV2toV3' },
    ]);
    expect(errors).toContain('ожидался шаг с 2');
  });

  it('шагов больше, чем помещается в schemaVersion', async () => {
    const errors = await errorsFor(2, [
      { from: 1, to: 2, entry: 'index.ts#migrateV1toV2' },
      { from: 2, to: 3, entry: 'index.ts#migrateV2toV3' },
    ]);
    expect(errors).toContain('не помещаются');
  });

  it('разрыв шага и несовпадение с schemaVersion ловятся', async () => {
    const gap = await errorsFor(3, [
      { from: 1, to: 2, entry: 'index.ts#migrateV1toV2' },
      { from: 2, to: 4, entry: 'index.ts#migrateV2toV4' },
    ]);
    expect(gap).toContain('должен вести в 3');
    expect(gap).toContain('schemaVersion = 3');

    const unfinished = await errorsFor(5, [
      { from: 3, to: 4, entry: 'index.ts#migrateV3toV4' },
    ]);
    expect(unfinished).toContain('заканчивается на 4');
  });
});
