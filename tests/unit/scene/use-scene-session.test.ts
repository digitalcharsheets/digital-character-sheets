// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSceneSession } from '@/components/scene/use-scene-session';
import { SCENE_SAVE_HEADER } from '@/lib/scene';

import { FakeEventSource } from '@tests/support/fake-event-source';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SCENE SESSION HANDOVER ────────────────────────────────────
 * Один сеанс держит список, ростер, сцену, камеру и сохранение. Смена режима
 * пересоздаёт только контроллер сохранения: список/ростер/сцену заново не
 * грузим, камера остаётся общей.
 */

const PARTY = 'p_AAAAAAAAAA';
const { fetchSceneList, fetchRoster, fetchSceneRecord, setActiveSceneRequest } =
  vi.hoisted(() => ({
    fetchSceneList: vi.fn(),
    fetchRoster: vi.fn(),
    fetchSceneRecord: vi.fn(),
    setActiveSceneRequest: vi.fn(),
  }));

vi.mock('@/components/scene/scene-client', () => ({
  fetchSceneList,
  fetchRoster,
  fetchSceneRecord,
  reorderScenesRequest: vi.fn(),
  setActiveSceneRequest,
}));
vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));
vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn(), dismiss: vi.fn() }),
}));

const SCENE = makeTestScene({ id: 'sc_AAAAAAAAAA', name: 'A' });
const LIST = {
  scenes: [
    {
      id: SCENE.id,
      name: SCENE.name,
      createdAt: SCENE.createdAt,
      updatedAt: SCENE.updatedAt,
    },
  ],
  chapters: [],
  locations: [],
  activeSceneId: SCENE.id,
  scenesRev: 1,
};

beforeEach(() => {
  window.localStorage.clear();
  fetchSceneList.mockReset().mockResolvedValue(LIST);
  fetchRoster.mockReset().mockResolvedValue([]);
  fetchSceneRecord.mockReset().mockResolvedValue(SCENE);
  setActiveSceneRequest.mockReset();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe('useSceneSession: смена режима без повторной загрузки', () => {
  it('не перечитывает список/ростер/сцену и сохраняет камеру', async () => {
    const onActiveError = vi.fn();
    const { result, rerender } = renderHook(
      ({ mode }: { mode: 'edit' | 'run' }) =>
        useSceneSession({
          partyId: PARTY,
          mode,
          readOnly: false,
          onActiveError,
        }),
      { initialProps: { mode: 'edit' as 'edit' | 'run' } },
    );

    await waitFor(() => expect(result.current.list).not.toBeNull());
    await waitFor(() => expect(result.current.scene?.id).toBe(SCENE.id));
    expect(fetchSceneList).toHaveBeenCalledTimes(1);
    expect(fetchRoster).toHaveBeenCalledTimes(1);
    expect(fetchSceneRecord).toHaveBeenCalledTimes(1);

    const camera = { zoom: 1.5, panX: 12, panY: -8 };
    act(() => {
      result.current.applyView(camera);
    });
    expect(result.current.view).toEqual(camera);

    rerender({ mode: 'run' });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });

    expect(result.current.list).not.toBeNull();
    expect(result.current.scene?.id).toBe(SCENE.id);
    expect(result.current.view).toEqual(camera);
    expect(fetchSceneList).toHaveBeenCalledTimes(1);
    expect(fetchRoster).toHaveBeenCalledTimes(1);
    expect(fetchSceneRecord).toHaveBeenCalledTimes(1);
    expect(setActiveSceneRequest).not.toHaveBeenCalled();
    expect(onActiveError).not.toHaveBeenCalled();

    const patchBodies: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        patchBodies.push(JSON.parse(String(init?.body ?? '{}')));
        return {
          ok: true,
          status: 200,
          json: async () => ({
            scene: { ...SCENE, name: 'Changed in run', rev: 2 },
          }),
        };
      }),
    );
    act(() => {
      result.current.markDirty({ ...SCENE, name: 'Changed in run' });
    });
    let saved = false;
    await act(async () => {
      saved = await result.current.saveNow();
    });
    expect(saved).toBe(true);
    expect(patchBodies).toHaveLength(1);
    expect(Object.keys(patchBodies[0] as Record<string, unknown>)).toEqual([
      'tokens',
    ]);
  });
});

