// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  EAST,
  expectNothingToLink,
  MANUAL,
  MIDDLE,
  mount,
  PORTAL_ID,
  resetDoorLinksUi,
  doorLinksUiState as state,
  WEST,
} from '@tests/support/door-links-ui-harness';

/**
 * UI-поток доделывания обратной стороны после частичного сбоя: первый PATCH
 * (прямой портал West→Middle) сохранён, второй (обратный) упал; повтор видит
 * пару как доделывание, добавляет только обратный портал и не перезаписывает
 * существующий. Ручной переход Middle→East (с подписью, в точке двери) не
 * считается авто-порталом и остаётся нетронутым. После доделывания повтор
 * даёт «нечего связывать».
 */

const confirmButton = () => screen.getByTestId('door-link-confirm');
const dialogClosed = () =>
  waitFor(() => expect(screen.queryByTestId('door-links-dialog')).toBeNull());

beforeEach(() => {
  resetDoorLinksUi();
});

afterEach(() => {
  cleanup();
});

describe('DoorLinksControl: доделывание обратной стороны', () => {
  it('частичный сбой → повтор добавляет только обратный портал, ручной не тронут', async () => {
    const { library, onPortalsSaved, onError, onClearError } = mount({
      failAt: 2,
    });
    fireEvent.click(screen.getByTestId('location-link-doors'));
    await screen.findByTestId('door-links-dialog');
    // Одна пара в работу; Middle→East с ручным переходом — пропуск.
    expect(screen.getAllByTestId('door-link-pair')).toHaveLength(1);
    expect(screen.getAllByTestId('door-link-pair')[0]).toHaveAttribute(
      'data-mode',
      'pair',
    );
    expect(screen.getAllByTestId('door-link-skip')).toHaveLength(1);

    // Второй PATCH (обратный портал в Middle) падает: West→Middle сохранён.
    fireEvent.click(confirmButton());
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    await dialogClosed();
    expect(library.saveScenePortals).toHaveBeenCalledTimes(2);
    expect(state.toast).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'scenes.doorLinksFailed',
      description: 'scenes.doorLinksPartial',
    });
    expect(onPortalsSaved).toHaveBeenCalledTimes(1);
    expect(state.records.get(WEST)?.portals).toHaveLength(1);
    expect(state.records.get(MIDDLE)?.portals).toEqual([MANUAL]);
    expect(state.records.get(EAST)?.portals ?? []).toEqual([]);
    const forward = state.records.get(WEST)!.portals![0];
    expect(forward).toMatchObject({
      targetSceneId: MIDDLE,
      x: 7.5,
      y: 3,
    });
    expect(forward.id).toMatch(PORTAL_ID);

    // Повтор: пара West–Middle — доделывание, Middle–East всё ещё пропуск.
    state.toast.mockClear();
    fireEvent.click(screen.getByTestId('location-link-doors'));
    await screen.findByTestId('door-links-dialog');
    const pairs = screen.getAllByTestId('door-link-pair');
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toHaveAttribute('data-source-scene-id', WEST);
    expect(pairs[0]).toHaveAttribute('data-target-scene-id', MIDDLE);
    expect(pairs[0]).toHaveAttribute('data-mode', 'complete');
    expect(
      pairs[0].querySelector('[data-testid="door-link-complete"]'),
    ).toHaveTextContent('scenes.doorLinkComplete');
    const skips = screen.getAllByTestId('door-link-skip');
    expect(skips).toHaveLength(1);
    expect(skips[0]).toHaveAttribute('data-reason', 'already-linked');
    expect(skips[0]).toHaveAttribute('data-source-scene-id', MIDDLE);
    expect(skips[0]).toHaveAttribute('data-target-scene-id', EAST);

    fireEvent.click(confirmButton());
    await dialogClosed();
    // Один PATCH — только в Middle; существующий West→Middle не переписан.
    expect(library.saveScenePortals).toHaveBeenCalledTimes(3);
    expect(library.saveScenePortals.mock.calls[2][0]).toBe(MIDDLE);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(state.records.get(WEST)?.portals).toEqual([forward]);
    const middlePortals = state.records.get(MIDDLE)?.portals ?? [];
    expect(middlePortals).toHaveLength(2);
    expect(middlePortals[0]).toEqual(MANUAL);
    expect(middlePortals[1]).toMatchObject({
      targetSceneId: WEST,
      x: 0.5,
      y: 3,
    });
    expect(middlePortals[1].id).toMatch(PORTAL_ID);
    expect(middlePortals[1].id).not.toBe(forward.id);
    expect(state.records.get(EAST)?.portals ?? []).toEqual([]);
    expect(onPortalsSaved).toHaveBeenCalledTimes(2);
    expect(onPortalsSaved).toHaveBeenLastCalledWith(MIDDLE, middlePortals);
    expect(state.toast).toHaveBeenCalledWith({
      title: 'scenes.doorLinksDone',
      description: 'scenes.doorLinksDoneComplete',
    });
    expect(onClearError).toHaveBeenCalledTimes(4);

    // «0 новых»: пара целая, повтор ничего не меняет и не шлёт PATCH.
    state.toast.mockClear();
    fireEvent.click(screen.getByTestId('location-link-doors'));
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith({
        title: 'scenes.doorLinksNothing',
        description: 'scenes.doorLinksNothingDesc',
      }),
    );
    expect(screen.queryByTestId('door-links-dialog')).toBeNull();
    expect(library.saveScenePortals).toHaveBeenCalledTimes(3);
    expect(state.records.get(WEST)?.portals).toEqual([forward]);
    expect(state.records.get(MIDDLE)?.portals).toEqual(middlePortals);
    expect(onClearError).toHaveBeenCalledTimes(5);
  });

  it('ручной портал вне двери остаётся уже связанной парой и не трогается', async () => {
    const manual: typeof MANUAL = {
      id: 'po_BBBBBBBBB7',
      targetSceneId: MIDDLE,
      x: 2,
      y: 2,
      label: 'Secret passage',
    };
    await expectNothingToLink({ west: [manual], middle: [MANUAL] });
    expect(state.records.get(WEST)?.portals).toEqual([manual]);
    expect(state.records.get(MIDDLE)?.portals).toEqual([MANUAL]);
  });
});
