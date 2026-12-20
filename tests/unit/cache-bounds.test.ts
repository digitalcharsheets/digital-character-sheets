/**
 * Потолки кэшей: кэш чтения и кэш списка листов вытесняют давно не читанное,
 * а TTL заставляет перечитать файл. Память процесса не растёт с числом
 * аккаунтов и файлов.
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { listGameModules } from '@/games/registry';
import {
  getCharactersFromServer,
  saveCharacterToServer,
} from '@/lib/characters';
import { newUid } from '@/lib/ids';
import {
  clearReadCache,
  getCharactersDir,
  readJsonThroughCache,
} from '@/lib/storage';

import { makeCharacter, removeDir, useTempDataDir } from '@tests/support';

// Кэш чтения держит 512 записей, кэш списка — 64 пользователя: значения
// продублированы здесь сознательно, тест фиксирует потолок, а не константу.
const READ_CACHE_MAX = 512;
const LIST_CACHE_MAX = 64;
const pluginId = listGameModules()[0].id;

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  clearReadCache();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  clearReadCache();
  removeDir(dataDir);
});

describe('кэш чтения', () => {
  it('вытесняет давно не читанную запись и перечитывает файл', async () => {
    const dir = path.join(dataDir, 'many');
    fs.mkdirSync(dir, { recursive: true });
    const root = path.join(dir, 'c.json');
    await fsp.writeFile(root, JSON.stringify({ value: 0 }), 'utf8');
    for (let index = 1; index <= READ_CACHE_MAX; index += 1) {
      await fsp.writeFile(
        path.join(dir, `c${index}.json`),
        JSON.stringify({ value: index }),
        'utf8',
      );
    }

    await readJsonThroughCache(root);
    for (let index = 1; index <= READ_CACHE_MAX; index += 1) {
      await readJsonThroughCache(path.join(dir, `c${index}.json`));
    }

    // Первая запись вытеснена кэшем: чтение снова идёт на диск.
    const readSpy = vi.spyOn(fsp, 'readFile');
    const value = await readJsonThroughCache<{ value: number }>(root);
    expect(value?.value).toBe(0);
    expect(readSpy).toHaveBeenCalled();
  });

  it('TTL заставляет перечитать файл, даже если подпись не изменилась', async () => {
    const file = path.join(dataDir, 'ttl.json');
    await fsp.writeFile(file, JSON.stringify({ value: 1 }), 'utf8');

    await readJsonThroughCache(file);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 6 * 60_000);
    const readSpy = vi.spyOn(fsp, 'readFile');
    await readJsonThroughCache(file);
    expect(readSpy).toHaveBeenCalled();
  });
});

describe('кэш списка листов', () => {
  it('вытесняет давно не читанного пользователя', async () => {
    const uids: string[] = [];
    for (let index = 0; index < LIST_CACHE_MAX + 1; index += 1) {
      const uid = newUid();
      uids.push(uid);
      await saveCharacterToServer(
        uid,
        makeCharacter(pluginId, { id: `sheet-${index}` }),
      );
      await getCharactersFromServer(uid);
    }

    // Первый пользователь вышел из 64-записного кэша: список снова читается
    // с диска (readdir по его каталогу).
    const readdirSpy = vi.spyOn(fsp, 'readdir');
    const list = await getCharactersFromServer(uids[0]);
    expect(list).toHaveLength(1);
    expect(readdirSpy).toHaveBeenCalled();
  });

  it('видит правку файла на месте, не дожидаясь TTL', async () => {
    const uid = newUid();
    await saveCharacterToServer(
      uid,
      makeCharacter(pluginId, { id: 'in-place', name: 'Old Name' }),
    );
    const charsDir = getCharactersDir(uid);
    const file = path.join(charsDir, 'in-place.json');
    expect((await getCharactersFromServer(uid))[0]?.name).toBe('Old Name');
    const dirMtimeBefore = (await fsp.stat(charsDir)).mtimeMs;

    // Запись на месте (без rename): mtime каталога не меняется, размер тот
    // же, сдвигаем только mtime файла. Старая подпись каталога этого не
    // видела и отдавала список из кэша до истечения TTL.
    const raw = await fsp.readFile(file, 'utf8');
    const next = raw.replace('Old Name', 'New Name');
    expect(next).not.toBe(raw);
    await fsp.writeFile(file, next, 'utf8');
    const future = new Date(Date.now() + 5_000);
    await fsp.utimes(file, future, future);
    expect((await fsp.stat(charsDir)).mtimeMs).toBe(dirMtimeBefore);

    expect((await getCharactersFromServer(uid))[0]?.name).toBe('New Name');
  });
});
