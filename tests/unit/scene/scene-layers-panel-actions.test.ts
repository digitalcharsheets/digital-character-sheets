// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  groupLayerKey,
  primitiveLayerKey,
  tokenLayerKey,
} from '@/components/scene/scene-layer-model';

import { G5_IDS, g5LayersScene } from '@tests/support/scene-g5-fixtures';
import {
  installScrollSpy,
  keys,
  renderPanel,
  row,
  scrollSpy,
} from '@tests/support/scene-layers-harness';

/**
 * Панель слоёв (G5.1) в jsdom: кнопки move ±/to-front/to-back, readOnly без
 * перемещений, клавиатура (стрелки/Home/End/±/Space/Enter/Alt-стрелки),
 * копирование/вставка, пустое состояние и предел 300 примитивов + 64 токена.
 */

beforeAll(installScrollSpy);
afterEach(() => {
  cleanup();
  scrollSpy.mockReset();
});

describe('перемещение слоёв и readOnly', () => {
  it('кнопки: элемент перескакивает блок группы, группа двигается целиком', () => {
    const onSceneChange = vi.fn();
    renderPanel({ onSceneChange });
    const floorForward = row(primitiveLayerKey(G5_IDS.floor)).querySelector(
      '[data-testid="scene-layer-move-forward"]',
    )!;
    fireEvent.click(floorForward);
    expect(onSceneChange).toHaveBeenCalledTimes(1);
    expect(keys()).toEqual([
      primitiveLayerKey(G5_IDS.label),
      primitiveLayerKey(G5_IDS.ellipse),
      primitiveLayerKey(G5_IDS.floor),
      groupLayerKey(G5_IDS.group),
      primitiveLayerKey(G5_IDS.southWall),
      primitiveLayerKey(G5_IDS.northWall),
      tokenLayerKey(G5_IDS.hiddenToken),
      tokenLayerKey(G5_IDS.enemyToken),
      tokenLayerKey(G5_IDS.pcToken),
    ]);
    expect(row(primitiveLayerKey(G5_IDS.floor))).toHaveAttribute(
      'aria-selected',
      'true',
    );
    // Группа — в начало: участники остаются рядом.
    const groupFront = screen
      .getByTestId('scene-layer-group')
      .querySelector('[data-testid="scene-layer-move-front"]')!;
    fireEvent.click(groupFront);
    expect(keys().slice(0, 3)).toEqual([
      groupLayerKey(G5_IDS.group),
      primitiveLayerKey(G5_IDS.southWall),
      primitiveLayerKey(G5_IDS.northWall),
    ]);
    expect(keys().slice(3, 6)).toEqual([
      primitiveLayerKey(G5_IDS.label),
      primitiveLayerKey(G5_IDS.ellipse),
      primitiveLayerKey(G5_IDS.floor),
    ]);
    expect(screen.getByTestId('scene-layer-group')).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('токены двигаются кнопками; у края кнопки выключены', () => {
    const onSceneChange = vi.fn();
    renderPanel({ onSceneChange });
    const raider = row(tokenLayerKey(G5_IDS.enemyToken));
    fireEvent.click(
      raider.querySelector('[data-testid="scene-layer-move-forward"]')!,
    );
    expect(onSceneChange).toHaveBeenCalledTimes(1);
    expect(
      screen
        .getAllByTestId('scene-layer-token')
        .map((el) => el.dataset.tokenId),
    ).toEqual([G5_IDS.enemyToken, G5_IDS.hiddenToken, G5_IDS.pcToken]);
    expect(
      row(primitiveLayerKey(G5_IDS.label)).querySelector(
        '[data-testid="scene-layer-move-forward"]',
      ),
    ).toBeDisabled();
    expect(
      row(primitiveLayerKey(G5_IDS.label)).querySelector(
        '[data-testid="scene-layer-move-front"]',
      ),
    ).toBeDisabled();
    // После шага вперёд Raider — верхний токен: вперёд уже нельзя.
    expect(
      row(tokenLayerKey(G5_IDS.enemyToken)).querySelector(
        '[data-testid="scene-layer-move-forward"]',
      ),
    ).toBeDisabled();
    expect(
      row(tokenLayerKey(G5_IDS.enemyToken)).querySelector(
        '[data-testid="scene-layer-move-front"]',
      ),
    ).toBeDisabled();
    expect(
      row(tokenLayerKey(G5_IDS.hiddenToken)).querySelector(
        '[data-testid="scene-layer-move-forward"]',
      ),
    ).toBeEnabled();
    expect(
      row(tokenLayerKey(G5_IDS.pcToken)).querySelector(
        '[data-testid="scene-layer-move-backward"]',
      ),
    ).toBeDisabled();
  });

  it('readOnly: кнопки выключены, перемещения и клавиши ± не меняют сцену', () => {
    const onSceneChange = vi.fn();
    renderPanel({
      readOnly: true,
      initialSelection: { kind: 'primitive', ids: [G5_IDS.label] },
      onSceneChange,
    });
    const forward = row(primitiveLayerKey(G5_IDS.label)).querySelector(
      '[data-testid="scene-layer-move-forward"]',
    );
    expect(forward).toBeDisabled();
    const rowEl = row(primitiveLayerKey(G5_IDS.label));
    rowEl.focus();
    fireEvent.keyDown(rowEl, { key: 'ArrowDown' });
    const target = row(primitiveLayerKey(G5_IDS.ellipse));
    target.focus();
    fireEvent.keyDown(target, { key: '+', code: 'Equal' });
    expect(onSceneChange).not.toHaveBeenCalled();
    // Выбор в readOnly остаётся доступным: стрелка перевела его на эллипс.
    expect(row(primitiveLayerKey(G5_IDS.ellipse))).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });
});

describe('клавиатура', () => {
  it('стрелки/Home/End двигают активную строку и выбор', async () => {
    renderPanel();
    const labelRow = row(primitiveLayerKey(G5_IDS.label));
    labelRow.focus();
    fireEvent.keyDown(labelRow, { key: 'ArrowDown' });
    await waitFor(() =>
      expect(row(primitiveLayerKey(G5_IDS.ellipse))).toHaveAttribute(
        'aria-selected',
        'true',
      ),
    );
    expect(document.activeElement).toBe(row(primitiveLayerKey(G5_IDS.ellipse)));
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    await waitFor(() =>
      expect(row(tokenLayerKey(G5_IDS.pcToken))).toHaveAttribute(
        'aria-selected',
        'true',
      ),
    );
    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    await waitFor(() =>
      expect(row(primitiveLayerKey(G5_IDS.label))).toHaveAttribute(
        'aria-selected',
        'true',
      ),
    );
  });

  it('+ и − двигают выбранный слой, Alt+стрелки — тоже, Alt+Shift — в начало/конец', async () => {
    const onSceneChange = vi.fn();
    renderPanel({ onSceneChange });
    const ellipseRow = row(primitiveLayerKey(G5_IDS.ellipse));
    fireEvent.click(ellipseRow);
    expect(ellipseRow).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(ellipseRow, { key: '+', code: 'Equal' });
    expect(keys().slice(0, 2)).toEqual([
      primitiveLayerKey(G5_IDS.ellipse),
      primitiveLayerKey(G5_IDS.label),
    ]);
    const movedRow = row(primitiveLayerKey(G5_IDS.ellipse));
    movedRow.focus();
    fireEvent.keyDown(movedRow, { key: '-', code: 'Minus' });
    expect(keys().slice(0, 2)).toEqual([
      primitiveLayerKey(G5_IDS.label),
      primitiveLayerKey(G5_IDS.ellipse),
    ]);
    const backRow = row(primitiveLayerKey(G5_IDS.ellipse));
    backRow.focus();
    fireEvent.keyDown(backRow, {
      key: 'ArrowDown',
      altKey: true,
      shiftKey: true,
    });
    expect(keys().at(-1)).toBe(tokenLayerKey(G5_IDS.pcToken));
    expect(keys().indexOf(primitiveLayerKey(G5_IDS.ellipse))).toBeGreaterThan(
      keys().indexOf(primitiveLayerKey(G5_IDS.floor)),
    );
    const tokenRow = row(tokenLayerKey(G5_IDS.pcToken));
    fireEvent.click(tokenRow);
    tokenRow.focus();
    fireEvent.keyDown(tokenRow, { key: 'ArrowUp', altKey: true });
    expect(
      screen
        .getAllByTestId('scene-layer-token')
        .map((el) => el.dataset.tokenId),
    ).toEqual([G5_IDS.hiddenToken, G5_IDS.pcToken, G5_IDS.enemyToken]);
  });

  it('Space переключает выбор, Enter/ArrowLeft/ArrowRight сворачивают группу', async () => {
    const onSelect = vi.fn();
    renderPanel({ onSelect });
    const labelRow = row(primitiveLayerKey(G5_IDS.label));
    labelRow.focus();
    fireEvent.keyDown(labelRow, { key: ' ' });
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [G5_IDS.label],
    });
    fireEvent.click(row(primitiveLayerKey(G5_IDS.floor)));
    const labelAfter = row(primitiveLayerKey(G5_IDS.label));
    labelAfter.focus();
    fireEvent.keyDown(labelAfter, { key: ' ' });
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [G5_IDS.floor, G5_IDS.label],
    });

    const group = screen.getByTestId('scene-layer-group');
    group.focus();
    fireEvent.keyDown(group, { key: 'ArrowLeft' });
    expect(screen.getByTestId('scene-layer-group')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    fireEvent.keyDown(screen.getByTestId('scene-layer-group'), {
      key: 'ArrowRight',
    });
    expect(screen.getByTestId('scene-layer-group')).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    fireEvent.keyDown(screen.getByTestId('scene-layer-group'), {
      key: 'Enter',
    });
    expect(screen.getByTestId('scene-layer-group')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    // Повторный Enter разворачивает.
    fireEvent.keyDown(screen.getByTestId('scene-layer-group'), {
      key: 'Enter',
    });
    expect(screen.getByTestId('scene-layer-group')).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    // Из заголовка ArrowRight ведёт на первого участника.
    const groupAgain = screen.getByTestId('scene-layer-group');
    groupAgain.focus();
    fireEvent.keyDown(groupAgain, { key: 'ArrowRight' });
    await waitFor(() =>
      expect(document.activeElement).toBe(
        row(primitiveLayerKey(G5_IDS.southWall)),
      ),
    );
  });
});

