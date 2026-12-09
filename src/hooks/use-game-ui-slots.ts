'use client';

import { useEffect, useState } from 'react';

import { listPluginManifests } from '@/games/plugin-manifests';
import { getLoadedGameUiSlots, loadGameUiSlots } from '@/games/registry-ui';
import type { GameUiSlots } from '@/games/types';

/**
 * ─── LANDMARK: USE_GAME_UI_SLOTS ───────────────────────────────────────────
 * Ленивая загрузка UI-слотов плагина по `systemId` (этап 3). Пока чанк не
 * приехал (или если он упал), хост рисует нейтральные fallback-варианты:
 * шапка, карточка и сайдбар остаются рабочими.
 *
 * Модуль `registry-ui` содержит только UI-загрузчики: движки редакций сюда не
 * попадают, поэтому шапка не тянет их в entry страницы.
 */
export function useGameUiSlots(
  systemId: string | undefined,
): GameUiSlots<any> | undefined {
  const [slots, setSlots] = useState<GameUiSlots<any> | undefined>(() =>
    systemId ? getLoadedGameUiSlots(systemId) : undefined,
  );

  useEffect(() => {
    if (!systemId) {
      setSlots(undefined);
      return;
    }
    const cached = getLoadedGameUiSlots(systemId);
    if (cached) {
      setSlots(cached);
      return;
    }
    let active = true;
    void (async () => {
      try {
        const loaded = await loadGameUiSlots(systemId);
        if (active) setSlots(loaded);
      } catch (error) {
        console.error(
          `[plugins] не удалось загрузить UI-слоты ${systemId}:`,
          error,
        );
      }
    })();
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
  const [slots, setSlots] = useState<Record<string, GameUiSlots<any>>>(() => {
    const initial: Record<string, GameUiSlots<any>> = {};
    for (const manifest of listPluginManifests()) {
      const cached = getLoadedGameUiSlots(manifest.id);
      if (cached) initial[manifest.id] = cached;
    }
    return initial;
  });

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const entries = await Promise.all(
          listPluginManifests().map(async (manifest) => {
            const id = manifest.id;
            const loaded =
              getLoadedGameUiSlots(id) ?? (await loadGameUiSlots(id));
            return [id, loaded ?? {}] as const;
          }),
        );
        if (active) setSlots(Object.fromEntries(entries));
      } catch (error) {
        console.error(
          '[plugins] не удалось загрузить UI-слоты плагинов:',
          error,
        );
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  return slots;
}
