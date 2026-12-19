'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';

import type { SceneSelection } from '@/components/scene/scene-editor-types';
import { toggleGroupInSelection } from '@/components/scene/scene-group-selection';
import {
  primitiveIdsOf,
  selectionFromIds,
  toggleTokenInSelection,
  tokenIdsOf,
  type SceneRecord,
} from '@/lib/scene';

import {
  buildLayerBlocks,
  buildLayerFocusRows,
  canMoveLayerRow,
  groupLayerKey,
  moveLayers,
  rangeLayerSelection,
  rowBlockSelection,
  rowMatchesSelection,
  rowPlainSelection,
  rowTarget,
  type LayerBlock,
  type LayerFocusRow,
  type LayerMoveDirection,
} from './scene-layer-model';

/**
 * ─── LANDMARK: SCENE LAYERS HOOK ──────────────────────────────────────────
 * Состояние и обработчики панели слоёв (G5.1): свёрнутые группы, активная
 * строка (roving tabindex), клики/диапазоны, клавиатура, перемещение блоков и
 * прокрутка выбранной строки в вид. Чистая модель z-порядка и блоков —
 * в `scene-layer-model.ts`; разметку рисует `SceneLayersPanel`.
 *
 * Клавиатура: стрелки/Home/End двигают активную строку, Space переключает
 * выбор, Enter на группе сворачивает её, `+`/`−` и Alt+стрелки двигают слой,
 * Alt+Shift+стрелки — в начало/конец. Один вызов — одна мутация (один undo).
 */

const ROW_SELECTOR = '[data-layer-key]';

export interface SceneLayersOptions {
  scene: SceneRecord;
  selection: SceneSelection;
  readOnly?: boolean;
  onSceneChange: (next: SceneRecord) => void;
  onSelect: (selection: SceneSelection) => void;
}

/**
 * Состояние и обработчики панели слоёв: свёрнутые группы, активная строка
 * (roving tabindex), клики/диапазоны, клавиатура, перемещение блоков и
 * прокрутка выбранной строки в вид. Разметку рисует `SceneLayersPanel`.
 */
