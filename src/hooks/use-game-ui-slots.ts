'use client';

import { useEffect, useState } from 'react';

import type { GameUiSlots } from '@/games/types';

/**
 * ─── LANDMARK: USE_GAME_UI_SLOTS ───────────────────────────────────────────
 * Ленивая загрузка UI-слотов плагина по `systemId` (этап 3). Пока чанк не
 * приехал (или если он упал), хост рисует нейтральные fallback-варианты:
 * шапка, карточка и сайдбар остаются рабочими.
 *
 * Реестр грузится динамическим импортом: статический `@/games/registry` тянул
 * бы движки всех редакций в entry графа шапки, даже когда слоты не нужны.
 */
export function useGameUiSlots(
  systemId: string | undefined,
): GameUiSlots<any> | undefined {
  const [slots, setSlots] = useState<GameUiSlots<any> | undefined>();

  useEffect(() => {
    if (!systemId) {
      setSlots(undefined);
      return;
    }
    let active = true;
    void import('@/games/registry')
      .then(async (registry) => {
        const cached = registry.getLoadedGameUiSlots(systemId);
        if (cached) {
          if (active) setSlots(cached);
          return;
        }
        const loaded = await registry.loadGameUiSlots(systemId);
        if (active) setSlots(loaded);
      })
      .catch((error: unknown) => {
        console.error(
          `[plugins] не удалось загрузить UI-слоты ${systemId}:`,
          error,
        );
      });
    return () => {
      active = false;
    };
  }, [systemId]);

  return slots;
}

/**
 * Слоты всех зарегистрированных плагинов (страницы-«хабы» вроде массового
 * редактора, которым нужны таблицы каждой игры). Возвращает карту `systemId`
 * → слоты; отсутствующие записи означают «ещё грузится»/«слот не задан».
 */
export function useAllGameUiSlots(): Record<string, GameUiSlots<any>> {
  const [slots, setSlots] = useState<Record<string, GameUiSlots<any>>>({});

  useEffect(() => {
    let active = true;
    void import('@/games/registry')
      .then(async (registry) => {
        const modules = registry.listGameModules();
        const entries = await Promise.all(
          modules.map(async (gameModule) => {
            const loaded =
              registry.getLoadedGameUiSlots(gameModule.id) ??
              (await registry.loadGameUiSlots(gameModule.id));
            return [gameModule.id, loaded ?? {}] as const;
          }),
        );
        if (active) setSlots(Object.fromEntries(entries));
      })
      .catch((error: unknown) => {
        console.error(
          '[plugins] не удалось загрузить UI-слоты плагинов:',
          error,
        );
      });
    return () => {
      active = false;
    };
  }, []);

  return slots;
}
