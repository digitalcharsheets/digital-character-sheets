'use client';

import { useCallback, useEffect, useState } from 'react';

import type { DisplayViewMode } from '@/lib/parties/shared';
import { DESKTOP_MIN } from '@/lib/viewport';

export type { DisplayViewMode };

/**
 * Режим карты на публичном экране: на ТВ (>=1300 px) по умолчанию диорама,
 * на планшете/телефоне — плоская карта (D12). На ТВ доступны три
 * представления: плоское, «скос» и диорама; выбор устройства хранится только
 * в localStorage. ГМ из экрана ведения может переопределить вид на сессию
 * (`override` из payload): он побеждает локальный выбор, пока активен; снятие
 * переопределения возвращает управление ТВ. В API/данные стола выбор ТВ не
 * уходит.
 */
const DISPLAY_VIEW_STORAGE_KEY = 'dcs-display-view';

function isDioramaViewport(width: number): boolean {
  return width >= DESKTOP_MIN;
}

function isDisplayViewMode(value: unknown): value is DisplayViewMode {
  return value === 'flat' || value === 'skew' || value === 'diorama';
}

function resolveDisplayViewMode(
  wide: boolean,
  stored: string | null | undefined,
): DisplayViewMode {
  if (!wide) return 'flat';
  return isDisplayViewMode(stored) ? stored : 'diorama';
}

type ViewStorage = Pick<Storage, 'getItem' | 'setItem'>;

function readDisplayViewPreference(
  storage: ViewStorage | null | undefined,
): DisplayViewMode | null {
  try {
    const value = storage?.getItem(DISPLAY_VIEW_STORAGE_KEY);
    return isDisplayViewMode(value) ? value : null;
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
  /** Вид задан ГМ-переопределением; локальные кнопки заблокированы. */
  overridden: boolean;
  selectView: (mode: DisplayViewMode) => void;
}

export function useDisplayViewMode(
  override: DisplayViewMode | null = null,
): DisplayViewState {
  // До гидратации не знаем ширину: рисуем плоскую карту (она же fallback),
  // затем эффект выбирает локальный вид/переопределение на ТВ.
  const [localView, setLocalView] = useState<DisplayViewMode>('flat');
  const [wide, setWide] = useState(false);

  useEffect(() => {
    const apply = () => {
      const nextWide = isDioramaViewport(window.innerWidth);
      setWide(nextWide);
      setLocalView(
        resolveDisplayViewMode(
          nextWide,
          readDisplayViewPreference(window.localStorage),
        ),
      );
    };
    apply();
    window.addEventListener('resize', apply);
    return () => window.removeEventListener('resize', apply);
  }, []);

  const selectView = useCallback(
    (mode: DisplayViewMode) => {
      // Пока ГМ переопределил вид, локальный выбор не спорит с ним; вне
      // ТВ-ширины переключателя нет (D12).
      if (!wide || override !== null) return;
      writeDisplayViewPreference(mode, window.localStorage);
      setLocalView(mode);
    },
    [wide, override],
  );

  return {
    viewMode: !wide ? 'flat' : (override ?? localView),
    canChooseView: wide,
    overridden: wide && override !== null,
    selectView,
  };
}