export function useSceneLayers({
  scene,
  selection,
  readOnly = false,
  onSceneChange,
  onSelect,
}: SceneLayersOptions) {
  const treeRef = useRef<HTMLDivElement | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(
    () => new Set<string>(),
  );
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [anchorKey, setAnchorKey] = useState<string | null>(null);

  const blocks = useMemo(() => buildLayerBlocks(scene), [scene]);
  const focusRows = useMemo(
    () => buildLayerFocusRows(scene, blocks, collapsed),
    [blocks, collapsed, scene],
  );
  const selectedPrimitives = useMemo(
    () => new Set(primitiveIdsOf(selection)),
    [selection],
  );
  const selectedTokens = useMemo(
    () => new Set(tokenIdsOf(selection)),
    [selection],
  );
  const selectedFocusRow = useMemo(
    () =>
      focusRows.find(
        (row) =>
          row.kind !== 'group' &&
          rowMatchesSelection(row, selectedPrimitives, selectedTokens),
      ) ??
      focusRows.find(
        (row) =>
          row.kind === 'group' &&
          rowMatchesSelection(row, selectedPrimitives, selectedTokens),
      ) ??
      null,
    [focusRows, selectedPrimitives, selectedTokens],
  );
  const activeRowKey = useMemo(() => {
    if (activeKey !== null && focusRows.some((row) => row.key === activeKey)) {
      return activeKey;
    }
    return selectedFocusRow?.key ?? focusRows[0]?.key ?? null;
  }, [activeKey, focusRows, selectedFocusRow]);
  const resolvedAnchorKey = useMemo(() => {
    if (
      anchorKey !== null &&
      focusRows.some(
        (row) =>
          row.key === anchorKey &&
          rowMatchesSelection(row, selectedPrimitives, selectedTokens),
      )
    ) {
      return anchorKey;
    }
    return selectedFocusRow?.key ?? activeRowKey;
  }, [
    activeRowKey,
    anchorKey,
    focusRows,
    selectedFocusRow,
    selectedPrimitives,
    selectedTokens,
  ]);

  // Выбор с канваса/тулбара прокручивает панель к строке: иначе при 300
  // примитивах выбранный объект остаётся за кадром.
  useEffect(() => {
    if (!selectedFocusRow) return;
    const root = treeRef.current;
    const element = root?.querySelector<HTMLElement>(
      `[data-layer-key="${selectedFocusRow.key}"]`,
    );
    if (element && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'nearest' });
    }
  }, [collapsed, scene.id, selectedFocusRow]);

  const focusRowElement = useCallback((key: string) => {
    const root = treeRef.current;
    const element = root?.querySelector<HTMLElement>(
      `[data-layer-key="${key}"]`,
    );
    if (!element) return;
    element.focus();
    if (typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'nearest' });
    }
  }, []);

  const toggleGroup = useCallback((groupId: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }, []);

  const expandGroup = useCallback((groupId: string) => {
    setCollapsed((current) => {
      if (!current.has(groupId)) return current;
      const next = new Set(current);
      next.delete(groupId);
      return next;
    });
  }, []);

  const collapseGroup = useCallback(
    (groupId: string) => {
      setCollapsed((current) => {
        if (current.has(groupId)) return current;
        const next = new Set(current);
        next.add(groupId);
        return next;
      });
      setActiveKey((current) => {
        if (current === null) return current;
        const row = focusRows.find((item) => item.key === current);
        return row?.kind === 'primitive' && row.groupId === groupId
          ? groupLayerKey(groupId)
          : current;
      });
      setAnchorKey((current) => {
        if (current === null) return current;
        const row = focusRows.find((item) => item.key === current);
        return row?.kind === 'primitive' && row.groupId === groupId
          ? groupLayerKey(groupId)
          : current;
      });
    },
    [focusRows],
  );

  const applyPlainSelect = useCallback(
    (row: LayerFocusRow) => {
      onSelect(rowPlainSelection(scene, row));
    },
    [onSelect, scene],
  );

  const applyToggleSelect = useCallback(
    (row: LayerFocusRow) => {
      if (row.kind === 'token') {
        onSelect(toggleTokenInSelection(selection, row.token?.id ?? ''));
        return;
      }
      if (row.kind === 'group') {
        onSelect(
          toggleGroupInSelection(
            scene,
            selection,
            row.block?.ids[0] ?? row.primitiveIds[0] ?? '',
            false,
          ),
        );
        return;
      }
      onSelect(
        toggleGroupInSelection(
          scene,
          selection,
          row.primitive?.id ?? row.primitiveIds[0] ?? '',
          true,
        ),
      );
    },
    [onSelect, scene, selection],
  );

  const applyRangeSelect = useCallback(
    (targetKey: string, additive: boolean) => {
      const anchor = resolvedAnchorKey ?? targetKey;
      const range = rangeLayerSelection(focusRows, anchor, targetKey);
      if (!range) return;
      if (!additive) {
        onSelect(selectionFromIds(range.primitiveIds, range.tokenIds));
        return;
      }
      onSelect(
        selectionFromIds(
          [...new Set([...primitiveIdsOf(selection), ...range.primitiveIds])],
          [...new Set([...tokenIdsOf(selection), ...range.tokenIds])],
        ),
      );
    },
    [onSelect, resolvedAnchorKey, focusRows, selection],
  );

  const handleRowClick = useCallback(
    (event: ReactMouseEvent<HTMLElement>, row: LayerFocusRow) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('button, a, input, select, textarea')) return;
      // Клик по вложенной строке участника группы не должен всплывать до
      // заголовка группы и перезаписывать выбор всей группой.
      const clickedRow = target?.closest<HTMLElement>(ROW_SELECTOR);
      if (clickedRow && clickedRow.dataset.layerKey !== row.key) return;
      setActiveKey(row.key);
      // Клик по строке делает её активной для клавиатуры: без фокуса
      // Home/End/стрелки после мыши уходили в body и не работали.
      focusRowElement(row.key);
      if (event.shiftKey) {
        event.preventDefault();
        applyRangeSelect(row.key, event.ctrlKey || event.metaKey);
        return;
      }
      setAnchorKey(row.key);
      if (event.ctrlKey || event.metaKey) {
        applyToggleSelect(row);
      } else {
        applyPlainSelect(row);
      }
    },
    [applyPlainSelect, applyRangeSelect, applyToggleSelect, focusRowElement],
  );

  const moveRow = useCallback(
    (row: LayerFocusRow, direction: LayerMoveDirection) => {
      if (readOnly) return;
      const next = moveLayers(scene, rowTarget(row), direction);
      if (next === scene) return;
      onSceneChange(next);
      onSelect(rowBlockSelection(row));
      setActiveKey(row.key);
      setAnchorKey(row.key);
    },
    [onSceneChange, onSelect, readOnly, scene],
  );

  const moveActiveRow = useCallback(
    (row: LayerFocusRow, direction: LayerMoveDirection) => {
      if (readOnly) return;
      const selectedHere = rowMatchesSelection(
        row,
        selectedPrimitives,
        selectedTokens,
      );
      let target = rowTarget(row);
      if (selectedHere) {
        target = {
          primitiveIds: primitiveIdsOf(selection),
          tokenIds: tokenIdsOf(selection),
        };
      } else {
        onSelect(rowBlockSelection(row));
      }
      const next = moveLayers(scene, target, direction);
      if (next === scene) return;
      onSceneChange(next);
      setActiveKey(row.key);
      setAnchorKey(row.key);
    },
    [
      onSceneChange,
      onSelect,
      readOnly,
      scene,
      selectedPrimitives,
      selectedTokens,
      selection,
    ],
  );

  const canMoveRow = useCallback(
    (row: LayerFocusRow, direction: LayerMoveDirection): boolean =>
      !readOnly && canMoveLayerRow(scene, blocks, row, direction),
    [blocks, readOnly, scene],
  );

  const moveDirectionForKey = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>): LayerMoveDirection | null => {
      const alt = event.altKey;
      const shift = event.shiftKey;
      if (
        event.code === 'Equal' ||
        event.code === 'NumpadAdd' ||
        event.key === '+' ||
        event.key === '='
      ) {
        return 'forward';
      }
      if (
        event.code === 'Minus' ||
        event.code === 'NumpadSubtract' ||
        event.key === '-' ||
        event.key === '_'
      ) {
        return 'backward';
      }
      if (alt && event.key === 'ArrowUp') {
        return shift ? 'front' : 'forward';
      }
      if (alt && event.key === 'ArrowDown') {
        return shift ? 'back' : 'backward';
      }
      return null;
    },
    [],
  );

  const handleTreeKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement | null;
      const rowElement = target?.closest<HTMLElement>(ROW_SELECTOR);
      const rowKey = rowElement?.dataset.layerKey;
      const row = rowKey
        ? focusRows.find((item) => item.key === rowKey)
        : undefined;
      if (!row) return;
      const onControl =
        target !== null &&
        target.closest('button, a, input, select, textarea') !== null;
      const direction = moveDirectionForKey(event);
      if (direction) {
        if (onControl) return;
        event.preventDefault();
        moveActiveRow(row, direction);
        return;
      }
      const focusAndSelect = (next: LayerFocusRow): void => {
        setActiveKey(next.key);
        if (event.shiftKey) {
          applyRangeSelect(next.key, event.ctrlKey || event.metaKey);
        } else if (!(event.ctrlKey || event.metaKey)) {
          setAnchorKey(next.key);
          applyPlainSelect(next);
        }
        window.setTimeout(() => focusRowElement(next.key), 0);
      };
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const currentIndex = focusRows.findIndex(
          (item) => item.key === row.key,
        );
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const nextIndex = Math.max(
          0,
          Math.min(focusRows.length - 1, currentIndex + delta),
        );
        const next = focusRows[nextIndex];
        if (!next) return;
        focusAndSelect(next);
        return;
      }
      if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        const next = event.key === 'Home' ? focusRows[0] : focusRows.at(-1);
        if (!next) return;
        focusAndSelect(next);
        return;
      }
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        if (row.kind === 'group' && row.groupId !== undefined) {
          event.preventDefault();
          if (event.key === 'ArrowLeft') {
            collapseGroup(row.groupId);
          } else if (collapsed.has(row.groupId)) {
            expandGroup(row.groupId);
          } else {
            const first = focusRows.find(
              (item) => item.blockKey === row.key && item.kind === 'primitive',
            );
            if (first) {
              setActiveKey(first.key);
              window.setTimeout(() => focusRowElement(first.key), 0);
            }
          }
          return;
        }
        if (
          row.kind === 'primitive' &&
          row.groupId !== undefined &&
          event.key === 'ArrowLeft'
        ) {
          event.preventDefault();
          const groupKey = groupLayerKey(row.groupId);
          setActiveKey(groupKey);
          window.setTimeout(() => focusRowElement(groupKey), 0);
        }
        return;
      }
      if (event.key === ' ' || event.key === 'Enter') {
        if (onControl) return;
        event.preventDefault();
        if (
          event.key === 'Enter' &&
          row.kind === 'group' &&
          row.groupId !== undefined
        ) {
          toggleGroup(row.groupId);
          window.setTimeout(() => focusRowElement(row.key), 0);
          return;
        }
        if (event.key === 'Enter') {
          setAnchorKey(row.key);
          applyPlainSelect(row);
          setActiveKey(row.key);
          return;
        }
        applyToggleSelect(row);
        setAnchorKey(row.key);
        setActiveKey(row.key);
      }
    },
    [
      applyPlainSelect,
      applyRangeSelect,
      applyToggleSelect,
      collapsed,
      collapseGroup,
      expandGroup,
      focusRowElement,
      focusRows,
      moveActiveRow,
      moveDirectionForKey,
      toggleGroup,
    ],
  );

  const rowApi: SceneLayersRowApi = {
    focusRows,
    collapsed,
    rowSelected: (row) =>
      rowMatchesSelection(row, selectedPrimitives, selectedTokens),
    blockState: (block) => {
      const hits = block.ids.filter((id) => selectedPrimitives.has(id)).length;
      if (hits === 0) return 'none';
      return hits === block.ids.length ? 'all' : 'partial';
    },
    toggleGroup,
    onRowClick: handleRowClick,
    onRowFocus: (row, event) => {
      const target = event?.target as HTMLElement | null;
      const focusedRow = target?.closest<HTMLElement>(ROW_SELECTOR);
      if (focusedRow && focusedRow.dataset.layerKey !== row.key) return;
      setActiveKey(row.key);
    },
    moveRow,
    canMoveRow,
  };

  return {
    treeRef,
    rowApi,
    blocks,
    focusRows,
    collapsed,
    activeRowKey,
    selectedPrimitives,
    selectedTokens,
    onTreeKeyDown: handleTreeKeyDown,
  };
}

/** Часть API панели для строк: без ref на дерево, чтобы её можно было передавать вниз. */
export interface SceneLayersRowApi {
  focusRows: LayerFocusRow[];
  collapsed: ReadonlySet<string>;
  rowSelected: (row: LayerFocusRow) => boolean;
  blockState: (block: LayerBlock) => 'none' | 'partial' | 'all';
  toggleGroup: (groupId: string) => void;
  onRowClick: (event: ReactMouseEvent<HTMLElement>, row: LayerFocusRow) => void;
  onRowFocus: (row: LayerFocusRow, event?: FocusEvent) => void;
  moveRow: (row: LayerFocusRow, direction: LayerMoveDirection) => void;
  canMoveRow: (row: LayerFocusRow, direction: LayerMoveDirection) => boolean;
}
