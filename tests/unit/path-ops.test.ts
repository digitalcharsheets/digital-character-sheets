import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { copyPath, movePath, readThroughCache } from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';

/**
 * `movePath`/`copyPath` — общий EXDEV-безопасный примитив для корзины, очередей
 * почты и карантина. Проверяем: rename и рекурсивную копию, инъекцию EXDEV
 * (файл и каталог), сброс read-cache, проброс EEXIST/ENOTEMPTY, сохранность
 * источника при сбое и запрет перезаписи без `force`.
 */

let dataDir: string;

const exdev = () =>
  Object.assign(new Error('EXDEV: cross-device link not permitted'), {
    code: 'EXDEV',
  });

const errno = (code: string, message: string) =>
  Object.assign(new Error(message), { code });

const parseJson = (raw: string) => JSON.parse(raw) as Record<string, unknown>;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  vi.restoreAllMocks();
  removeDir(dataDir);
});

function writeFile(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

/** Выполнить действие с `rename`, падающим `EXDEV` (ветка фолбэка). */
async function withExdevRename<T>(run: () => Promise<T>): Promise<T> {
  const renameSpy = vi.spyOn(fsp, 'rename').mockRejectedValue(exdev());
  try {
    return await run();
  } finally {
    renameSpy.mockRestore();
  }
}

describe('movePath: rename', () => {
  it('переносит файл, создаёт родителя назначения и сбрасывает кэш источника', async () => {
    const source = path.join(dataDir, 'users', 'u1', 'sheet.json');
    const destination = path.join(dataDir, 'archive', 'sheet.json');
    writeFile(source, '{"rev":1}');
    expect(await readThroughCache(source, parseJson)).toEqual({ rev: 1 });

    await movePath(source, destination);

    expect(fs.existsSync(source)).toBe(false);
    expect(fs.readFileSync(destination, 'utf8')).toBe('{"rev":1}');
    expect(await readThroughCache(source, parseJson)).toBeNull();
    expect(await readThroughCache(destination, parseJson)).toEqual({ rev: 1 });
    // Никаких .bak/.tmp от перемещения.
    expect(fs.readdirSync(path.dirname(destination))).toEqual(['sheet.json']);
  });

  it('переносит каталог рекурсивно', async () => {
    const source = path.join(dataDir, 'parties', 'p_1');
    const destination = path.join(dataDir, '.trash', 'parties', 'p_1-ts');
    writeFile(path.join(source, 'party.json'), '{"id":"p_1"}');
    writeFile(path.join(source, 'scenes', 's1.json'), '{"id":"s1"}');

    await movePath(source, destination);

    expect(fs.existsSync(source)).toBe(false);
    expect(fs.readFileSync(path.join(destination, 'party.json'), 'utf8')).toBe(
      '{"id":"p_1"}',
    );
    expect(
      fs.readFileSync(path.join(destination, 'scenes', 's1.json'), 'utf8'),
    ).toBe('{"id":"s1"}');
  });

  it('пробрасывает EEXIST/ENOTEMPTY от rename и не копирует', async () => {
    const source = path.join(dataDir, 'src');
    const destination = path.join(dataDir, 'dst');
    writeFile(path.join(source, 'a.txt'), 'a');
    writeFile(path.join(destination, 'b.txt'), 'b');

    for (const code of ['EEXIST', 'ENOTEMPTY']) {
      let copyCalls = 0;
      const renameSpy = vi
        .spyOn(fsp, 'rename')
        .mockRejectedValueOnce(errno(code, `${code}: exists`));
      const copySpy = vi.spyOn(fsp, 'cp').mockImplementation(async () => {
        copyCalls += 1;
      });
      try {
        await expect(movePath(source, destination)).rejects.toMatchObject({
          code,
        });
      } finally {
        renameSpy.mockRestore();
        copySpy.mockRestore();
      }
      expect(copyCalls).toBe(0);
      expect(fs.readFileSync(path.join(source, 'a.txt'), 'utf8')).toBe('a');
      expect(fs.readFileSync(path.join(destination, 'b.txt'), 'utf8')).toBe(
        'b',
      );
    }
  });
});

describe('movePath: EXDEV-фолбэк', () => {
  it('файл: копирует и удаляет источник, кэш сброшен', async () => {
    const source = path.join(dataDir, 'mail', 'outbox', 'job.json');
    const destination = path.join(dataDir, 'mail', 'sending', 'job.json');
    writeFile(source, '{"id":"job"}');
    expect(await readThroughCache(source, parseJson)).toEqual({ id: 'job' });

    await withExdevRename(() => movePath(source, destination));

    expect(fs.existsSync(source)).toBe(false);
    expect(fs.readFileSync(destination, 'utf8')).toBe('{"id":"job"}');
    expect(await readThroughCache(source, parseJson)).toBeNull();
    expect(await readThroughCache(destination, parseJson)).toEqual({
      id: 'job',
    });
    expect(fs.readdirSync(path.dirname(destination))).toEqual(['job.json']);
  });

  it('файл: как rename, заменяет существующее назначение и сбрасывает его кэш', async () => {
    const source = path.join(dataDir, 'from.json');
    const destination = path.join(dataDir, 'to.json');
    // Одинаковая длина: без сброса кэша подпись (inode:mtime:size) на грубой
    // ФС могла бы совпасть и отдать старое значение.
    writeFile(source, '{"v":1}');
    writeFile(destination, '{"v":0}');
    expect(await readThroughCache(destination, parseJson)).toEqual({ v: 0 });

    await withExdevRename(() => movePath(source, destination));

    expect(fs.existsSync(source)).toBe(false);
    expect(fs.readFileSync(destination, 'utf8')).toBe('{"v":1}');
    expect(await readThroughCache(destination, parseJson)).toEqual({ v: 1 });
    expect(fs.readdirSync(dataDir)).toEqual(['to.json']);
  });

  it('каталог: рекурсивная копия, источник удалён, .tmp/.bak нет', async () => {
    const source = path.join(dataDir, 'parties', 'p_2');
    const destination = path.join(dataDir, '.trash', 'parties', 'p_2-ts');
    writeFile(path.join(source, 'party.json'), '{"id":"p_2"}');
    writeFile(path.join(source, 'docs', 'notes.json'), '{"text":"n"}');

    await withExdevRename(() => movePath(source, destination));

    expect(fs.existsSync(source)).toBe(false);
    expect(fs.readFileSync(path.join(destination, 'party.json'), 'utf8')).toBe(
      '{"id":"p_2"}',
    );
    expect(
      fs.readFileSync(path.join(destination, 'docs', 'notes.json'), 'utf8'),
    ).toBe('{"text":"n"}');
    const names = fs.readdirSync(destination);
    expect(names.some((n) => n.endsWith('.tmp') || n.endsWith('.bak'))).toBe(
      false,
    );
  });

  it('каталог: существующее назначение при EXDEV даёт EEXIST, обе тени целы', async () => {
    const source = path.join(dataDir, 'p_src');
    const destination = path.join(dataDir, 'p_dst');
    writeFile(path.join(source, 'party.json'), '{"id":"new"}');
    writeFile(path.join(destination, 'party.json'), '{"id":"old"}');

    await withExdevRename(() =>
      expect(movePath(source, destination)).rejects.toMatchObject({
        code: 'EEXIST',
      }),
    );

    // Ни слияния, ни потери: источник и существующая тень нетронуты.
    expect(fs.readFileSync(path.join(source, 'party.json'), 'utf8')).toBe(
      '{"id":"new"}',
    );
    expect(fs.readFileSync(path.join(destination, 'party.json'), 'utf8')).toBe(
      '{"id":"old"}',
    );
  });

  it('ошибка копирования не теряет источник', async () => {
    const source = path.join(dataDir, 'src-dir');
    const destination = path.join(dataDir, 'dst-dir');
    writeFile(path.join(source, 'a.txt'), 'a');

    const copySpy = vi
      .spyOn(fsp, 'cp')
      .mockRejectedValue(errno('EIO', 'EIO: i/o error'));
    try {
      await withExdevRename(() =>
        expect(movePath(source, destination)).rejects.toThrow(/EIO/),
      );
    } finally {
      copySpy.mockRestore();
    }

    expect(fs.readFileSync(path.join(source, 'a.txt'), 'utf8')).toBe('a');
    expect(fs.existsSync(destination)).toBe(false);
  });
});

describe('copyPath', () => {
  it('копирует файл, не трогая источник, и сбрасывает кэш назначения', async () => {
    const source = path.join(dataDir, 'quarantine-src', 'broken.json');
    const destination = path.join(
      dataDir,
      'quarantine',
      'u1',
      'broken-ts.json',
    );
    writeFile(source, '{"broken":');
    expect(await readThroughCache(source, (raw) => raw)).toBe('{"broken":');

    await copyPath(source, destination);

    expect(fs.readFileSync(source, 'utf8')).toBe('{"broken":');
    expect(fs.readFileSync(destination, 'utf8')).toBe('{"broken":');
    expect(await readThroughCache(destination, (raw) => raw)).toBe(
      '{"broken":',
    );
    expect(fs.readdirSync(path.dirname(destination))).toEqual([
      'broken-ts.json',
    ]);
  });

  it('копирует каталог рекурсивно и оставляет источник', async () => {
    const source = path.join(dataDir, 'src-dir');
    const destination = path.join(dataDir, 'nested', 'dst-dir');
    writeFile(path.join(source, 'a.json'), '{"a":1}');
    writeFile(path.join(source, 'sub', 'b.json'), '{"b":2}');

    await copyPath(source, destination);

    expect(fs.readFileSync(path.join(source, 'a.json'), 'utf8')).toBe(
      '{"a":1}',
    );
    expect(fs.readFileSync(path.join(destination, 'a.json'), 'utf8')).toBe(
      '{"a":1}',
    );
    expect(
      fs.readFileSync(path.join(destination, 'sub', 'b.json'), 'utf8'),
    ).toBe('{"b":2}');
  });

  it('без force не перезаписывает существующее назначение (файл и каталог)', async () => {
    const fileSource = path.join(dataDir, 'new.json');
    const fileDest = path.join(dataDir, 'existing.json');
    writeFile(fileSource, '{"new":true}');
    writeFile(fileDest, '{"old":true}');

    await expect(copyPath(fileSource, fileDest)).rejects.toMatchObject({
      code: 'EEXIST',
    });
    expect(fs.readFileSync(fileDest, 'utf8')).toBe('{"old":true}');

    const dirSource = path.join(dataDir, 'dir-src');
    const dirDest = path.join(dataDir, 'dir-dst');
    writeFile(path.join(dirSource, 'a.txt'), 'new');
    writeFile(path.join(dirDest, 'a.txt'), 'old');
    await expect(copyPath(dirSource, dirDest)).rejects.toMatchObject({
      code: 'EEXIST',
    });
    expect(fs.readFileSync(path.join(dirDest, 'a.txt'), 'utf8')).toBe('old');
  });

  it('force: true разрешает перезапись', async () => {
    const source = path.join(dataDir, 'src.json');
    const destination = path.join(dataDir, 'dst.json');
    writeFile(source, '{"v":2}');
    writeFile(destination, '{"v":1}');

    await copyPath(source, destination, { force: true });

    expect(fs.readFileSync(destination, 'utf8')).toBe('{"v":2}');
    expect(fs.readFileSync(source, 'utf8')).toBe('{"v":2}');
  });
});
