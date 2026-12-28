import fs from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createChapter,
  createLocation,
  listPartyScenes,
  listPlayerVisibleScenes,
  updatePartyScene,
} from '@/lib/parties';
import { clearReadCache, getPartyFile } from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';
import {
  createScene,
  makeShape,
  makeToken,
  newSceneParty,
  reloadParty,
  scenePath,
} from '@tests/support/party-scenes';

/**
 * Кэш сводок сцен: повторный список не читает полные сцены, внешняя правка
 * сцены/стола видна на следующем чтении, а игрок получает только счётчик
 * фигур и не видит скрытые сцены/токены даже числом.
 */
let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  clearReadCache();
});

afterEach(() => {
  vi.restoreAllMocks();
  clearReadCache();
  removeDir(dataDir);
});

describe('кэш сводок сцен', () => {
  it('повторный список не перечитывает сцены после сброса кэша чтения', async () => {
    const { gmUid, party } = await newSceneParty();
    const created = await createScene(party, gmUid, 'Мост');
    expect((await listPartyScenes(party, gmUid)).scenes[0]?.name).toBe('Мост');

    // Кэш чтения сброшен: если бы список шёл через полные сцены, он бы
    // прочитал файл сцены заново. Сводка должна ответить из своего кэша.
    clearReadCache();
    const readSpy = vi.spyOn(fs, 'readFile');
    const list = await listPartyScenes(party, gmUid);
    expect(list.scenes[0]?.name).toBe('Мост');
    const sceneFile = scenePath(party.id, created.scene.id);
    const sceneReads = readSpy.mock.calls.filter(
      ([file]) => String(file) === sceneFile,
    );
    expect(sceneReads).toHaveLength(0);
  });

  it('внешняя правка сцены видна на следующем чтении, включая счётчики', async () => {
    const { gmUid, party } = await newSceneParty();
    const created = await createScene(party, gmUid, 'Старое имя');
    await listPartyScenes(party, gmUid);

    const file = scenePath(party.id, created.scene.id);
    const stored = JSON.parse(await fs.readFile(file, 'utf8')) as Record<
      string,
      unknown
    >;
    stored.name = 'Внешняя правка';
    stored.primitives = [makeShape('sp_0123456789')];
    stored.tokens = [
      makeToken('tk_AAAAAAAAAA', { visible: true }),
      makeToken('tk_BBBBBBBBBB', { visible: false }),
    ];
    await fs.writeFile(file, JSON.stringify(stored), 'utf8');
    const future = new Date(Date.now() + 5_000);
    await fs.utimes(file, future, future);

    const list = await listPartyScenes(party, gmUid);
    expect(list.scenes[0]).toMatchObject({
      name: 'Внешняя правка',
      primitiveCount: 1,
      tokenCount: 2,
      visibleTokenCount: 1,
    });
  });

  it('внешняя правка party.json видна в главах и локациях списка', async () => {
    const { gmUid, party } = await newSceneParty();
    const chapter = await createChapter(party, gmUid, { name: 'Глава' });
    const current = await reloadParty(party.id);
    await createLocation(current, gmUid, {
      chapterId: chapter.chapter.id,
      name: 'Локация',
    });
    expect((await listPartyScenes(party, gmUid)).chapters[0]?.name).toBe(
      'Глава',
    );

    const file = getPartyFile(party.id)!;
    const stored = JSON.parse(await fs.readFile(file, 'utf8')) as {
      chapters: Array<{ name: string }>;
      locations: Array<{ name: string }>;
    };
    stored.chapters[0].name = 'Внешняя глава';
    stored.locations[0].name = 'Внешняя локация';
    await fs.writeFile(file, JSON.stringify(stored), 'utf8');
    const future = new Date(Date.now() + 5_000);
    await fs.utimes(file, future, future);

    const list = await listPartyScenes(party, gmUid);
    expect(list.chapters[0]?.name).toBe('Внешняя глава');
    expect(list.locations[0]?.name).toBe('Внешняя локация');
  });

  it('игрок не видит скрытые сцены и скрытые токены даже после прогрева кэша', async () => {
    const { gmUid, party } = await newSceneParty();
    const visible = await createScene(party, gmUid, 'Открытая');
    const hidden = await createScene(
      await reloadParty(party.id),
      gmUid,
      'Скрытая',
    );
    const fresh = await reloadParty(party.id);
    const saved = await updatePartyScene(
      fresh,
      gmUid,
      visible.scene.id,
      {
        visibleToPlayers: true,
        primitives: [makeShape('sp_0123456789')],
        tokens: [
          makeToken('tk_AAAAAAAAAA', { visible: true }),
          makeToken('tk_BBBBBBBBBB', { visible: false }),
        ],
      },
      visible.scene.rev,
    );
    expect(saved.visibleToPlayers).toBe(true);

    const after = await reloadParty(party.id);
    const player = await listPlayerVisibleScenes(after);
    expect(player.scenes.map((scene) => scene.id)).toEqual([visible.scene.id]);
    expect(player.scenes[0]).toMatchObject({ primitiveCount: 1 });
    expect(player.scenes[0]).not.toHaveProperty('tokenCount');
    expect(player.scenes[0]).not.toHaveProperty('visibleTokenCount');
    expect(player.activeSceneId).not.toBe(hidden.scene.id);

    // Публикация скрытой сцены внешней правкой видна на следующем чтении.
    const file = scenePath(party.id, hidden.scene.id);
    const stored = JSON.parse(await fs.readFile(file, 'utf8')) as Record<
      string,
      unknown
    >;
    stored.visibleToPlayers = true;
    await fs.writeFile(file, JSON.stringify(stored), 'utf8');
    const future = new Date(Date.now() + 5_000);
    await fs.utimes(file, future, future);

    const revealed = await listPlayerVisibleScenes(after);
    expect(revealed.scenes.map((scene) => scene.id).sort()).toEqual(
      [visible.scene.id, hidden.scene.id].sort(),
    );
  });
});
