import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: ICON BUILD ─────────────────────────────────────────────────
 * Сборка иконок вкладок (`scripts/icons/build.mjs`) — такой же гейт, как
 * генерация реестра: список игр берётся из манифестов, растр собирается из
 * SVG-мастера, а плагин без мастера не ломает сборку.
 *
 * Проверяем ровно три вещи, остальное — дело `npm run verify`: классификацию
 * плагинов, запись артефактов и то, что `--check` действительно ловит
 * устаревший растр, а не всегда зелёный.
 */
type IconJob = {
  id: string;
  order: number;
  svg: string;
  svgExists: boolean;
  png: string;
  pngExists: boolean;
};

type IconsModule = {
  planIcons(root?: string): {
    icons: IconJob[];
    missing: string[];
  };
  buildIcons(options?: { root?: string; check?: boolean }): Promise<{
    stale: { file: string; label: string }[];
  }>;
  packIco(frames: { size: number; png: Buffer }[]): Buffer;
  generateFaviconsModule(icons: { id: string; order: number }[]): string;
};

const icons =
  (await import('../../scripts/icons/build.mjs')) as unknown as IconsModule;

const MASTER =
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">' +
  '<rect width="32" height="32" rx="7" fill="#4F60C9"/></svg>';

// 1×1 PNG: плагин со старым готовым растром не должен перерисовываться.
const LEGACY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

/** Временный корень приложения с тремя плагинами. */
function makeRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'dcs-icons-'));
  roots.push(root);

  mkdirSync(join(root, 'assets/brand'), { recursive: true });
  writeFileSync(join(root, 'assets/brand/icon.svg'), MASTER);

  const plugins: [string, number, 'svg' | 'png' | 'none'][] = [
    ['alpha', 10, 'svg'],
    ['beta', 20, 'png'],
    ['gamma', 30, 'none'],
  ];
  for (const [id, order, kind] of plugins) {
    const dir = join(root, 'src/games', id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'plugin.json'),
      JSON.stringify({ id, order, version: '1.0.0' }),
    );
    if (kind === 'none') continue;
    mkdirSync(join(dir, 'assets'), { recursive: true });
    if (kind === 'svg') writeFileSync(join(dir, 'assets/favicon.svg'), MASTER);
    else writeFileSync(join(dir, 'assets/favicon.png'), LEGACY_PNG);
  }
  return root;
}

function pngSize(buffer: Buffer): { width: number; height: number } {
  expect(buffer.subarray(1, 4).toString('ascii')).toBe('PNG');
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

describe('иконки: сборка из SVG-мастеров', () => {
  it('план берёт игры из манифестов и знает, у кого нет иконки', () => {
    const plan = icons.planIcons(makeRoot());
    expect(plan.icons.map((icon) => icon.id)).toEqual(['alpha', 'beta']);
    expect(plan.missing).toEqual(['gamma']);
    expect(plan.icons[0].svgExists).toBe(true);
    expect(plan.icons[1].pngExists).toBe(true);
  });

  it('собирает иконку ядра, растр игры и реестр без отсутствующих плагинов', async () => {
    const root = makeRoot();
    await icons.buildIcons({ root });

    const ico = readFileSync(join(root, 'src/app/favicon.ico'));
    expect(ico.readUInt16LE(2)).toBe(1); // type: icon
    expect(ico.readUInt16LE(4)).toBe(6); // 16/32/48/64/128/256

    expect(
      pngSize(readFileSync(join(root, 'public/favicon-default.png'))),
    ).toEqual({
      width: 32,
      height: 32,
    });
    // Знак шапки — тот же мастер, скопированный без растеризации.
    expect(readFileSync(join(root, 'public/brand-mark.svg'), 'utf8')).toBe(
      MASTER,
    );
    expect(readFileSync(join(root, 'public/brand/alpha.svg'), 'utf8')).toBe(
      MASTER,
    );
    expect(existsSync(join(root, 'public/brand/beta.svg'))).toBe(false);
    expect(
      pngSize(readFileSync(join(root, 'src/games/alpha/assets/favicon.png'))),
    ).toEqual({
      width: 32,
      height: 32,
    });

    const registry = readFileSync(
      join(root, 'src/games/favicons.generated.ts'),
      'utf8',
    );
    expect(registry).toContain(
      "import alpha from './alpha/assets/favicon.png';",
    );
    expect(registry).toContain('  alpha: src(alpha),');
    expect(registry).toContain('  beta: src(beta),');
    expect(registry).not.toContain('gamma');
    // В шапке — только векторные мастера: у beta есть лишь растр.
    expect(registry).toContain("  alpha: '/brand/alpha.svg',");
    expect(registry).not.toContain("beta: '/brand/beta.svg'");
  });

  it('готовый PNG без мастера не перерисовывается', async () => {
    const root = makeRoot();
    const legacy = join(root, 'src/games/beta/assets/favicon.png');
    await icons.buildIcons({ root });
    expect(readFileSync(legacy).equals(LEGACY_PNG)).toBe(true);
  });

  it('--check падает, когда мастер изменился, и ничего не пишет', async () => {
    const root = makeRoot();
    await icons.buildIcons({ root });
    const before = readFileSync(
      join(root, 'src/games/alpha/assets/favicon.png'),
    );

    writeFileSync(
      join(root, 'src/games/alpha/assets/favicon.svg'),
      MASTER.replace('#4F60C9', '#9D252F'),
    );

    const { stale } = await icons.buildIcons({ root, check: true });
    expect(stale.map(({ label }) => label)).toContain('alpha · favicon.png');
    expect(
      readFileSync(join(root, 'src/games/alpha/assets/favicon.png')).equals(
        before,
      ),
    ).toBe(true);
    expect(existsSync(join(root, 'src/app/favicon.ico'))).toBe(true);
  });

  it('ICO: кадры идут подряд по офсетам из оглавления', () => {
    const ico = icons.packIco([
      { size: 16, png: Buffer.from('abcd') },
      { size: 32, png: Buffer.from('efghij') },
    ]);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(2);
    expect(ico.readUInt32LE(6 + 8)).toBe(4); // размер первого кадра
    expect(ico.readUInt32LE(6 + 12)).toBe(6 + 32); // его офсет
    expect(ico.readUInt32LE(6 + 16 + 12)).toBe(6 + 32 + 4); // офсет второго
  });

  it('реестр иконок без плагинов — пустой объект', () => {
    expect(icons.generateFaviconsModule([])).toContain(
      'export const generatedFavicons: Readonly<Record<string, string>> = {};',
    );
  });
});
