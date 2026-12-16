'use client';

import { useCallback, useEffect, useState } from 'react';

import { DESKTOP_MIN } from '@/lib/viewport';

/**
 * Режим карты на публичном экране: диорама по умолчанию на ТВ (>=1300 px) и
 * плоская карта на планшете/телефоне (D12). Выбор устройства хранится только
 * в localStorage — это настройка экрана, а не стола; в API и данные не уходит.
 * Плоская карта остаётся явным fallback-режимом на ТВ (D11/D17).
 */
export type DisplayViewMode = 'flat' | 'diorama';

const DISPLAY_VIEW_STORAGE_KEY = 'dcs-display-view';

function isDioramaViewport(width: number): boolean {
  return width >= DESKTOP_MIN;
}

function resolveDisplayViewMode(
  wide: boolean,
  stored: string | null | undefined,
): DisplayViewMode {
  if (!wide) return 'flat';
  return stored === 'flat' ? 'flat' : 'diorama';
}

type ViewStorage = Pick<Storage, 'getItem' | 'setItem'>;

function readDisplayViewPreference(
  storage: ViewStorage | null | undefined,
): DisplayViewMode | null {
  try {
    const value = storage?.getItem(DISPLAY_VIEW_STORAGE_KEY);
    return value === 'flat' || value === 'diorama' ? value : null;
  } catch {
    return null;
  }
}

function writeDisplayViewPreference(
  mode: DisplayViewMode,
  storage: ViewStorage | null | undefined,
): void {
  try {
    storage?.setItem(DISPLAY_VIEW_STORAGE_KEY, mode);
  } catch {
    // Приватный режим/запрет storage: режим остаётся на текущую сессию.
  }
}

interface DisplayViewState {
  viewMode: DisplayViewMode;
  /** Показывать ли переключатель: только на ТВ-ширине (D12). */
  canChooseView: boolean;
  toggleView: () => void;
}

export function useDisplayViewMode(): DisplayViewState {
  // До гидратации не знаем ширину: рисуем плоскую карту (она же fallback),
  // затем эффект выбирает диораму на ТВ или оставляет плоскость на планшете.
  const [viewMode, setViewMode] = useState<DisplayViewMode>('flat');
  const [canChooseView, setCanChooseView] = useState(false);

  useEffect(() => {
    const apply = () => {
      const wide = isDioramaViewport(window.innerWidth);
      setCanChooseView(wide);
      setViewMode(
        resolveDisplayViewMode(
          wide,
          readDisplayViewPreference(window.localStorage),
        ),
      );
    };
    apply();
    window.addEventListener('resize', apply);
    return () => window.removeEventListener('resize', apply);
  }, []);

  const toggleView = useCallback(() => {
    setViewMode((current) => {
      // Вне ТВ-ширины переключателя нет; вызов из старого обработчика не
      // должен включать диораму на планшете/телефоне (D12).
      if (!canChooseView) return current;
      const next: DisplayViewMode = current === 'diorama' ? 'flat' : 'diorama';
      writeDisplayViewPreference(next, window.localStorage);
      return next;
    });
  }, [canChooseView]);

  return { viewMode, canChooseView, toggleView };
}
