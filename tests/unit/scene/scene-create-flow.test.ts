// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CreateSceneContext } from '@/components/parties/use-scene-library';
import { useSceneSceneActions } from '@/components/parties/use-scene-scene-actions';
import type { SceneCreateRequest } from '@/components/scene/scene-template-picker';
import {
  addUserTemplate,
  userTemplateFromScene,
  type SceneRecord,
} from '@/lib/scene';

import {
  ACTION_PARTY,
  actionList,
  createActionServer,
  CREATED_SCENE_ID,
  createLibraryStub,
  expectDestructiveToast,
  expectFailedCreationCleanup,
  expectSceneOpenedAfterPlacementFailure,
  installActionFetch,
  SCENES_URL,
  type ActionServer,
  type LocationSeed,
} from '@tests/support/scene-actions-harness';
import {
  G5_IDS,
  G5_TOKENS,
  g5LayersScene,
} from '@tests/support/scene-g5-fixtures';
import { languageWrapper, toastMock } from '@tests/support/scene-ui-test';

vi.mock(
  '@/hooks/use-toast',
  async () => (await import('@tests/support/scene-ui-test')).toastModuleMock,
);

/**
 * Создание сцены из шаблона (G5.3), сценарий контроллера: `POST` с
 * настройками → `PATCH` содержимого с `If-Match` → размещение в главе/локации
 * → открытие редактора. Проверяются новый `texture` в POST, наследование
 * локации, снятие привязок шаблона, откат пустой сцены при сбое PATCH и
 * тосты ошибок (нехватка холста/места, лимит, битое имя, пропавший шаблон).
 */

