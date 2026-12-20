import { describe, expect, it } from 'vitest';

import { readRepoFile as read } from '../support/ci-workflow';

/**
 * ─── LANDMARK: DEPENDENCY OVERRIDES AND NODE REQUIREMENT DRIFT ─────────────
 * `npm audit` ходит в registry, поэтому в unit-тестах его нет. Здесь
 * зафиксированы инварианты, которые аудит проверяет на релизе:
 *
 *   1. `overrides` закрепляют исправленные `cross-spawn` и `minimatch`
 *      (GHSA-w3gc-668g-rf8f и GHSA-3924-r96c-gp9w), а lockfile им следует;
 *   2. в lockfile нет ни одной копии этих пакетов из advisory-диапазонов;
 *      оба пакета остаются dev-only (prod-цепочка чистая);
 *   3. `minimatch` переопределён точечно: ESLint-плагины на `minimatch@3.x`
 *      не ломаются, потому что root-override на 11.x им не навязан;
 *   4. сообщения о минимальном Node в `predeploy.sh`/`visual.sh` совпадают
 *      с `engines.node` (раньше там оставался дрейф «Node.js 18.18+»).
 *
 * Реальный `npm audit` (0) и `npm audit --omit=dev` (0) прогоняются в
 * проверках задачи/релиза; тест не требует сети.
 */

const pkg = JSON.parse(read('package.json')) as {
  engines: { node: string };
  overrides: {
    'cross-spawn': string;
    '@typescript-eslint/typescript-estree': { minimatch: string };
    minimatch?: string;
  };
};

const lock = JSON.parse(read('package-lock.json')) as {
  packages: Record<string, { version?: string; dev?: boolean }>;
};

const predeploy = read('scripts/predeploy.sh');
const visual = read('scripts/visual.sh');

type Version = [number, number, number];

function parseVersion(version: string): Version {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!match) throw new Error(`не удалось разобрать версию: ${version}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareVersions(a: string, b: string): number {
  const [aMajor, aMinor, aPatch] = parseVersion(a);
  const [bMajor, bMinor, bPatch] = parseVersion(b);
  return aMajor - bMajor || aMinor - bMinor || aPatch - bPatch;
}

/**
 * GHSA-w3gc-668g-rf8f: `cross-spawn >=7.0.0 <7.1.1` (исправлено в 7.1.1).
 * GHSA-3924-r96c-gp9w: `minimatch >=11.0.6 <=11.0.9` (исправлено после 11.0.9).
 */
function isVulnerableCrossSpawn(version: string): boolean {
  return (
    compareVersions(version, '7.0.0') >= 0 &&
    compareVersions(version, '7.1.1') < 0
  );
}

function isVulnerableMinimatch(version: string): boolean {
  return (
    compareVersions(version, '11.0.6') >= 0 &&
    compareVersions(version, '11.0.9') <= 0
  );
}

/** Записи lockfile для пакета: корневая и вложенные `node_modules/.../<name>`. */
function lockedVersions(name: string): string[] {
  return Object.entries(lock.packages)
    .filter(
      ([key]) =>
        key === `node_modules/${name}` || key.endsWith(`/node_modules/${name}`),
    )
    .map(([, entry]) => entry.version)
    .filter((version): version is string => Boolean(version));
}

describe('overrides: исправленные cross-spawn и minimatch', () => {
  it('cross-spawn закреплён на 7.1.1 вне advisory-диапазона', () => {
    const override = pkg.overrides['cross-spawn'];
    expect(override).toBe('7.1.1');
    expect(isVulnerableCrossSpawn(override)).toBe(false);
  });

  it('minimatch для @typescript-eslint/typescript-estree закреплён на 11.0.19', () => {
    const override =
      pkg.overrides['@typescript-eslint/typescript-estree'].minimatch;
    expect(override).toBe('11.0.19');
    expect(isVulnerableMinimatch(override)).toBe(false);
  });

  it('root-override minimatch не навязан ESLint-плагинам на 3.x', () => {
    // `@eslint/eslintrc`, `eslint-plugin-import` и др. требуют minimatch ^3.1.5;
    // root-override 11.x сломал бы их. Поэтому override точечный, под
    // typescript-estree, а в lock остаются отдельные 3.1.5.
    expect(pkg.overrides.minimatch).toBeUndefined();
    const minimatchVersions = lockedVersions('minimatch');
    expect(minimatchVersions).toContain('3.1.5');
    expect(minimatchVersions).toContain(
      pkg.overrides['@typescript-eslint/typescript-estree'].minimatch,
    );
  });

  it('self-check диапазонов: старые версии ловятся, исправленные — нет', () => {
    expect(isVulnerableCrossSpawn('7.0.0')).toBe(true);
    expect(isVulnerableCrossSpawn('7.1.0')).toBe(true);
    expect(isVulnerableCrossSpawn('7.1.1')).toBe(false);
    expect(isVulnerableMinimatch('11.0.6')).toBe(true);
    expect(isVulnerableMinimatch('11.0.8')).toBe(true);
    expect(isVulnerableMinimatch('11.0.9')).toBe(true);
    expect(isVulnerableMinimatch('11.0.10')).toBe(false);
    expect(isVulnerableMinimatch('11.0.19')).toBe(false);
    expect(isVulnerableMinimatch('3.1.5')).toBe(false);
  });
});

describe('lockfile: следует overrides и чист от advisory-диапазонов', () => {
  it('корневые записи совпадают с overrides', () => {
    expect(lock.packages['node_modules/cross-spawn']?.version).toBe(
      pkg.overrides['cross-spawn'],
    );
    expect(lock.packages['node_modules/minimatch']?.version).toBe(
      pkg.overrides['@typescript-eslint/typescript-estree'].minimatch,
    );
  });

  it('ни одна копия cross-spawn/minimatch в lock не попадает в advisory', () => {
    const vulnerableCrossSpawn = lockedVersions('cross-spawn').filter(
      isVulnerableCrossSpawn,
    );
    const vulnerableMinimatch = lockedVersions('minimatch').filter(
      isVulnerableMinimatch,
    );
    expect(vulnerableCrossSpawn, 'cross-spawn в advisory-диапазоне').toEqual(
      [],
    );
    expect(vulnerableMinimatch, 'minimatch в advisory-диапазоне').toEqual([]);
  });

  it('оба пакета остаются dev-only: prod-цепочка не затронута', () => {
    expect(lock.packages['node_modules/cross-spawn']?.dev).toBe(true);
    expect(lock.packages['node_modules/minimatch']?.dev).toBe(true);
  });
});

describe('сообщения о Node.js не дрейфуют от engines.node', () => {
  const minimum = pkg.engines.node.replace(/^>=/, '');
  const [major, minor] = parseVersion(minimum);
  const expected = `Нужен Node.js ${major}.${minor}+`;

  it('predeploy.sh и visual.sh называют версию из engines.node', () => {
    expect(pkg.engines.node).toMatch(/^>=\d+\.\d+\.\d+$/);
    expect(predeploy).toContain(expected);
    expect(visual).toContain(expected);
  });

  it('старое требование 18.18+ не вернулось', () => {
    expect(predeploy).not.toContain('Node.js 18.18');
    expect(visual).not.toContain('Node.js 18.18');
  });
});
