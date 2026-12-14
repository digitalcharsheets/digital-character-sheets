import { describe, expect, it } from 'vitest';

import {
  evaluateRawWrites,
  findRawWrites,
} from '../../scripts/quality/check-raw-writes.mjs';

/**
 * ─── LANDMARK: RAW WRITES GATE ─────────────────────────────────────────────
 * Сканер ищет `writeFile`/`rename`/`appendFile` через импорт из fs и сверяет
 * их с allowlist. Здесь проверяются сами правила: именованный импорт,
 * namespace-импорт, отсутствие ложного срабатывания на `readFile` и храповик
 * (новый файл, рост, неиспользуемая запись).
 */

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

  it('не считает чтение и запись из другого модуля', () => {
    const text = `import { writeFile } from './write';\nimport fs from 'node:fs';\nexport function a() { writeFile(); fs.readFileSync('x'); }\n`;
    expect(findRawWrites(text, 'c.ts')).toEqual([]);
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
});
