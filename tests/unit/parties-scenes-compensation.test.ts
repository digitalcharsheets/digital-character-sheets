import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createPartyScene,
  getPartyScene,
  listPartyScenes,
  updatePartyScene,
  type PartyRecordV1,
} from '@/lib/parties';
import { getPartyScenesDir } from '@/lib/storage';

import { readJson, removeDir, useTempDataDir } from '@tests/support';
import {
  newSceneParty,
  reloadParty,
  scenePath,
} from '@tests/support/party-scenes';

/**
 * Компенсация записи сцены: файл сцены пишется раньше `party.json`. Сбой
 * `updateParty` обязан убрать созданный файл или вернуть прежнюю версию
 * сцены, иначе на диске остаётся ревизия без роста `scenesRev` (или
 * осиротевшая сцена в списке). Сбой инжектится в прод-функцию записи.
 */

const hook = vi.hoisted(() => ({
  mode: 'ok' as 'ok' | 'throw' | 'null',
}));

vi.mock('@/lib/parties/store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/parties/store')>();
  return {
    ...actual,
    updateParty: vi.fn(
      async (...args: Parameters<typeof actual.updateParty>) => {
        if (hook.mode === 'throw') {
          throw new Error('injected party write failure');
        }
        if (hook.mode === 'null') return null;
        return actual.updateParty(...args);
      },
    ),
  };
});

let dataDir: string;
let gmUid: string;
let party: PartyRecordV1;

beforeEach(async () => {
  hook.mode = 'ok';
  dataDir = useTempDataDir();
  ({ gmUid, party } = await newSceneParty());
});

afterEach(() => {
  hook.mode = 'ok';
  removeDir(dataDir);
});

function sceneJsonFiles(partyId: string): string[] {
  const dir = getPartyScenesDir(partyId);
  if (!dir || !fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => name.endsWith('.json'));
}

describe('создание сцены: откат при сбое записи party.json', () => {
  it.each(['throw', 'null'] as const)(
    'убирает созданный файл при сбое (%s)',
    async (mode) => {
      hook.mode = mode;
      if (mode === 'throw') {
        await expect(
          createPartyScene(party, gmUid, { name: 'Сбойная' }),
        ).rejects.toThrow('injected party write failure');
      } else {
        await expect(
          createPartyScene(party, gmUid, { name: 'Сбойная' }),
        ).rejects.toMatchObject({ status: 404 });
      }
      hook.mode = 'ok';

      expect(sceneJsonFiles(party.id)).toEqual([]);
      const record = await reloadParty(party.id);
      expect(record.scenesRev).toBe(party.scenesRev);
      expect(record.sceneOrder ?? []).toEqual([]);
      expect(record.activeSceneId).toBeUndefined();
      const list = await listPartyScenes(record, gmUid);
      expect(list.scenes).toEqual([]);
      expect(list.activeSceneId).toBeNull();
    },
  );
});

describe('правка сцены: откат файла при сбое записи party.json', () => {
  it.each(['throw', 'null'] as const)(
    'возвращает прежнюю версию сцены при сбое (%s)',
    async (mode) => {
      const created = await createPartyScene(party, gmUid, {
        name: 'Мост',
      });
      const before = await getPartyScene(party, gmUid, created.id);
      const rawBefore = fs.readFileSync(
        scenePath(party.id, created.id),
        'utf8',
      );
      const partyBefore = await reloadParty(party.id);

      hook.mode = mode;
      if (mode === 'throw') {
        await expect(
          updatePartyScene(
            partyBefore,
            gmUid,
            created.id,
            { name: 'Новое' },
            1,
          ),
        ).rejects.toThrow('injected party write failure');
      } else {
        await expect(
          updatePartyScene(
            partyBefore,
            gmUid,
            created.id,
            { name: 'Новое' },
            1,
          ),
        ).rejects.toMatchObject({ status: 404 });
      }
      hook.mode = 'ok';

      const after = await getPartyScene(partyBefore, gmUid, created.id);
      expect(after.name).toBe('Мост');
      expect(after.rev).toBe(before.rev);
      expect(after.updatedAt).toBe(before.updatedAt);
      expect(fs.readFileSync(scenePath(party.id, created.id), 'utf8')).toBe(
        rawBefore,
      );
      expect(readJson(scenePath(party.id, created.id))).toMatchObject({
        name: 'Мост',
        rev: 1,
      });
      // scenesRev не вырос: PATCH не считается применённым.
      const partyAfter = await reloadParty(party.id);
      expect(partyAfter.scenesRev).toBe(partyBefore.scenesRev);
    },
  );
});
