// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ScenePortal, SceneRecord } from '@/lib/scene';

import {
  EAST,
  expectNothingToLink,
  MANUAL,
  MIDDLE,
  mount,
  PORTAL_ID,
  resetDoorLinksUi,
  seedWorld,
  doorLinksUiState as state,
  SUMMARIES,
  WEST,
} from '@tests/support/door-links-ui-harness';

/**
 * UI-поток авто-связи дверей: свежие GM-записи → подтверждение с парами и
 * пропусками → последовательные PATCH через `saveScenePortals` → тост и
 * стрелки. Отдельно: «нечего связывать», ошибка с уже применёнными парами и
 * идемпотентный повтор, блокировка кнопок во время применения.
 * Доделывание обратной стороны после частичного сбоя — в
 * `location-door-links-complete-ui.test.ts`.
 */

beforeEach(() => {
  resetDoorLinksUi();
});

afterEach(() => {
  cleanup();
});

const confirmButton = () => screen.getByTestId('door-link-confirm');
const dialogClosed = () =>
  waitFor(() => expect(screen.queryByTestId('door-links-dialog')).toBeNull());
const doneToast = () =>
  expect(state.toast).toHaveBeenCalledWith({ title: 'scenes.doorLinksDone' });

describe('DoorLinksControl: подтверждение и применение', () => {
  it('строит план по свежим записям, сохраняет взаимные порталы и не трогает ручной', async () => {
    const { library, onPortalsSaved, onError, onClearError } = mount();
    fireEvent.click(screen.getByTestId('location-link-doors'));
    const dialog = await screen.findByTestId('door-links-dialog');
    expect(dialog).toBeInTheDocument();
    expect(state.fetchSceneRecord).toHaveBeenCalledTimes(3);

    // Пара West → Middle; Middle–East уже связан ручным переходом.
    const pairs = screen.getAllByTestId('door-link-pair');
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toHaveAttribute('data-source-scene-id', WEST);
    expect(pairs[0]).toHaveAttribute('data-target-scene-id', MIDDLE);
    const skips = screen.getAllByTestId('door-link-skip');
    expect(skips).toHaveLength(1);
    expect(skips[0]).toHaveAttribute('data-reason', 'already-linked');
    expect(skips[0]).toHaveAttribute('data-source-scene-id', MIDDLE);
    expect(skips[0]).toHaveAttribute('data-target-scene-id', EAST);
    expect(confirmButton()).toHaveTextContent('scenes.doorLinksConfirm');

    fireEvent.click(confirmButton());
    await dialogClosed();

    expect(library.saveScenePortals).toHaveBeenCalledTimes(2);
    const westCall = library.saveScenePortals.mock.calls[0];
    expect(westCall[0]).toBe(WEST);
    expect(westCall[1]).toEqual([
      {
        id: expect.stringMatching(PORTAL_ID),
        targetSceneId: MIDDLE,
        x: 7.5,
        y: 3,
      },
    ]);
    const middleCall = library.saveScenePortals.mock.calls[1];
    expect(middleCall[0]).toBe(MIDDLE);
    expect(middleCall[1]).toEqual([
      MANUAL,
      {
        id: expect.stringMatching(PORTAL_ID),
        targetSceneId: WEST,
        x: 0.5,
        y: 3,
      },
    ]);
    const westPortal = westCall[1][0];
    const middlePortal = middleCall[1][1];
    expect(westPortal.id).not.toBe(middlePortal.id);
    // Ручной переход не перезаписан и не удалён; обратный портал добавлен.
    expect(state.records.get(MIDDLE)?.portals).toEqual([
      MANUAL,
      { id: middlePortal.id, targetSceneId: WEST, x: 0.5, y: 3 },
    ]);
    expect(state.records.get(WEST)?.portals).toEqual([
      { id: westPortal.id, targetSceneId: MIDDLE, x: 7.5, y: 3 },
    ]);
    expect(state.records.get(EAST)?.portals ?? []).toEqual([]);

    expect(onPortalsSaved).toHaveBeenCalledWith(WEST, [
      { id: westPortal.id, targetSceneId: MIDDLE, x: 7.5, y: 3 },
    ]);
    expect(onPortalsSaved).toHaveBeenCalledWith(MIDDLE, [
      MANUAL,
      { id: middlePortal.id, targetSceneId: WEST, x: 0.5, y: 3 },
    ]);
    doneToast();
    expect(onError).not.toHaveBeenCalled();
    expect(onClearError).toHaveBeenCalled();
  });

  it('нечего связывать: тост и никаких PATCH, диалог не открывается', async () => {
    await expectNothingToLink({
      west: [{ id: 'po_0000000001', targetSceneId: MIDDLE, x: 7.5, y: 3 }],
      middle: [
        MANUAL,
        { id: 'po_0000000002', targetSceneId: WEST, x: 0.5, y: 3 },
      ],
    });
  });

  it('ошибка PATCH: показывает ошибку, уже созданное остаётся, повтор доводит', async () => {
    seedWorld({});
    const { library, onPortalsSaved, onError, onClearError } = mount({
      failAt: 3,
    });
    fireEvent.click(screen.getByTestId('location-link-doors'));
    await screen.findByTestId('door-links-dialog');
    expect(screen.getAllByTestId('door-link-pair')).toHaveLength(2);

    // Третий PATCH (Middle → East) падает: West↔Middle уже сохранены.
    fireEvent.click(screen.getByTestId('door-link-confirm'));
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('door-links-dialog')).toBeNull();
    expect(library.saveScenePortals).toHaveBeenCalledTimes(3);
    expect(library.reportError).toHaveBeenCalledWith(expect.any(Error), {
      canvas: { cols: 48, rows: 32 },
      locationName: 'Flooded crypt',
    });
    expect(onError).toHaveBeenCalledWith({
      key: 'scenes.layoutErrorGeneric',
    });
    expect(state.toast).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'scenes.doorLinksFailed',
      description: 'scenes.doorLinksPartial',
    });
    expect(onPortalsSaved).toHaveBeenCalledTimes(2);
    expect(state.records.get(WEST)?.portals).toHaveLength(1);
    expect(state.records.get(MIDDLE)?.portals).toHaveLength(1);
    expect(state.records.get(EAST)?.portals ?? []).toEqual([]);

    // Повтор: West–Middle уже связан, Middle–East ещё нет.
    state.toast.mockClear();
    fireEvent.click(screen.getByTestId('location-link-doors'));
    await screen.findByTestId('door-links-dialog');
    const pairs = screen.getAllByTestId('door-link-pair');
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toHaveAttribute('data-source-scene-id', MIDDLE);
    expect(pairs[0]).toHaveAttribute('data-target-scene-id', EAST);
    const skips = screen.getAllByTestId('door-link-skip');
    expect(skips).toHaveLength(1);
    expect(skips[0]).toHaveAttribute('data-reason', 'already-linked');
    expect(skips[0]).toHaveAttribute('data-source-scene-id', WEST);

    fireEvent.click(confirmButton());
    await dialogClosed();
    expect(library.saveScenePortals).toHaveBeenCalledTimes(5);
    doneToast();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onClearError).toHaveBeenCalledTimes(4);
    // Итог: оба взаимных перехода на месте, Middle хранит оба портала.
    const middlePortals = state.records.get(MIDDLE)?.portals ?? [];
    expect(middlePortals).toHaveLength(2);
    expect(middlePortals.map((portal) => portal.targetSceneId).sort()).toEqual(
      [WEST, EAST].sort(),
    );
    expect(state.records.get(WEST)?.portals).toHaveLength(1);
    expect(state.records.get(EAST)?.portals).toHaveLength(1);
  });

  it('во время применения кнопки заблокированы, диалог не закрывается', async () => {
    seedWorld({});
    const { library } = mount();
    const pending: Array<() => void> = [];
    library.saveScenePortals.mockImplementation(
      (sceneId: string, portals: ScenePortal[]) =>
        new Promise((resolve) => {
          pending.push(() => {
            const current = state.records.get(sceneId)!;
            const saved: SceneRecord = {
              ...current,
              portals: portals.map((portal) => ({ ...portal })),
            };
            state.records.set(sceneId, saved);
            resolve(saved);
          });
        }),
    );
    fireEvent.click(screen.getByTestId('location-link-doors'));
    await screen.findByTestId('door-links-dialog');
    fireEvent.click(confirmButton());
    await waitFor(() => expect(pending).toHaveLength(1));

    expect(confirmButton()).toBeDisabled();
    expect(confirmButton()).toHaveTextContent('scenes.doorLinksApplying');
    expect(screen.getByTestId('door-link-cancel')).toBeDisabled();
    expect(screen.getByTestId('location-link-doors')).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByTestId('door-links-dialog')).toBeInTheDocument();

    // Две пары дают четыре последовательных PATCH: W→M, M→W, M→E, E→M.
    for (let index = 0; index < 4; index += 1) {
      await waitFor(() => expect(pending.length).toBeGreaterThan(index));
      pending[index]();
    }
    await dialogClosed();
    doneToast();
  });

  it('меньше двух сцен: кнопка недоступна и записи не читаются', () => {
    const { library } = mount({ scenes: [SUMMARIES[0]] });
    expect(screen.getByTestId('location-link-doors')).toBeDisabled();
    fireEvent.click(screen.getByTestId('location-link-doors'));
    expect(state.fetchSceneRecord).not.toHaveBeenCalled();
    expect(library.saveScenePortals).not.toHaveBeenCalled();
  });
});
