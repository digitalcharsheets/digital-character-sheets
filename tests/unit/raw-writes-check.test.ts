import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  evaluateRawWrites,
  findRawWrites,
  listSources,
  validateAllowlist,
} from '../../scripts/quality/check-raw-writes.mjs';

/**
 * ─── LANDMARK: RAW WRITES GATE ─────────────────────────────────────────────
 * Сканер ищет сырые записи через импорт из fs (включая `fs.promises.*`,
 * `promises as`, write-`open` с handle и динамический импорт/require) и
 * сверяет их с пустым allowlist. Здесь проверяются сами правила: позитивные
 * шаблоны обхода, отсутствие ложных срабатываний на чтение и не-fs `.write`,
 * область сканирования (`.mjs` в `src`, но не генераторы) и храповик.
 */

const ROOT = path.resolve(__dirname, '../..');

describe('findRawWrites', () => {
  it('находит вызовы через namespace и именованный импорт', () => {
    const namespace = findRawWrites(
      `import fs from 'node:fs/promises';\nexport async function a(f: string) { await fs.writeFile(f, 'x'); }\n`,
      'a.ts',
    );
    expect(namespace.map((call) => call.name)).toEqual(['writeFile']);

    const named = findRawWrites(
      `import { appendFile, readFile, rename } from 'fs/promises';\nexport async function b(f: string) { await appendFile(f, 'x'); await rename(f, f); await readFile(f); }\n`,
      'b.ts',
    );
    expect(named.map((call) => call.name).sort()).toEqual([
      'appendFile',
      'rename',
    ]);
  });

  it('ловит cp/cpSync через namespace и именованный импорт', () => {
    const namespace = findRawWrites(
      `import fs from 'node:fs/promises';\nexport async function a(f: string) { await fs.cp(f, f, { recursive: true }); }\n`,
      'a.ts',
    );
    expect(namespace.map((call) => call.name)).toEqual(['cp']);

    const named = findRawWrites(
      `import { cpSync } from 'node:fs';\nexport function a(f: string) { cpSync(f, f); }\n`,
      'a.ts',
    );
    expect(named.map((call) => call.name)).toEqual(['cpSync']);
  });

  it('ловит fs.promises.* и promises as', () => {
    const viaFs = findRawWrites(
      `import fs from 'node:fs';\nexport async function a(f: string) { await fs.promises.writeFile(f, 'x'); }\n`,
      'a.ts',
    );
    expect(viaFs.map((call) => call.name)).toEqual(['writeFile']);

    const viaAlias = findRawWrites(
      `import { promises as fsp } from 'node:fs';\nexport async function a(f: string) { await fsp.appendFile(f, 'x'); }\n`,
      'a.ts',
    );
    expect(viaAlias.map((call) => call.name)).toEqual(['appendFile']);

    const viaFsPromise = findRawWrites(
      `import fs from 'node:fs';\nexport async function a(f: string) { await fs.promises.open(f, 'a'); }\n`,
      'a.ts',
    );
    expect(viaFsPromise.map((call) => call.name)).toEqual(['open']);
  });

  it('ловит open/openSync только с флагом записи', () => {
    for (const flag of ['w', 'a', 'x', 'wx', 'a+', 'r+']) {
      const calls = findRawWrites(
        `import fs from 'node:fs';\nexport async function a(f: string) { await fs.open(f, '${flag}'); }\n`,
        'a.ts',
      );
      expect(
        calls.map((call) => call.name),
        flag,
      ).toEqual(['open']);
    }
    const sync = findRawWrites(
      `import { openSync } from 'node:fs';\nexport function a(f: string) { return openSync(f, 'wx'); }\n`,
      'a.ts',
    );
    expect(sync.map((call) => call.name)).toEqual(['openSync']);

    // 'r' и отсутствие флага — чтение, не сырая запись.
    const readOnly = findRawWrites(
      `import fs from 'node:fs';\nexport async function a(f: string) { const h = await fs.open(f, 'r'); h.close(); }\nimport fs2 from 'node:fs/promises';\nexport async function b(f: string) { await fs2.open(f); }\n`,
      'a.ts',
    );
    expect(readOnly).toEqual([]);
  });

  it('ловит handle.write/writeFile только на handle от write-open', () => {
    const calls = findRawWrites(
      `import fs from 'node:fs/promises';\nexport async function a(f: string) {\n  const handle = await fs.open(f, 'a');\n  await handle.write('x');\n  await handle.writeFile('y');\n}\n`,
      'a.ts',
    );
    expect(calls.map((call) => call.name)).toEqual([
      'open',
      'handle.write',
      'handle.writeFile',
    ]);

    // Handle от чтения и посторонний `.write` (store, XLSX) не считаются.
    const notRaw = findRawWrites(
      `import fs from 'node:fs';\nexport function a(f: string, store: { write(x: string): void }) {\n  const handle = fs.openSync(f, 'r');\n  store.write('x');\n  XLSX.write('y');\n  handle.read(Buffer.alloc(1), 0, 1, 0);\n}\n`,
      'a.ts',
    );
    expect(notRaw).toEqual([]);
  });

  it('ловит динамический import и require fs-модулей', () => {
    const dynamic = findRawWrites(
      `export async function a() { const m = await import('node:fs/promises'); await m.writeFile('x', 'y'); }\n`,
      'a.ts',
    );
    expect(dynamic.map((call) => call.name)).toEqual(['import']);

    const required = findRawWrites(
      `export function a() { const m = require('fs'); m.writeFileSync('x', 'y'); }\n`,
      'a.ts',
    );
    expect(required.map((call) => call.name)).toEqual(['require']);

    // Динамический импорт своего модуля — не сырая запись.
    const local = findRawWrites(
      `export async function a() { const m = await import('./write'); const r = require('./write'); return [m, r]; }\n`,
      'a.ts',
    );
    expect(local).toEqual([]);
  });

  it('сообщает каноническое имя при alias и не считает чтение/другой модуль', () => {
    const aliased = findRawWrites(
      `import { appendFile as add, writeFile } from 'fs/promises';\nexport async function a(f: string) { await add(f, 'x'); await writeFile(f, 'y'); }\n`,
      'a.ts',
    );
    expect(aliased.map((call) => call.name).sort()).toEqual([
      'appendFile',
      'writeFile',
    ]);

    const text = `import { writeFile } from './write';\nimport fs from 'node:fs';\nexport function a() { writeFile(); fs.readFileSync('x'); }\n`;
    expect(findRawWrites(text, 'c.ts')).toEqual([]);
  });

  it('сканирует .mjs/.js в src, но не тесты и не генераторы плагинов', () => {
    const files: string[] = listSources().map((file: string) =>
      path.relative(ROOT, file).split(path.sep).join('/'),
    );
    expect(files).toContain('src/games/plugin-api.constants.mjs');
    expect(files).toContain('src/lib/excel-export.worker.js');
    expect(files.some((file) => /\.(test|spec)\./.test(file))).toBe(false);
    expect(files.some((file) => file.startsWith('tests/'))).toBe(false);

    // Генераторы данных плагинов существуют, но в область гейта не входят:
    // это сборочный тулинг, как scripts/**. Имена плагинов не перечисляем,
    // чтобы host-тест не зависел от конкретной редакции.
    const generators = fs
      .readdirSync(path.join(ROOT, 'src/games'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `src/games/${entry.name}/scripts/generate.mjs`)
      .filter((relative) => fs.existsSync(path.join(ROOT, relative)));
    expect(generators.length).toBeGreaterThan(0);
    for (const generator of generators) expect(files).not.toContain(generator);
    expect(
      files.some((file) => /^src\/games\/[^/]+\/scripts\//.test(file)),
    ).toBe(false);

    const calls = findRawWrites(
      `import fs from 'node:fs';\nfs.writeFileSync('x', 'y');\n`,
      'src/games/sample/scripts/generate.mjs',
    );
    expect(calls.map((call) => call.name)).toEqual(['writeFileSync']);
  });
});

describe('validateAllowlist', () => {
  it('пустой allowlist валиден и не даёт проблем', () => {
    expect(validateAllowlist([])).toEqual([]);
    expect(evaluateRawWrites({ writes: [], entries: [] }).problems).toEqual([]);
  });

  it('требует file, положительный calls, reason, removeBy и уникальность', () => {
    const errors = validateAllowlist([
      { file: 'src/a.ts', calls: 0, reason: '', removeBy: '' },
      { file: 'src/a.ts', calls: 1, reason: 'x', removeBy: 'y' },
    ]);
    expect(errors.length).toBeGreaterThanOrEqual(4);
    expect(errors.join('\n')).toContain('calls');
    expect(errors.join('\n')).toContain('reason');
    expect(errors.join('\n')).toContain('removeBy');
    expect(errors.join('\n')).toContain('продублирована');
  });
});

describe('evaluateRawWrites', () => {
  it('падает на новом файле и на росте сверх потолка', () => {
    const result = evaluateRawWrites({
      writes: [
        { file: 'src/a.ts', calls: [{ name: 'writeFile', line: 1 }] },
        {
          file: 'src/b.ts',
          calls: [
            { name: 'writeFile', line: 2 },
            { name: 'rename', line: 3 },
          ],
        },
      ],
      entries: [{ file: 'src/b.ts', calls: 1, reason: 'x', removeBy: 'y' }],
    });
    expect(result.problems).toEqual(
      expect.arrayContaining([
        expect.stringContaining('src/a.ts'),
        expect.stringContaining('src/b.ts'),
      ]),
    );
  });

  it('падает на неиспользуемой записи allowlist', () => {
    const result = evaluateRawWrites({
      writes: [],
      entries: [{ file: 'src/gone.ts', calls: 1, reason: 'x', removeBy: 'y' }],
    });
    expect(result.problems).toEqual([expect.stringContaining('src/gone.ts')]);
  });

  it('при пустом allowlist указывает на хелперы storage', () => {
    const result = evaluateRawWrites({
      writes: [
        {
          file: 'src/x.ts',
          calls: [
            { name: 'cp', line: 5 },
            { name: 'open', line: 9 },
          ],
        },
      ],
      entries: [],
    });
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toContain('writeSecretFile');
    expect(result.problems[0]).toContain('movePath');
    expect(result.problems[0]).toContain('cp:5');
  });
});

describe('allowlist в репозитории', () => {
  it('пуст: entries: []', () => {
    const file = path.join(ROOT, 'scripts/quality/raw-write-allowlist.json');
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      entries?: unknown;
    };
    expect(parsed.entries).toEqual([]);
  });
});
