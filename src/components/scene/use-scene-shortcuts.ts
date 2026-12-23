'use client';

import { useEffect } from 'react';

import {
  primitiveIdsOf,
  tokenIdsOf,
  translateSelectionInGrid,
  type SceneRecord,
} from '@/lib/scene';

import type { SceneSelection, SceneTool } from './scene-editor-types';

/**
 * ─── LANDMARK: SCENE SHORTCUTS ───────────────────────────────────────────
 * Горячие клавиши полноэкранного редактора: Ctrl+S/Z/Y/C/V/D/G, стрелки,
 * Delete и Esc. Вынесены из контроллера, чтобы сочетания оставались одним
 * местом, а компонент не разрастался. `readOnly` здесь означает «шорткаты
 * выключены»: контроллер передаёт сюда и закрытый полноэкранный редактор,
 * чтобы галерея и read-only просмотрщик не меняли сцену скрытно.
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
  selectAll,
  groupSelection,
  ungroupSelection,
  setTool,
  tool,
  scene,
  selection,
  setSelection,
  panelOpen = false,
}: {
  readOnly: boolean;
  saveNow: () => void;
  undoEdit: () => void;
  redoEdit: () => void;
  mutate: (next: SceneRecord) => void;
  deleteSelection: () => void;
  copySelection: () => void;
  /** Вставка асинхронна: системный буфер читается через Clipboard API. */
  pasteClipboard: () => void | Promise<void>;
  duplicateSelection: () => void;
  selectAll: () => void;
  groupSelection: () => void;
  ungroupSelection: () => void;
  setTool: (tool: SceneTool) => void;
  tool: SceneTool;
  scene: SceneRecord | null;
  selection: SceneSelection;
  setSelection: (selection: SceneSelection) => void;
  /**
   * Открытая панель свойств на планшете: Esc закрывает её первой, а не снимает
   * выделение/«руку» (это делает эффект полноэкранного редактора).
   */
  panelOpen?: boolean;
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
      const modifier = event.metaKey || event.ctrlKey;
      // Модальные окна, меню и открытая подсказка-поповер забирают клавиатуру
      // себе (включая Escape): Radix закрывает поповер сам, а выделение и
      // инструмент не должны реагировать на стрелки/Delete под ним.
      // Inline-редакторы и контур полигона обрабатывают Escape/Enter/Backspace
      // сами, поэтому им отдаём приоритет только в этих клавишах, а не во всех.
      if (
        document.querySelector(
          '[role="alertdialog"], [data-scene-context-menu], [data-info-tip-content][data-state="open"]',
        )
      ) {
        return;
      }
      // Сочетания — по `event.code`, а не `event.key`: в русской раскладке
      // физическая S даёт «ы», и Ctrl+S/Ctrl+Z переставали работать.
      // Сохранение работает и из поля ввода: иначе браузер открывал бы своё
      // «Сохранить страницу» вместо сохранения сцены.
      if (modifier && event.code === 'KeyS') {
        event.preventDefault();
        void saveNow();
        return;
      }
      if (editing) return;
      const inlineEditorOpen = document.querySelector(
        '[data-shape-editor], [data-label-editor]',
      );
      const polygonActive = document.querySelector(
        '[data-polygon-active="true"]',
      );
      if (event.key === 'Escape') {
        // Если отменять нечего, не перехватываем Esc: его обработает
        // глобальный выход из полноэкранного редактора, inline-редактор или
        // контур полигона. Открытая панель свойств на планшете — тоже верхний
        // слой: её закрывает эффект редактора, а не снятие выделения.
        if (inlineEditorOpen || polygonActive || panelOpen) return;
        if (!selection && tool !== 'hand') return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (tool === 'hand') setTool('select');
        else setSelection(null);
        return;
      }
      if (polygonActive) return;
      // При открытом inline-редакторе фигуры/метки разрешаем только историю:
      // Delete/стрелки/вставка относились бы к выделению под редактором.
      if (
        inlineEditorOpen &&
        !(modifier && (event.code === 'KeyZ' || event.code === 'KeyY'))
      ) {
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
      // Ctrl+G / Ctrl+Shift+G: группировка и разгруппировка. В полях ввода и
      // inline-редакторах сочетание не перехватываем (выше уже вышли), а
      // браузерный «найти далее» в открытом редакторе не нужен.
      if (modifier && event.code === 'KeyG') {
        event.preventDefault();
        if (event.shiftKey) ungroupSelection();
        else groupSelection();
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
        // Токены двигаются шагом 0.25 (сетка расстановки), смешанный набор с
        // фигурами — 0.5 (шаг геометрии сцены). Shift — пять шагов.
        const tokenOnly =
          selection !== null &&
          primitiveIdsOf(selection).length === 0 &&
          tokenIdsOf(selection).length > 0;
        const base = tokenOnly ? 0.25 : 0.5;
        const step = event.shiftKey ? base * 5 : base;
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
        void pasteClipboard();
      }
      if (modifier && event.code === 'KeyD') {
        event.preventDefault();
        duplicateSelection();
      }
      if (modifier && event.code === 'KeyA') {
        event.preventDefault();
        selectAll();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    copySelection,
    deleteSelection,
    duplicateSelection,
    groupSelection,
    mutate,
    panelOpen,
    pasteClipboard,
    readOnly,
    redoEdit,
    saveNow,
    scene,
    selectAll,
    selection,
    setTool,
    tool,
    undoEdit,
    ungroupSelection,
  ]);
}
