import fs from 'fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  getShareForCharacter,
  issueShareToken,
  resolveShareToken,
  saveCharacterToServer,
} from '@/lib/characters';
import { newUid } from '@/lib/ids';
import { getSharesFile } from '@/lib/storage';

import {
  createUserFolder,
  makeCharacter,
  pluginIds,
  removeDir,
  useTempDataDir,
} from '@tests/support';

/**
 * Версия `shares.json`: реестр гостевых ссылок остаётся формата v1, а файл
 * без номера версии или с чужим номером не читается (fail closed), чтобы
 * будущий формат не был принят за текущий.
 */

const CHARACTER_ID = 'char-1';
const NOW = Date.parse('2026-05-12T18:00:00.000Z');
/** Первый установленный плагин; тест не выбирает конкретную редакцию. */
const SYSTEM = pluginIds()[0];

let dataDir: string;
let uid: string;

interface SharesFileShape {
  version?: unknown;
  shares: Record<string, Record<string, unknown>>;
}

function readSharesFile(): SharesFileShape {
  return JSON.parse(
    fs.readFileSync(getSharesFile(), 'utf8'),
  ) as SharesFileShape;
}

beforeEach(async () => {
  dataDir = useTempDataDir();
  uid = newUid();
  await createUserFolder(uid, 'share-version-user', 'Share Version');
  await saveCharacterToServer(uid, makeCharacter(SYSTEM, { id: CHARACTER_ID }));
});

afterEach(() => {
  removeDir(dataDir);
});

describe('версия shares.json', () => {
  it('пишет version: 1 и не читает файл без версии или с чужой версией', async () => {
    const { token } = await issueShareToken(uid, CHARACTER_ID, { nowMs: NOW });
    expect(readSharesFile().version).toBe(1);
    expect(await resolveShareToken(token, { nowMs: NOW })).toMatchObject({
      uid,
      characterId: CHARACTER_ID,
    });

    const file = readSharesFile();
    for (const version of [undefined, 0, 2, '1']) {
      const raw: SharesFileShape = { ...file };
      if (version === undefined) delete raw.version;
      else raw.version = version;
      fs.writeFileSync(getSharesFile(), JSON.stringify(raw, null, 2));

      expect(await resolveShareToken(token, { nowMs: NOW })).toBeNull();
      expect(
        await getShareForCharacter(uid, CHARACTER_ID, { nowMs: NOW }),
      ).toBeNull();
    }

    // Следующая выдача снова пишет файл текущей версии, а не падает на чужой.
    const recovered = await issueShareToken(uid, CHARACTER_ID, {
      nowMs: NOW + 1,
    });
    expect(readSharesFile().version).toBe(1);
    expect(
      await resolveShareToken(recovered.token, { nowMs: NOW + 1 }),
    ).toMatchObject({ uid, characterId: CHARACTER_ID });
  });
});