describe('копирование/вставка, пустое состояние и лимиты', () => {
  it('кнопки копирования и вставки вызывают обработчики; копия ждёт выделения', () => {
    const onCopy = vi.fn();
    const onPaste = vi.fn();
    renderPanel({ onCopy, onPaste });
    const copy = screen.getByTestId('scene-copy-selection');
    expect(copy).toBeDisabled();
    expect(screen.getByTestId('scene-paste-selection')).toBeEnabled();
    fireEvent.click(row(primitiveLayerKey(G5_IDS.floor)));
    expect(copy).toBeEnabled();
    fireEvent.click(copy);
    fireEvent.click(screen.getByTestId('scene-paste-selection'));
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(onPaste).toHaveBeenCalledTimes(1);
  });

  it('пустая сцена показывает подсказку вместо дерева', () => {
    renderPanel({
      initialScene: g5LayersScene({ primitives: [], tokens: [] }),
    });
    expect(screen.getByTestId('scene-layers-empty')).toBeTruthy();
    expect(screen.queryByTestId('scene-layers-tree')).toBeNull();
  });

  it('держит 300 примитивов и 64 токена без потери строк', () => {
    const primitives = Array.from({ length: 300 }, (_, index) => ({
      id: `sp_${String(index).padStart(10, '0')}`,
      kind: 'rect' as const,
      role: 'floor' as const,
      opacity: 1,
      x: 1,
      y: 1,
      w: 1,
      h: 1,
    }));
    const tokens = Array.from({ length: 64 }, (_, index) => ({
      id: `tk_${String(index).padStart(10, '0')}`,
      kind: 'npc' as const,
      label: `Token ${index}`,
      x: 2,
      y: 2,
      size: 1 as const,
      visible: true,
      showHp: false,
    }));
    renderPanel({ initialScene: g5LayersScene({ primitives, tokens }) });
    expect(screen.getAllByTestId('scene-layer-row')).toHaveLength(300);
    expect(screen.getAllByTestId('scene-layer-token')).toHaveLength(64);
    expect(screen.getByTestId('scene-layers-objects-count')).toHaveTextContent(
      '300/300',
    );
    expect(screen.getByTestId('scene-layers-tokens-count')).toHaveTextContent(
      '64/64',
    );
  });
});
