// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  groupLayerKey,
  primitiveLayerKey,
  tokenLayerKey,
} from '@/components/scene/scene-layer-model';

import { G5_IDS } from '@tests/support/scene-g5-fixtures';
import {
  installScrollSpy,
  keys,
  renderPanel,
  row,
  scrollSpy,
} from '@tests/support/scene-layers-harness';

/**
 * Панель слоёв (G5.1) в jsdom: список сверху вниз (группа блоком, токены
 * секцией), выбор строки ↔ выделение (обычный, Ctrl/Cmd, Shift-диапазон),
 * сворачивание группы и прокрутка выбранной строки в вид.
 */

beforeAll(installScrollSpy);
afterEach(() => {
  cleanup();
  scrollSpy.mockReset();
});

describe('список слоёв и выбор', () => {
  it('показывает объекты сверху вниз, группу блоком и токены секцией', () => {
    renderPanel();
    const rows = screen.getAllByTestId('scene-layer-row');
    expect(rows.map((element) => element.dataset.layerKey)).toEqual([
      primitiveLayerKey(G5_IDS.label),
      primitiveLayerKey(G5_IDS.ellipse),
      primitiveLayerKey(G5_IDS.southWall),
      primitiveLayerKey(G5_IDS.northWall),
      primitiveLayerKey(G5_IDS.floor),
    ]);
    expect(rows.map((element) => element.textContent)).toEqual([
      'Altar · Label',
      'Decor · Dais',
      'Wall · South wall',
      'Wall · North wall',
      'Floor · Hall',
    ]);
    const group = screen.getByTestId('scene-layer-group');
    expect(group).toHaveAttribute('aria-expanded', 'true');
    expect(group.textContent).toContain('Group (2)');
    expect(group.textContent).toContain('South wall');
    expect(group.textContent).toContain('North wall');
    expect(screen.getAllByTestId('scene-layer-token')).toHaveLength(3);
    expect(
      screen.getAllByTestId('scene-layer-token').map((el) => el.textContent),
    ).toEqual(['Hidden scout · Enemy', 'Raider · Enemy', 'Mira · Player']);
    expect(screen.getByTestId('scene-layers-objects-count')).toHaveTextContent(
      '5/300',
    );
    expect(screen.getByTestId('scene-layers-tokens-count')).toHaveTextContent(
      '3/64',
    );
    expect(screen.getByTestId('scene-layers-tree')).toHaveAttribute(
      'aria-multiselectable',
      'true',
    );
    expect(screen.getByRole('tree', { name: 'Scene layers' })).toBeTruthy();
  });

  it('обычный клик: фигура, группа целиком и токен; выбор с канваса виден', () => {
    const onSelect = vi.fn();
    renderPanel({ onSelect });
    fireEvent.click(screen.getByText('Altar'));
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [G5_IDS.label],
    });
    expect(row(primitiveLayerKey(G5_IDS.label))).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.click(screen.getByText(/South wall/));
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [G5_IDS.northWall, G5_IDS.southWall],
    });
    expect(screen.getByTestId('scene-layer-group')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(row(primitiveLayerKey(G5_IDS.northWall))).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.click(screen.getByText('Mira'));
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'token',
      id: G5_IDS.pcToken,
    });
    expect(row(tokenLayerKey(G5_IDS.pcToken))).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('Ctrl/Cmd-клик переключает один элемент, Shift-клик выбирает диапазон', () => {
    const onSelect = vi.fn();
    renderPanel({ onSelect });
    fireEvent.click(row(primitiveLayerKey(G5_IDS.floor)));
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [G5_IDS.floor],
    });
    fireEvent.click(screen.getByText('Altar'), { ctrlKey: true });
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [G5_IDS.floor, G5_IDS.label],
    });
    // Ctrl-клик по участнику группы — только он, заголовок группы частичный.
    fireEvent.click(row(primitiveLayerKey(G5_IDS.floor)));
    fireEvent.click(row(primitiveLayerKey(G5_IDS.northWall)), {
      ctrlKey: true,
    });
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [G5_IDS.floor, G5_IDS.northWall],
    });
    expect(screen.getByTestId('scene-layer-group')).toHaveAttribute(
      'data-partial',
      'true',
    );
    // Shift-клик от пола до метки берёт группу целиком и все строки между.
    fireEvent.click(row(primitiveLayerKey(G5_IDS.floor)));
    fireEvent.click(row(primitiveLayerKey(G5_IDS.label)), { shiftKey: true });
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [
        G5_IDS.label,
        G5_IDS.ellipse,
        G5_IDS.northWall,
        G5_IDS.southWall,
        G5_IDS.floor,
      ],
    });
    // Ctrl+Shift-клик добавляет диапазон к текущему выделению: якорь — пол,
    // цель — токен Mira, поэтому к фигурам добавляются все токены.
    fireEvent.click(row(tokenLayerKey(G5_IDS.pcToken)), {
      shiftKey: true,
      ctrlKey: true,
    });
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'mixed',
      primitiveIds: [
        G5_IDS.label,
        G5_IDS.ellipse,
        G5_IDS.northWall,
        G5_IDS.southWall,
        G5_IDS.floor,
      ],
      tokenIds: [G5_IDS.hiddenToken, G5_IDS.enemyToken, G5_IDS.pcToken],
    });
  });

  it('выбор с канваса подсвечивает строку и прокручивает её в вид', () => {
    renderPanel({
      initialSelection: { kind: 'primitive', ids: [G5_IDS.floor] },
    });
    expect(row(primitiveLayerKey(G5_IDS.floor))).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(scrollSpy).toHaveBeenCalled();
  });

  it('группа сворачивается и разворачивается, участники скрываются', () => {
    renderPanel();
    const group = screen.getByTestId('scene-layer-group');
    fireEvent.click(screen.getByTestId('scene-layer-group-toggle'));
    expect(group).toHaveAttribute('aria-expanded', 'false');
    expect(keys()).toEqual([
      primitiveLayerKey(G5_IDS.label),
      primitiveLayerKey(G5_IDS.ellipse),
      groupLayerKey(G5_IDS.group),
      primitiveLayerKey(G5_IDS.floor),
      tokenLayerKey(G5_IDS.hiddenToken),
      tokenLayerKey(G5_IDS.enemyToken),
      tokenLayerKey(G5_IDS.pcToken),
    ]);
    fireEvent.click(screen.getByTestId('scene-layer-group-toggle'));
    expect(keys()).toContain(primitiveLayerKey(G5_IDS.northWall));
  });
});
