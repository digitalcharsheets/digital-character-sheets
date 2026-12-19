// @vitest-environment jsdom
import { act, cleanup, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { saveSceneDraft } from '@/components/scene/scene-draft-storage';

import {
  GROUP_ID,
  testArc,
  testPath,
  v6Path,
} from '@tests/support/curve-validation-shapes';
import {
  draftV,
  expectDroppedDraft as expectDroppedDraftWithToast,
  groupedDraftTokens,
  MATRIX_RECT,
  PLAIN_RECT,
  saveFromEditor,
  storeDraft,
} from '@tests/support/scene-draft-editor';
import {
  deferred,
  getServer,
  jsonResponse,
  mockApi,
  PARTY,
  renderController,
  resetHarness,
  SCENE_A_ID,
  SCENE_B_ID,
  storedDraft,
} from '@tests/support/scene-editor-harness';

const { toastMock, stableT } = vi.hoisted(() => ({
  toastMock: vi.fn(),
  stableT: (key: string) => key,
}));
const toastResult = { toast: toastMock, dismiss: vi.fn() };

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: stableT }),
}));
vi.mock('@/hooks/use-toast', () => ({
  useToast: () => toastResult,
}));
vi.mock('@/hooks/use-viewport-flags', () => ({
  // Флаги фиксированы: тесты черновика не зависят от ширины окна.
  useViewportFlags: () => ({ isSmallScreen: false, isTabletScreen: false }),
}));

