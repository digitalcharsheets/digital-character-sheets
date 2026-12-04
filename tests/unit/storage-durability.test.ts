import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { listGameModules } from '@/games/registry';
import { getCharactersDir, getDataDir, getUserFile } from '@/lib/data-dir';
import { writeJsonAtomic } from '@/lib/fs-atomic';
import { getAccountUsage } from '@/lib/quotas';
import {
  deleteCharacterFromServer,
  getCharacterFromServer,
  getCharactersFromServer,
  saveCharacterToServer,
  updateCharacterOnServer,
} from '@/lib/server-storage';
import { writeStoredUser } from '@/lib/user-schema';

import {
  makeCharacter,
  readJson,
  removeDir,
  useTempDataDir,
} from '@tests/support';
import { loginAs } from '@tests/support/api-auth';

/**
 * Долговечность записи: `.bak` предыдущей версии, fsync каталога как best
 * effort, карантин битого листа и учёт копии в квоте.
 */

const uid = '4f1c9a52-5b4e-4d3a-9f6e-1c2b3a4d5e6f';
// Редакция — первая установленная: сценарий про хранилище, не про игру.
const pluginId = listGameModules()[0].id;
let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  vi.restoreAllMocks();
  removeDir(dataDir);
});

function sheetPath(id: string): string {
  return path.join(getCharactersDir(uid), `${id}.json`);
}

describe('writeJsonAtomic: .bak', () => {
  it('новый файл копии не получает, перезапись — получает предыдущую версию', async () => {
    const file = path.join(dataDir, 'sample.json');

    await writeJsonAtomic(file, { value: 1 }, { backup: true });
    expect(fs.existsSync(`${file}.bak`)).toBe(false);

    await writeJsonAtomic(file, { value: 2 }, { backup: true });
    expect(readJson(`${file}.bak`)).toEqual({ value: 1 });
    expect(readJson(file)).toEqual({ value: 2 });

    // Одна копия: следующая запись заменяет её, а не плодит вторую.
    await writeJsonAtomic(file, { value: 3 }, { backup: true });
    expect(readJson(`${file}.bak`)).toEqual({ value: 2 });
    expect(
      fs.readdirSync(dataDir).filter((name) => name.endsWith('.bak')),
    ).toHaveLength(1);
  });
});

describe('лист: .bak, квота и удаление', () => {
  it('хранит предыдущую версию, учитывает её в байтах, но не в числе листов', async () => {
    await saveCharacterToServer(
      uid,
      makeCharacter(pluginId, { id: 'char-bak' }),
    );
    await updateCharacterOnServer(uid, 'char-bak', { name: 'After' });

    const file = sheetPath('char-bak');
    expect(readJson(file).name).toBe('After');
    expect(readJson(file).rev).toBe(2);
    expect(readJson(`${file}.bak`).name).toBe('Test Character');
    expect(readJson(`${file}.bak`).rev).toBe(1);

    const usage = await getAccountUsage(uid);
    expect(usage.sheets).toBe(1);
    expect(usage.bytes).toBeGreaterThanOrEqual(
      fs.statSync(file).size + fs.statSync(`${file}.bak`).size,
    );

    // Вторая запись заменяет копию: это предыдущая версия, а не история.
    await updateCharacterOnServer(uid, 'char-bak', { name: 'Later' });
    expect(readJson(`${file}.bak`).name).toBe('After');

    expect(await deleteCharacterFromServer(uid, 'char-bak')).toBe(true);
    expect(fs.existsSync(file)).toBe(false);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
  });
});

describe('профиль: .bak', () => {
  it('перезапись профиля оставляет предыдущую версию', async () => {
    const { uid: userUid } = await loginAs('profile-backup');
    const userFile = getUserFile(userUid);
    const before = readJson(userFile);

    await writeStoredUser(userUid, { ...before, displayName: 'Новое имя' });

    expect(readJson(userFile).displayName).toBe('Новое имя');
    expect(readJson(`${userFile}.bak`).displayName).toBe(before.displayName);
  });
});

describe('fsync каталога', () => {
  it('неподдерживаемый fsync каталога не отменяет уже состоявшуюся запись', async () => {
    await saveCharacterToServer(
      uid,
      makeCharacter(pluginId, { id: 'char-sync' }),
    );
    const dir = path.dirname(sheetPath('char-sync'));
    const originalOpen = fsp.open.bind(fsp) as typeof fsp.open;
    const openSpy = vi.spyOn(fsp, 'open').mockImplementation((async (
      target: unknown,
      ...rest: unknown[]
    ) => {
      if (target === dir) {
        throw Object.assign(new Error('EINVAL: invalid argument'), {
          code: 'EINVAL',
        });
      }
      return (originalOpen as (...args: unknown[]) => unknown)(target, ...rest);
    }) as typeof fsp.open);

    try {
      await updateCharacterOnServer(uid, 'char-sync', { name: 'After fsync' });
    } finally {
      openSpy.mockRestore();
    }

    expect(readJson(sheetPath('char-sync')).name).toBe('After fsync');
  });
});

describe('карантин битого листа', () => {
  it('копирует файл один раз, не теряет остальные листы и пишет отчёт', async () => {
    await saveCharacterToServer(
      uid,
      makeCharacter(pluginId, { id: 'healthy' }),
    );
    const broken = sheetPath('broken');
    fs.writeFileSync(broken, '{"id": "broken", ', 'utf8');

    const list = await getCharactersFromServer(uid);
    expect(list.map((item) => item.id)).toEqual(['healthy']);

    const quarantineDir = path.join(getDataDir(), '.quarantine', uid);
    const copies = () =>
      fs
        .readdirSync(quarantineDir)
        .filter((name) => name.startsWith('broken-'));
    expect(copies()).toHaveLength(1);

    const reportFile = path.join(getDataDir(), '.quarantine', 'report.jsonl');
    const lines = () => fs.readFileSync(reportFile, 'utf8').trim().split('\n');
    expect(lines()).toHaveLength(1);
    expect(JSON.parse(lines()[0])).toMatchObject({
      uid,
      id: 'broken',
      reason: expect.any(String),
      file: path.join('users', uid, 'characters', 'broken.json'),
    });

    // Повторное чтение того же файла не плодит копии и строки отчёта.
    expect(await getCharacterFromServer(uid, 'broken')).toBeNull();
    expect(await getCharacterFromServer(uid, 'broken')).toBeNull();
    expect(copies()).toHaveLength(1);
    expect(lines()).toHaveLength(1);

    // Оригинал остаётся на месте: карантин копирует, а не перемещает.
    expect(fs.existsSync(broken)).toBe(true);
  });
});
