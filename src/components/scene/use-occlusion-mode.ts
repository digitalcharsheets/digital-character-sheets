'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  DEFAULT_OCCLUSION_MODE,
  OCCLUSION_STORAGE_KEY,
  type OcclusionMode,
} from '@/lib/scene';

/**
 * ─── LANDMARK: OCCLUSION MODE ─────────────────────────────────────────────
 * Режим перекрытий (D68) — локальная настройка устройства, а не состояние
 * стола: ТВ, планшет, редактор и просмотрщик игрока читают один и тот же
 * ключ `localStorage`. `tactical` (по умолчанию) срезает стены и показывает
 * токены за ними призраками; `cinematic` оставляет стены сплошными и
 * поднимает только выбранный/наведённый токен. В API и `party.json` режим не
 * уходит: это способ отрисовки, а не данные сцены.
 *
 * До гидратации сохранённый выбор неизвестен, поэтому первый рендер всегда
 * `tactical` — SSR-разметка и первый кадр ТВ совпадают; эффект дочитывает
 * localStorage. `readOcclusionMode`/`writeOcclusionMode` вынесены чистыми,
 * чтобы тесты проверяли битый/недоступный storage без рендера.
 *
 * Ключ и тип принадлежат ядру сцен (`occlusion.ts`): тот же режим читают
 * рендереры, поэтому реэкспорт держит один источник истины.
 */
export {
  DEFAULT_OCCLUSION_MODE as OCCLUSION_MODE_DEFAULT,
  OCCLUSION_STORAGE_KEY,
} from '@/lib/scene';
export type { OcclusionMode } from '@/lib/scene';

export type OcclusionStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function isOcclusionMode(value: unknown): value is OcclusionMode {
  return value === 'tactical' || value === 'cinematic';
}

export function readOcclusionMode(
  storage: OcclusionStorage | null | undefined,
): OcclusionMode {
  try {
    const value = storage?.getItem(OCCLUSION_STORAGE_KEY);
    return isOcclusionMode(value) ? value : DEFAULT_OCCLUSION_MODE;
  } catch {
    return DEFAULT_OCCLUSION_MODE;
  }
}

export function writeOcclusionMode(
  mode: OcclusionMode,
  storage: OcclusionStorage | null | undefined,
): void {
  try {
    storage?.setItem(OCCLUSION_STORAGE_KEY, mode);
  } catch {
    // Приватный режим или запрет storage: режим остаётся на текущую сессию.
  }
}

export interface OcclusionModeState {
  mode: OcclusionMode;
  setMode: (mode: OcclusionMode) => void;
  toggle: () => void;
}

export function useOcclusionMode(): OcclusionModeState {
  // Первый рендер (в том числе SSR) — тактический; эффект читает устройство.
  const [mode, setModeState] = useState<OcclusionMode>(DEFAULT_OCCLUSION_MODE);

  useEffect(() => {
    setModeState(readOcclusionMode(window.localStorage));
  }, []);

  const setMode = useCallback((next: OcclusionMode) => {
    if (!isOcclusionMode(next)) return;
    writeOcclusionMode(next, window.localStorage);
    setModeState(next);
  }, []);

  // Пишем в storage в обработчике, а не внутри setState-апдейтера: побочный
  // эффект в апдейтере сработал бы дважды в StrictMode.
  const toggle = useCallback(() => {
    const next: OcclusionMode = mode === 'cinematic' ? 'tactical' : 'cinematic';
    writeOcclusionMode(next, window.localStorage);
    setModeState(next);
  }, [mode]);

  return { mode, setMode, toggle };
}
