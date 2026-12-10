'use client';

import { useEffect, useState } from 'react';

import type { AnyGameModule } from '@/games/registry-meta';

/**
 * Ленивый движок редакции для одного `systemId`: динамический импорт держит
 * реестр вне статического графа страницы. Несколько подряд идущих рендеров
 * с тем же id переиспользуют загруженный модуль.
 *
 * `undefined` — ещё грузится (или systemId нет); вызывающий обязан иметь
 * metadata-путь для «плагин отсутствует», а не ждать движок.
 */
export function useGameModule(systemId: string | undefined): {
  gameModule: AnyGameModule | undefined;
  engineLoading: boolean;
} {
  const [state, setState] = useState<{
    systemId: string | undefined;
    gameModule: AnyGameModule | undefined;
  }>({ systemId: undefined, gameModule: undefined });

  useEffect(() => {
    let active = true;
    if (!systemId) {
      setState({ systemId: undefined, gameModule: undefined });
      return;
    }
    void import('@/games/registry-meta')
      .then((meta) => meta.loadGameModule(systemId))
      .then((loaded) => {
        if (active) setState({ systemId, gameModule: loaded });
      })
      .catch((error: unknown) => {
        console.error(
          `[engine] не удалось загрузить движок ${systemId}:`,
          error,
        );
        if (active) setState({ systemId, gameModule: undefined });
      });
    return () => {
      active = false;
    };
  }, [systemId]);

  return {
    gameModule: state.systemId === systemId ? state.gameModule : undefined,
    engineLoading: Boolean(systemId) && state.systemId !== systemId,
  };
}
