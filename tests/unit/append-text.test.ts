import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { appendText, readThroughCache } from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';

/**
 * `appendText` — единственная точка `appendFile` в рантайме. Проверяем то,
 * ради чего он существует: дописывание без перезаписи и без temp/rename/.bak,
 * mode только для нового файла, сброс кэша чтения, проброс ошибок и
 * сохранность строк при параллельных вызовах.
 */

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  vi.restoreAllMocks();
  removeDir(dataDir);
});

describe('appendText', () => {
  it('создаёт файл и родителя, дописывает, не оставляя .tmp/.bak', async () => {
    const file = path.join(dataDir, 'nested', 'dir', 'log.jsonl');

    await appendText(file, '{"n":1}\n');
    await appendText(file, '{"n":2}\n');

    expect(fs.readFileSync(file, 'utf8')).toBe('{"n":1}\n{"n":2}\n');
    expect(fs.readdirSync(path.dirname(file))).toEqual(['log.jsonl']);
  });

  it('применяет mode только при создании и не меняет существующий файл', async () => {
    const file = path.join(dataDir, 'secrets.jsonl');

    await appendText(file, 'one\n', { mode: 0o600 });
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    const before = fs.statSync(file);

    // Существующий файл не переоткрывается на запись с новым mode и не
    // перезаписывается: строка добавляется в конец.
    await appendText(file, 'two\n');
    expect(fs.readFileSync(file, 'utf8')).toBe('one\ntwo\n');
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(fs.statSync(file).ino).toBe(before.ino);
  });

  it('пишет utf8 и не превращает журнал в .bak', async () => {
    const file = path.join(dataDir, 'utf8.jsonl');
    await appendText(file, '{"text":"строка — ёж"}\n');
    expect(fs.readFileSync(file, 'utf8')).toBe('{"text":"строка — ёж"}\n');
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
  });

  it('сбрасывает кэш чтения: новая строка видна сразу', async () => {
    const file = path.join(dataDir, 'cached.jsonl');
    await appendText(file, '{"n":1}\n');

    const parse = (raw: string) =>
      raw
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as { n: number });
    expect(await readThroughCache(file, parse)).toEqual([{ n: 1 }]);

    await appendText(file, '{"n":2}\n');
    expect(await readThroughCache(file, parse)).toEqual([{ n: 1 }, { n: 2 }]);
  });

  it('пробрасывает ошибку и всё равно сбрасывает кэш', async () => {
    const file = path.join(dataDir, 'cached-error.jsonl');
    await appendText(file, '{"n":1}\n');
    const parse = (raw: string) => raw.trim();
    expect(await readThroughCache(file, parse)).toBe('{"n":1}');

    // Имитируем сбой после того, как часть строки могла попасть на диск.
    const originalAppend = fsp.appendFile.bind(fsp);
    const appendSpy = vi
      .spyOn(fsp, 'appendFile')
      .mockImplementationOnce((async (
        target: unknown,
        data: unknown,
        ...rest: unknown[]
      ) => {
        await (originalAppend as (...args: unknown[]) => Promise<void>)(
          target,
          data,
          ...rest,
        );
        throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' });
      }) as typeof fsp.appendFile);

    try {
      await expect(appendText(file, '{"n":2}\n')).rejects.toThrow(/EIO/);
    } finally {
      appendSpy.mockRestore();
    }

    // Файл уже содержит строку, но кэш не должен отдавать старый разбор.
    expect(fs.readFileSync(file, 'utf8')).toBe('{"n":1}\n{"n":2}\n');
    expect(await readThroughCache(file, parse)).toBe('{"n":1}\n{"n":2}');
  });

  it('параллельные append не теряют строки', async () => {
    const file = path.join(dataDir, 'concurrent.jsonl');
    const lines = Array.from({ length: 25 }, (_, index) => `{"i":${index}}\n`);

    await Promise.all(lines.map((line) => appendText(file, line)));

    const written = fs
      .readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((line) => (JSON.parse(line) as { i: number }).i)
      .sort((a, b) => a - b);
    expect(written).toEqual(Array.from({ length: 25 }, (_, index) => index));
  });
});