describe('useSceneSession: сцена из URL', () => {
  it('открывает initialSceneId, не меняя активную сцену', async () => {
    const second = makeTestScene({
      id: 'sc_BBBBBBBBBB',
      name: 'B',
    });
    fetchSceneList.mockResolvedValue({
      ...LIST,
      scenes: [
        ...LIST.scenes,
        {
          id: second.id,
          name: second.name,
          createdAt: second.createdAt,
          updatedAt: second.updatedAt,
        },
      ],
    });
    fetchSceneRecord.mockImplementation(
      async (_partyId: string, sceneId: string) =>
        sceneId === second.id ? second : SCENE,
    );
    const onActiveError = vi.fn();
    const { result } = renderHook(() =>
      useSceneSession({
        partyId: PARTY,
        mode: 'run',
        readOnly: false,
        initialSceneId: second.id,
        onActiveError,
      }),
    );

    await waitFor(() => expect(result.current.scene?.id).toBe(second.id));
    expect(result.current.list?.activeSceneId).toBe(SCENE.id);
    expect(setActiveSceneRequest).not.toHaveBeenCalled();
    expect(onActiveError).not.toHaveBeenCalled();
    expect(fetchSceneRecord).toHaveBeenCalledTimes(1);
    expect(fetchSceneRecord).toHaveBeenCalledWith(PARTY, second.id);
  });
});

describe('useSceneSession: live-темы сцен', () => {
  it('обновляет список по party.scenes, а сцену — по scene:<id>', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    FakeEventSource.reset();
    const remote = makeTestScene({
      id: SCENE.id,
      name: 'Remote',
      rev: 2,
    });
    const live = {
      streamUrl: `/api/parties/${PARTY}/events`,
      scenesTopic: 'party.scenes',
      sceneTopic: (sceneId: string) => `scene:${sceneId}`,
    };
    const { result } = renderHook(() =>
      useSceneSession({
        partyId: PARTY,
        mode: 'edit',
        readOnly: false,
        onActiveError: vi.fn(),
        live,
      }),
    );
    await waitFor(() => expect(result.current.scene?.id).toBe(SCENE.id));
    expect(fetchSceneList).toHaveBeenCalledTimes(1);
    expect(fetchSceneRecord).toHaveBeenCalledTimes(1);
    expect(FakeEventSource.instances).toHaveLength(1);
    const stream = FakeEventSource.instances[0];
    act(() => stream.emit('ready'));

    act(() =>
      stream.emit(
        'changed',
        JSON.stringify({
          topics: ['party.scenes'],
          revisions: { 'party.scenes': 2 },
        }),
      ),
    );
    await waitFor(() => expect(fetchSceneList).toHaveBeenCalledTimes(2));
    expect(fetchSceneRecord).toHaveBeenCalledTimes(1);

    fetchSceneRecord.mockResolvedValueOnce(remote);
    act(() =>
      stream.emit(
        'changed',
        JSON.stringify({
          topics: [`scene:${SCENE.id}`],
          revisions: { [`scene:${SCENE.id}`]: 2 },
        }),
      ),
    );
    await waitFor(() => expect(result.current.scene?.name).toBe('Remote'));
    expect(fetchSceneRecord).toHaveBeenCalledTimes(2);
    expect(fetchSceneList).toHaveBeenCalledTimes(2);
  });
});

describe('useSceneSession: явный runtime-признак сохранения', () => {
  it('в режиме ведения отправляет X-DCS-Scene-Save: runtime', async () => {
    const headers: Headers[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        headers.push(new Headers(init?.headers));
        return {
          ok: true,
          status: 200,
          json: async () => ({ scene: { ...SCENE, rev: 2 } }),
        };
      }),
    );
    const { result } = renderHook(() =>
      useSceneSession({
        partyId: PARTY,
        mode: 'run',
        readOnly: false,
        onActiveError: vi.fn(),
      }),
    );
    await waitFor(() => expect(result.current.scene?.id).toBe(SCENE.id));
    act(() => {
      result.current.markDirty({ ...SCENE, tokens: [] });
    });
    let saved = false;
    await act(async () => {
      saved = await result.current.saveNow();
    });
    expect(saved).toBe(true);
    expect(headers).toHaveLength(1);
    expect(headers[0].get(SCENE_SAVE_HEADER)).toBe('runtime');
  });
});
