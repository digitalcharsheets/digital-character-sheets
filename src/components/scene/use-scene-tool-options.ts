'use client';

import { useState } from 'react';

import type { SceneTokenKind, SceneTokenSize } from '@/lib/scene';

export interface SceneToolOptions {
  /** Размер текста новой метки: 0.5…3, по умолчанию 1. */
  labelSize: number;
  setLabelSize: (size: number) => void;
  /** Прозрачность новой метки: 0.05…1, по умолчанию 1. */
  labelOpacity: number;
  setLabelOpacity: (opacity: number) => void;
  /** Вид нового токена; по умолчанию враг — как раньше. */
  tokenKind: SceneTokenKind;
  setTokenKind: (kind: SceneTokenKind) => void;
  /** Размер нового токена в клетках: 1, 2 или 3. */
  tokenSize: SceneTokenSize;
  setTokenSize: (size: SceneTokenSize) => void;
  /** Замкнут ли контур новой кривой; по умолчанию да. */
  curveClosed: boolean;
  setCurveClosed: (closed: boolean) => void;
}

/**
 * Опции создания новых меток, токенов и кривой из второй строки тулбара.
 * Живут в контроллере, а не в канвасе: переключение инструмента не сбрасывает
 * выбранный размер/вид/замкнутость, а клик по карте читает их в момент
 * создания.
 */
export function useSceneToolOptions(): SceneToolOptions {
  const [labelSize, setLabelSize] = useState<number>(1);
  const [labelOpacity, setLabelOpacity] = useState<number>(1);
  const [tokenKind, setTokenKind] = useState<SceneTokenKind>('enemy');
  const [tokenSize, setTokenSize] = useState<SceneTokenSize>(1);
  const [curveClosed, setCurveClosed] = useState<boolean>(true);
  return {
    labelSize,
    setLabelSize,
    labelOpacity,
    setLabelOpacity,
    tokenKind,
    setTokenKind,
    tokenSize,
    setTokenSize,
    curveClosed,
    setCurveClosed,
  };
}
