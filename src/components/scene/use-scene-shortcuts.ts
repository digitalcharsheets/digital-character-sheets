'use client';

import { useEffect } from 'react';

import { translateSelectionInGrid, type SceneRecord } from '@/lib/scene';

import type { SceneSelection, SceneTool } from './scene-editor-types';

/**
 * ─── LANDMARK: SCENE SHORTCUTS ───────────────────────────────────────────
 * Горячие клавиши полноэкранного редактора: Ctrl+S/Z/Y/C/V/D, стрелки,
 * Delete и Esc. Вынесены из контроллера, чтобы сочетания оставались одним
 * местом, а компонент не разрастался.
 */
export function useSceneShortcuts({
  readOnly,
  saveNow,
  undoEdit,
  redoEdit,
  mutate,
  deleteSelection,
  copySelection,
  pasteClipboard,
  duplicateSelection,
  setTool,
  tool,
  scene,
  selection,
  setSelection,
}: {
  readOnly: boolean;
  saveNow: () => void;
  undoEdit: () => void;
  redoEdit: () => void;
  mutate: (next: SceneRecord) => void;
  deleteSelection: () => void;
  copySelection: () => void;
  pasteClipboard: () => void;
  duplicateSelection: () => void;
  setTool: (tool: SceneTool) => void;
  tool: SceneTool;
  scene: SceneRecord | null;
  selection: SceneSelection;
  setSelection: (selection: SceneSelection) => void;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (readOnly) return;
      const target = event.target as HTMLElement | null;
      const editing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (editing) return;
      // Внутренние окна и незавершённые инструменты имеют приоритет над
      // снятием выделения: иначе Esc закроет не то состояние.
      if (
        document.querySelector(
          '[role="alertdialog"], [data-shape-editor], [data-label-editor], [data-polygon-active="true"], [data-scene-context-menu]',
        )
      ) {
        return;
      }
      const modifier = event.metaKey || event.ctrlKey;
      // Сочетания — по `event.code`, а не `event.key`: в русской раскладке
      // физическая S даёт «ы», и Ctrl+S/Ctrl+Z переставали работать.
      if (modifier && event.code === 'KeyS') {
        event.preventDefault();
        void saveNow();
        return;
      }
      if (modifier && event.code === 'KeyZ') {
        event.preventDefault();
        if (event.shiftKey) redoEdit();
        else undoEdit();
        return;
      }
      if (modifier && event.code === 'KeyY') {
        event.preventDefault();
        redoEdit();
        return;
      }
      if (
        selection &&
        scene &&
        (event.key === 'ArrowLeft' ||
          event.key === 'ArrowRight' ||
          event.key === 'ArrowUp' ||
          event.key === 'ArrowDown')
      ) {
        event.preventDefault();
        const step = event.shiftKey ? 2.5 : 0.5;
        const dx =
          event.key === 'ArrowLeft'
            ? -step
            : event.key === 'ArrowRight'
              ? step
              : 0;
        const dy =
          event.key === 'ArrowUp'
            ? -step
            : event.key === 'ArrowDown'
              ? step
              : 0;
        mutate(translateSelectionInGrid(scene, selection, dx, dy));
        return;
      }
      if (event.key === 'Escape') {
        // Если отменять нечего, не перехватываем Esc: его обработает
        // глобальный выход из полноэкранного редактора.
        if (!selection && tool !== 'hand') return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (tool === 'hand') setTool('select');
        else setSelection(null);
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (!selection || !scene) return;
        event.preventDefault();
        deleteSelection();
      }
      if (modifier && event.code === 'KeyC') {
        event.preventDefault();
        copySelection();
      }
      if (modifier && event.code === 'KeyV') {
        event.preventDefault();
        pasteClipboard();
      }
      if (modifier && event.code === 'KeyD') {
        event.preventDefault();
        duplicateSelection();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    copySelection,
    deleteSelection,
    duplicateSelection,
    mutate,
    pasteClipboard,
    readOnly,
    redoEdit,
    saveNow,
    scene,
    selection,
    setTool,
    tool,
    undoEdit,
  ]);
}