beforeEach(() => {
  resetHarness();
  toastMock.mockReset();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
/** Непригодный черновик: сцена цела, `dirty=false`, запись сброшена, PATCH нет. */
const expectDroppedDraft = (
  draft: unknown,
  toastKey: string,
  expected?: Record<string, unknown>,
) => expectDroppedDraftWithToast(draft, toastKey, toastMock, expected);
describe('черновик сцены', () => {
  it('восстановленный черновик считается грязным и сохраняется по «Готово»', async () => {
    const draft = { ...getServer().scenes[SCENE_A_ID], name: 'Draft name' };
    saveSceneDraft('p_AAAAAAAAAA', draft, window.sessionStorage);
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    expect(result.current.scene?.name).toBe('Draft name');
    expect(result.current.saveController.dirty).toBe(true);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'scenes.draftRestored' }),
    );
    // Восстановление не пишет на сервер: PATCH уходит только по «Готово».
    expect(patchCalls).toHaveLength(0);

    await saveFromEditor(result);
    expect(patchCalls).toHaveLength(1);
    expect(patchCalls[0].body.name).toBe('Draft name');
    expect(result.current.editorOpen).toBe(false);
  });

  it('размонтирование во время saving не теряет правки: черновик пишется', async () => {
    const patch = deferred<Response>();
    let patchStarted = false;
    mockApi({
      patch: () => {
        patchStarted = true;
        return patch.promise;
      },
    });
    const { result, unmount } = await renderController();
    act(() => {
      result.current.mutate({
        ...getServer().scenes[SCENE_A_ID],
        name: 'While saving',
      });
    });
    let saving!: Promise<boolean>;
    act(() => {
      saving = result.current.saveNow();
    });
    await waitFor(() => expect(patchStarted).toBe(true));

    unmount();
    expect(storedDraft(SCENE_A_ID)?.name).toBe('While saving');

    patch.resolve(
      jsonResponse({
        success: true,
        scene: {
          ...getServer().scenes[SCENE_A_ID],
          name: 'While saving',
          rev: 2,
        },
      }),
    );
    await saving;
  });

  it('смена сцены не теряет грязный черновик прежней и возвращает его', async () => {
    const draft = { ...getServer().scenes[SCENE_A_ID], name: 'Draft A' };
    saveSceneDraft('p_AAAAAAAAAA', draft, window.sessionStorage);
    mockApi();
    const { result } = await renderController();
    expect(result.current.scene?.name).toBe('Draft A');
    expect(result.current.saveController.dirty).toBe(true);

    act(() => {
      result.current.openViewer(SCENE_B_ID);
    });
    await waitFor(() => expect(result.current.scene?.id).toBe(SCENE_B_ID));
    expect(storedDraft(SCENE_A_ID)).toMatchObject({ name: 'Draft A' });

    act(() => {
      result.current.openViewer(SCENE_A_ID);
    });
    await waitFor(() => expect(result.current.scene?.name).toBe('Draft A'));
    expect(result.current.saveController.dirty).toBe(true);
  });

  it('черновик v5 поднимается до v11: правки на месте, «Готово» шлёт v11', async () => {
    storeDraft(draftV(5, { name: 'Draft v5', primitives: [PLAIN_RECT] }));
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    expect(result.current.scene).toMatchObject({
      v: 11,
      texture: 'off',
      name: 'Draft v5',
    });
    expect(result.current.saveController.dirty).toBe(true);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'scenes.draftRestored' }),
    );
    expect(storedDraft(SCENE_A_ID)).toBeNull();
    expect(patchCalls).toHaveLength(0);

    await saveFromEditor(result);
    expect(patchCalls).toHaveLength(1);
    expect(patchCalls[0].ifMatch).toBe('"1"');
    expect(patchCalls[0].body).toMatchObject({
      name: 'Draft v5',
      texture: 'off',
    });
    expect(patchCalls[0].body.primitives).toEqual([PLAIN_RECT]);
    expect(getServer().scenes[SCENE_A_ID].rev).toBe(2);
  });

  it('черновик v6 поднимается до v11: path конвертируется в контуры', async () => {
    storeDraft(
      draftV(6, {
        name: 'Draft v6',
        primitives: [v6Path({ width: 0.5 })],
      }),
    );
    const { patchCalls } = mockApi();
    const { result } = await renderController();

    const scene = result.current.scene;
    expect(scene).toMatchObject({ v: 11, texture: 'off', name: 'Draft v6' });
    expect(result.current.saveController.dirty).toBe(true);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'scenes.draftRestored' }),
    );
    const migrated = scene?.primitives[0];
    expect(migrated).toMatchObject({
      kind: 'path',
      fillRule: 'evenodd',
      width: 0.5,
    });
    expect(migrated).not.toHaveProperty('points');
    expect(patchCalls).toHaveLength(0);

    await saveFromEditor(result);
    expect(patchCalls).toHaveLength(1);
    expect(patchCalls[0].body.texture).toBe('off');
    expect(
      (patchCalls[0].body.primitives as Array<Record<string, unknown>>)[0],
    ).toMatchObject({ kind: 'path', fillRule: 'evenodd' });
  });

  it('черновик v7 поднимается до v11: arc/path/группа и правки целы', async () => {
    storeDraft(
      draftV(7, {
        name: 'Draft v7',
        primitives: [
          testArc({ groupId: GROUP_ID }),
          testPath({ groupId: GROUP_ID }),
        ],
      }),
    );
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    expect(result.current.scene).toMatchObject({
      v: 11,
      texture: 'off',
      name: 'Draft v7',
    });
    expect(result.current.saveController.dirty).toBe(true);
    expect(
      result.current.scene?.primitives.map((primitive) => primitive.kind),
    ).toEqual(['arc', 'path']);
    for (const primitive of result.current.scene?.primitives ?? []) {
      expect(primitive).toMatchObject({ groupId: GROUP_ID });
      expect(primitive).not.toHaveProperty('matrix');
    }
    expect(patchCalls).toHaveLength(0);

    await saveFromEditor(result);
    expect(patchCalls).toHaveLength(1);
    expect(patchCalls[0].body.texture).toBe('off');
    expect(
      (patchCalls[0].body.primitives as Array<Record<string, unknown>>).map(
        (primitive) => primitive.kind,
      ),
    ).toEqual(['arc', 'path']);
  });

  it('черновик v8 поднимается до v11: matrix и правки целы, texture off', async () => {
    storeDraft(draftV(8, { name: 'Draft v8', primitives: [MATRIX_RECT] }));
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    expect(result.current.scene).toMatchObject({
      v: 11,
      texture: 'off',
      name: 'Draft v8',
    });
    expect(result.current.saveController.dirty).toBe(true);
    expect(result.current.scene?.primitives[0].matrix).toEqual([
      1, 0, 0, 1, 0.5, 0.5,
    ]);
    expect(patchCalls).toHaveLength(0);

    await saveFromEditor(result);
    expect(patchCalls).toHaveLength(1);
    expect(patchCalls[0].body.texture).toBe('off');
    expect(
      (patchCalls[0].body.primitives as Array<Record<string, unknown>>)[0]
        .matrix,
    ).toEqual([1, 0, 0, 1, 0.5, 0.5]);
    expect(result.current.scene?.rev).toBe(2);
  });

  it('черновик v9 поднимается до v11: правки и texture целы', async () => {
    storeDraft(
      draftV(9, {
        name: 'Draft v9',
        texture: 'soft',
        primitives: [PLAIN_RECT],
      }),
    );
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    expect(result.current.scene).toMatchObject({
      v: 11,
      texture: 'soft',
      name: 'Draft v9',
    });
    expect(result.current.saveController.dirty).toBe(true);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'scenes.draftRestored' }),
    );
    expect(patchCalls).toHaveLength(0);

    await saveFromEditor(result);
    expect(patchCalls).toHaveLength(1);
    expect(patchCalls[0].body.texture).toBe('soft');
    expect(patchCalls[0].body.primitives).toEqual([PLAIN_RECT]);
  });

  it('черновик v11 — текущая схема: token.groupId сохраняется и уходит в PATCH', async () => {
    storeDraft(
      draftV(11, { name: 'Draft v11', tokens: groupedDraftTokens(GROUP_ID) }),
    );
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    expect(result.current.scene).toMatchObject({
      v: 11,
      name: 'Draft v11',
    });
    expect(result.current.scene?.tokens.map((token) => token.groupId)).toEqual([
      GROUP_ID,
      GROUP_ID,
    ]);
    expect(result.current.saveController.dirty).toBe(true);
    expect(patchCalls).toHaveLength(0);

    await saveFromEditor(result);
    expect(patchCalls).toHaveLength(1);
    expect(
      (patchCalls[0].body.tokens as Array<Record<string, unknown>>).map(
        (token) => token.groupId,
      ),
    ).toEqual([GROUP_ID, GROUP_ID]);
  });

  it('rev mismatch: черновик сброшен, тост draftOutdated, dirty=false', async () => {
    await expectDroppedDraft(
      draftV(11, { rev: 2, name: 'Draft stale' }),
      'scenes.draftOutdated',
    );
    expect(toastMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: 'scenes.draftRestored' }),
    );
  });

  it('id mismatch: чужой черновик не подменяет сцену и сбрасывается', async () => {
    await expectDroppedDraft(
      draftV(11, { id: SCENE_B_ID, name: 'Draft foreign' }),
      'scenes.draftOutdated',
    );
  });

  it('битый JSON: тост draftInvalid, серверная сцена цела, PATCH не шлётся', async () => {
    await expectDroppedDraft('{не json', 'scenes.draftInvalid');
  });

  it('черновик без v: тост draftInvalid, сброс, dirty=false', async () => {
    const { v: _v, ...withoutVersion } = draftV(11, { name: 'No version' });
    await expectDroppedDraft(withoutVersion, 'scenes.draftInvalid');
  });

  it('будущая версия v12: тост draftUnsupported, сброс, серверная сцена цела', async () => {
    await expectDroppedDraft(
      draftV(12, { name: 'Draft future' }),
      'scenes.draftUnsupported',
    );
  });

  it('неподдерживаемая версия v4: тост draftInvalid, сброс, dirty=false', async () => {
    await expectDroppedDraft(
      draftV(4, { name: 'Draft old' }),
      'scenes.draftInvalid',
    );
  });

  it('невалидный payload v11: тост draftInvalid, черновик не подмешан', async () => {
    await expectDroppedDraft(
      draftV(11, { name: 'Bad texture', texture: 'neon' }),
      'scenes.draftInvalid',
      { name: 'A', texture: 'off', rev: 1 },
    );
  });

  it('v9 с token.groupId: тост draftInvalid, черновик не подмешан', async () => {
    await expectDroppedDraft(
      draftV(9, {
        name: 'Old group',
        tokens: [groupedDraftTokens(GROUP_ID)[0]],
      }),
      'scenes.draftInvalid',
      { name: 'A', texture: 'off', rev: 1 },
    );
  });

  it('удаление сцены очищает её черновик', async () => {
    mockApi();
    const { result } = await renderController();
    saveSceneDraft(
      PARTY,
      { ...getServer().scenes[SCENE_A_ID], name: 'Draft before delete' },
      window.sessionStorage,
    );
    expect(storedDraft(SCENE_A_ID)?.name).toBe('Draft before delete');

    await act(async () => {
      await result.current.deleteScene(SCENE_A_ID);
    });

    expect(getServer().scenes[SCENE_A_ID]).toBeUndefined();
    expect(storedDraft(SCENE_A_ID)).toBeNull();
    expect(result.current.scene).toBeNull();
  });
});