afterEach(() => {
  cleanup();
  toastMock.mockReset();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const CHAPTER: CreateSceneContext = {
  kind: 'chapter',
  chapterId: G5_IDS.chapter,
  chapterName: 'Chapter One',
};
const IN_LOCATION: CreateSceneContext = {
  kind: 'location',
  locationId: G5_IDS.location,
  locationName: 'Wide hall',
  chapterName: 'Chapter One',
};

const WIDE_HALL: LocationSeed = {
  id: G5_IDS.location,
  name: 'Wide hall',
  cols: 48,
  rows: 32,
  grid: { unit: 'm', size: 2 },
  background: 'stone-dark',
  scenes: [],
};

const TINY_ROOM: LocationSeed = {
  id: 'loc_AAAA000002',
  name: 'Tiny room',
  cols: 16,
  rows: 12,
  grid: { unit: 'm', size: 2 },
  background: 'stone-dark',
  scenes: [],
};

function setup(
  options: {
    scenes?: SceneRecord[];
    locations?: LocationSeed[];
    locationId?: string | null;
    createContext?: CreateSceneContext;
  } = {},
) {
  const server: ActionServer = createActionServer({
    ...(options.scenes === undefined ? {} : { scenes: options.scenes }),
    ...(options.locations === undefined
      ? {}
      : { locations: options.locations }),
  });
  installActionFetch(server);
  const stub = createLibraryStub(server, {
    ...(options.locationId === undefined
      ? {}
      : { locationId: options.locationId }),
  });
  const list = actionList(server);
  const openSceneEditor = vi.fn();
  const loadList = vi.fn(async () => undefined);
  const createContext = options.createContext ?? CHAPTER;
  const { result } = renderHook(
    () =>
      useSceneSceneActions({
        partyId: ACTION_PARTY,
        readOnly: false,
        list,
        createContext,
        library: stub.library,
        openSceneEditor,
        loadList,
      }),
    { wrapper: languageWrapper },
  );
  return { server, stub, list, openSceneEditor, loadList, result };
}

const blank = (name: string, cols = 24, rows = 16): SceneCreateRequest => ({
  name,
  preset: { cols, rows },
  template: { kind: 'blank' },
});

const fromTemplate = (
  name: string,
  template: SceneCreateRequest['template'],
): SceneCreateRequest => ({
  name,
  preset: { cols: 24, rows: 16 },
  template,
});

const calls = (server: ActionServer, method: string) =>
  server.calls.filter((call) => call.method === method);

describe('создание сцены: пустая сцена и шаблоны', () => {
  it('пустая сцена в главе: POST без содержимого, размещение в главу, открытие', async () => {
    const { server, stub, openSceneEditor, loadList, result } = setup();
    const created = await result.current.createScene(blank('Hall'));
    expect(created).toBe(true);
    const post = calls(server, 'POST')[0];
    expect(post.path).toBe(SCENES_URL);
    expect(post.body).toEqual({
      name: 'Hall',
      grid: { cols: 24, rows: 16, unit: 'm', size: 1 },
      background: 'stone-dark',
      texture: 'off',
    });
    expect(calls(server, 'PATCH')).toHaveLength(0);
    expect(calls(server, 'DELETE')).toHaveLength(0);
    expect(stub.refresh).toHaveBeenCalledTimes(1);
    expect(stub.placements).toEqual([
      {
        sceneId: CREATED_SCENE_ID,
        target: { kind: 'chapter', chapterId: G5_IDS.chapter },
      },
    ]);
    expect(openSceneEditor).toHaveBeenCalledWith(CREATED_SCENE_ID);
    expect(loadList).not.toHaveBeenCalled();
  });

  it('пустая сцена в локации наследует клетку и фон локации и встаёт в свободную клетку', async () => {
    const { server, stub, result } = setup({
      locations: [WIDE_HALL],
      locationId: WIDE_HALL.id,
      createContext: IN_LOCATION,
    });
    const created = await result.current.createScene(
      blank('Storeroom', 16, 12),
    );
    expect(created).toBe(true);
    expect(calls(server, 'POST')[0].body).toEqual({
      name: 'Storeroom',
      grid: { cols: 16, rows: 12, unit: 'm', size: 2 },
      background: 'stone-dark',
      texture: 'off',
    });
    expect(stub.placements).toHaveLength(1);
    expect(stub.placements[0].sceneId).toBe(CREATED_SCENE_ID);
    expect(stub.placements[0].target).toMatchObject({
      kind: 'location',
      locationId: WIDE_HALL.id,
    });
    expect(server.locations[0].scenes).toHaveLength(1);
  });

  it('встроенный шаблон «Лагерь» в главе: сетка/фон/фактура из пресета, содержимое PATCH-ем', async () => {
    const { server, stub, openSceneEditor, result } = setup();
    const created = await result.current.createScene(
      fromTemplate('Camp', { kind: 'builtin', id: 'camp' }),
    );
    expect(created).toBe(true);
    const post = calls(server, 'POST')[0];
    expect(post.body).toEqual({
      name: 'Camp',
      grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
      background: 'paper',
      texture: 'soft',
    });
    const patch = calls(server, 'PATCH')[0];
    expect(patch.ifMatch).toBe('"1"');
    const primitives = patch.body.primitives as Array<Record<string, unknown>>;
    const tokens = patch.body.tokens as Array<Record<string, unknown>>;
    expect(primitives.length).toBeGreaterThan(0);
    expect(tokens).toHaveLength(2);
    expect(primitives[0].id).toMatch(/^sp_/);
    expect(primitives[0].id).not.toBe('sp_0000000001');
    for (const token of tokens) {
      expect(token.memberId).toBeUndefined();
      expect(token.characterId).toBeUndefined();
    }
    expect(patch.body).not.toHaveProperty('portals');
    expect(stub.placements[0].target).toEqual({
      kind: 'chapter',
      chapterId: G5_IDS.chapter,
    });
    expect(openSceneEditor).toHaveBeenCalledWith(CREATED_SCENE_ID);
  });

  it('шаблон в локации: размер из шаблона, клетка/фон от локации, фактура из шаблона', async () => {
    const { server, result } = setup({
      locations: [WIDE_HALL],
      locationId: WIDE_HALL.id,
      createContext: IN_LOCATION,
    });
    const created = await result.current.createScene(
      fromTemplate('Camp', { kind: 'builtin', id: 'camp' }),
    );
    expect(created).toBe(true);
    expect(calls(server, 'POST')[0].body).toEqual({
      name: 'Camp',
      grid: { cols: 24, rows: 16, unit: 'm', size: 2 },
      background: 'stone-dark',
      texture: 'soft',
    });
    expect(calls(server, 'PATCH')).toHaveLength(1);
  });

  it('пользовательский шаблон с устройства: содержимое и снятые привязки к листам', async () => {
    const linked = g5LayersScene({
      tokens: G5_TOKENS.map((token) =>
        token.id === G5_IDS.pcToken
          ? { ...token, memberId: 'm_AAAA000001', characterId: 'char_a' }
          : token,
      ),
    });
    const template = userTemplateFromScene(linked, {
      id: 'tpl_0000000001',
      name: 'Saved hall',
      description: 'From the last session',
    });
    expect(
      addUserTemplate(window.localStorage, ACTION_PARTY, template).ok,
    ).toBe(true);
    const { server, result } = setup();
    const created = await result.current.createScene(
      fromTemplate('Saved copy', { kind: 'user', id: template.id }),
    );
    expect(created).toBe(true);
    expect(calls(server, 'POST')[0].body).toEqual({
      name: 'Saved copy',
      grid: { cols: 16, rows: 12, unit: 'ft', size: 5 },
      background: 'stone-dark',
      texture: 'soft',
    });
    const patch = calls(server, 'PATCH')[0];
    const tokens = patch.body.tokens as Array<Record<string, unknown>>;
    expect(patch.body.primitives).toHaveLength(5);
    expect(tokens).toHaveLength(3);
    expect(tokens.some((token) => token.memberId !== undefined)).toBe(false);
    expect(tokens.some((token) => token.characterId !== undefined)).toBe(false);
  });
});

describe('создание сцены: отказы и тосты', () => {
  it('шаблон не влезает в холст локации — тост и ни одного запроса', async () => {
    const { server, openSceneEditor, result } = setup({
      locations: [TINY_ROOM],
      locationId: TINY_ROOM.id,
      createContext: IN_LOCATION,
    });
    const created = await result.current.createScene(
      fromTemplate('Room', { kind: 'builtin', id: 'room' }),
    );
    expect(created).toBe(false);
    expect(server.calls).toHaveLength(0);
    expect(openSceneEditor).not.toHaveBeenCalled();
    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'No scene size fits the 16×12 location canvas.',
    });
  });

  it('лимит 20 сцен в локации — тост до создания', async () => {
    const full: LocationSeed = {
      ...WIDE_HALL,
      scenes: Array.from({ length: 20 }, (_, index) => ({
        sceneId: `sc_AAAA${String(index).padStart(6, '0')}`,
        x: 0,
        y: 0,
      })),
    };
    const { server, result } = setup({
      locations: [full],
      locationId: full.id,
      createContext: IN_LOCATION,
    });
    const created = await result.current.createScene(blank('One more'));
    expect(created).toBe(false);
    expect(server.calls).toHaveLength(0);
    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'A location holds at most 20 scenes.',
    });
  });

  it('пустое/длинное имя отклоняет шаблон ещё до сети', async () => {
    const { server, result } = setup();
    const created = await result.current.createScene(
      fromTemplate('x'.repeat(81), { kind: 'builtin', id: 'room' }),
    );
    expect(created).toBe(false);
    expect(server.calls).toHaveLength(0);
    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'Enter a name up to 80 characters.',
    });
  });

  it('пользовательский шаблон пропал с устройства — тост и ни одного запроса', async () => {
    const { server, result } = setup();
    const created = await result.current.createScene(
      fromTemplate('Gone', { kind: 'user', id: 'tpl_0000000009' }),
    );
    expect(created).toBe(false);
    expect(server.calls).toHaveLength(0);
    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'The template was not found on this device. Pick another one.',
    });
  });

  it('сбой POST: тост с причиной раскладки, список перечитан, сцена не открыта', async () => {
    const { server, openSceneEditor, loadList, result } = setup();
    server.failures.post = true;
    const created = await result.current.createScene(blank('Broken'));
    expect(created).toBe(false);
    expect(openSceneEditor).not.toHaveBeenCalled();
    expect(loadList).toHaveBeenCalledTimes(1);
    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'Could not save the scene.',
      description: 'Could not save the changes. Try again.',
    });
  });

  it('сбой PATCH содержимого: пустая сцена удаляется, тост, список перечитан', async () => {
    const { server, stub, openSceneEditor, loadList, result } = setup();
    server.failures.patch = true;
    const created = await result.current.createScene(
      fromTemplate('Camp', { kind: 'builtin', id: 'camp' }),
    );
    expectFailedCreationCleanup(
      {
        server,
        stub,
        openSceneEditor,
        loadList,
        created,
      },
      'Could not apply the template content. The scene was not created.',
    );
  });

  it('сцена создана, но разместить не удалось: сцена не теряется и открывается', async () => {
    const { server, openSceneEditor, loadList, result } = setup();
    server.failures.put = true;
    const created = await result.current.createScene(blank('Orphan'));
    expectSceneOpenedAfterPlacementFailure(created, {
      server,
      openSceneEditor,
      loadList,
    });
    expectDestructiveToast('Could not save the scene.');
  });
});
