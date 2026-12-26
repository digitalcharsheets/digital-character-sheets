'use client';

import { useEffect, useLayoutEffect } from 'react';

/**
 * `useLayoutEffect` на сервере не выполняется и предупреждает React.
 * Движение токенов должно стартовать до первой отрисовки нового кадра,
 * поэтому в браузере нужен layout-эффект, а в SSR — его безопасная пара.
 */
export const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;
