import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  analyze as analyzeRaw,
  main as mainRaw,
  validate as validateRaw,
} from '../../scripts/quality/check-assets.mjs';

/**
 * ─── LANDMARK: ASSET SCANNER FIXTURES ─────────────────────────────────────
 * `check-assets.mjs` — такой же инструмент контроля, как deadcode/knip,
 * поэтому его правила проверяются на синтетическом проекте: настоящий `src/`
 * меняется, а фикстуры держат случаи, на которых гейт ошибался бы (ссылка из
 * allowlist, CSS-селектор «использован самим собой», экранированный класс,
 * ассет в сгенерированном файле).
 */

interface AssetReport {
  assets: { file: string; used: boolean }[];
  css: { file: string; line: number; name: string; used: boolean }[];
}

interface Allowlist {
  assets?: { path: string; reason?: string }[];
  css?: { file: string; name: string; reason?: string }[];
}

const analyze = analyzeRaw as (root: string) => AssetReport;
const validate = validateRaw as (
  report: AssetReport,
  allowlist?: Allowlist,
) => string[];
const main = mainRaw as (argv: string[], root: string) => number;

const roots: string[] = [];

function write(root: string, file: string, content: string): void {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-assets-'));
  roots.push(root);
  write(
    root,
    'src/app/globals.css',
    [
      '.used { color: red; }',
      '.dead { color: blue; }',
      '.space-y-0\\.5 > * { margin: 0; }',
      '.self-only { color: green; }',
      ':global(.self-only) { user-select: none; }',
      '',
    ].join('\n'),
  );
  write(
    root,
    'src/components/view.tsx',
    [
      'export function View() {',
      '  return <div className="used space-y-0.5" />;',
      '}',
      '',
    ].join('\n'),
  );
  write(root, 'src/app/layout.tsx', "export const icon = '/logo.png';\n");
  write(root, 'public/logo.png', 'png');
  write(root, 'public/orphan.png', 'png');
  write(root, 'public/brand/alpha.svg', '<svg />');
  write(
    root,
    'src/games/favicons.generated.ts',
    "export const marks = { alpha: '/brand/alpha.svg' };\n",
  );
  write(root, 'src/app/splash.generated.json', '{}\n');
  return root;
}

function reportOf(root: string) {
  return analyze(root);
}

function allowlistOf(root: string): Allowlist {
  return JSON.parse(
    fs.readFileSync(
      path.join(root, 'scripts/quality/asset-allowlist.json'),
      'utf8',
    ),
  ) as Allowlist;
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe('ассеты и CSS: поиск мёртвого', () => {
  it('ассет с точной ссылкой и через сгенерированный файл считается живым', () => {
    const report = reportOf(makeRoot());
    const byFile = new Map(
      report.assets.map((asset) => [asset.file, asset.used]),
    );
    expect(byFile.get('public/logo.png')).toBe(true);
    expect(byFile.get('public/brand/alpha.svg')).toBe(true);
    expect(byFile.get('public/orphan.png')).toBe(false);
  });

  it('видит мёртвый ассет и мёртвый CSS-селектор', () => {
    const problems = validate(reportOf(makeRoot()));
    expect(problems.join('\n')).toContain('мёртвый ассет: public/orphan.png');
    expect(problems.join('\n')).toContain('мёртвый CSS-селектор');
    expect(problems.join('\n')).toContain('.dead');
  });

  it('CSS-селектор не считается используемым самим собой', () => {
    const report = reportOf(makeRoot());
    const names = report.css
      .filter((rule) => rule.used)
      .map((rule) => rule.name);
    // `.self-only` встречается только в своём же CSS — это не использование.
    expect(names).not.toContain('self-only');
  });

  it('экранированный класс `space-y-0\\.5` находитcя в разметке', () => {
    const report = reportOf(makeRoot());
    const rule = report.css.find((item) => item.name === 'space-y-0.5');
    expect(rule?.used).toBe(true);
  });
});

describe('ассеты и CSS: allowlist', () => {
  it('запись с reason снимает находку, и сам allowlist не делает ассет живым', () => {
    const root = makeRoot();
    write(
      root,
      'scripts/quality/asset-allowlist.json',
      JSON.stringify({
        assets: [{ path: 'public/orphan.png', reason: 'синтетический пример' }],
        css: [
          { file: 'src/app/globals.css', name: 'dead', reason: 'пример' },
          { file: 'src/app/globals.css', name: 'self-only', reason: 'пример' },
        ],
      }),
    );

    expect(validate(reportOf(root), allowlistOf(root))).toEqual([]);
  });

  it('запись без reason и устаревшая запись — ошибки', () => {
    const root = makeRoot();
    write(
      root,
      'scripts/quality/asset-allowlist.json',
      JSON.stringify({
        assets: [
          { path: 'public/logo.png', reason: 'живой' },
          { path: 'public/orphan.png' },
        ],
      }),
    );

    const problems = validate(reportOf(root), allowlistOf(root));
    expect(problems.join('\n')).toContain('запись без reason');
    expect(problems.join('\n')).toContain(
      'запись больше не нужна — public/logo.png',
    );
  });

  it('префикс каталога закрывает группу вендорных файлов', () => {
    const root = makeRoot();
    write(root, 'public/brand/old.svg', '<svg />');

    const problems = validate(reportOf(root), {
      assets: [
        { path: 'public/orphan.png', reason: 'пример' },
        { path: 'public/brand/', reason: 'генерируется сборкой' },
      ],
      css: [
        { file: 'src/app/globals.css', name: 'dead', reason: 'пример' },
        { file: 'src/app/globals.css', name: 'self-only', reason: 'пример' },
      ],
    });

    expect(problems).toEqual([]);
  });

  it('префикс без мёртвых файлов считается устаревшей записью', () => {
    const root = makeRoot();

    const problems = validate(reportOf(root), {
      assets: [
        { path: 'public/orphan.png', reason: 'пример' },
        { path: 'public/brand/', reason: 'генерируется сборкой' },
      ],
      css: [{ file: 'src/app/globals.css', name: 'dead', reason: 'пример' }],
    });

    expect(problems.join('\n')).toContain(
      'запись больше не нужна — public/brand/',
    );
  });
});

describe('ассеты и CSS: CLI', () => {
  it('без сгенерированных файлов подсказывает icons:build', () => {
    const root = makeRoot();
    fs.rmSync(path.join(root, 'src/app/splash.generated.json'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(main([], root)).toBe(1);
      expect(spy.mock.calls.flat().join('\n')).toContain('npm run icons:build');
    } finally {
      spy.mockRestore();
    }
  });

  it('на чистом синтетическом проекте возвращает 0', () => {
    const root = makeRoot();
    write(
      root,
      'scripts/quality/asset-allowlist.json',
      JSON.stringify({
        assets: [{ path: 'public/orphan.png', reason: 'пример' }],
        css: [
          { file: 'src/app/globals.css', name: 'dead', reason: 'пример' },
          { file: 'src/app/globals.css', name: 'self-only', reason: 'пример' },
        ],
      }),
    );
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      expect(main([], root)).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });
});
