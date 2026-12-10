// src/hooks/use-game-catalog.ts
'use client';

import { useEffect, useState } from 'react';

import { getGameDefinition } from '@/games/games';
import { listPluginManifests } from '@/games/plugin-manifests';

/**
 * ─── LANDMARK: GAME CATALOG ─────────────────────────────────────────────────
 * Каталог игр и редакций для мастеров создания (`/new`, `/tables/new`).
 *
 * Источник — `/api/games`: он учитывает роль и переопределения админа
 * (`game-catalog.json`). Если запрос упал, остаётся fallback по
 * `defaultStatus` реестра — мастер создания не должен зависеть от сети.
 * Один хук на две страницы: список, видимость и типы обязаны совпадать,
 * иначе редакция, доступная в одном мастере, «исчезала» бы в другом.
 */
export interface CatalogEdition {
  id: string;
  nameKey: string;
  descriptionKey: string;
  status: string;
}

export interface CatalogGame {
  id: string;
  nameKey: string;
  descriptionKey: string;
  editions: CatalogEdition[];
}

interface GamesResponse {
  success: boolean;
  games?: CatalogGame[];
}

/** Fallback без сервера: только опубликованные по умолчанию редакции. */
export function fallbackCatalog(): CatalogGame[] {
  const games = new Map<string, CatalogGame>();
  for (const manifest of listPluginManifests()) {
    if (manifest.defaultStatus !== 'published') continue;
    const definition = getGameDefinition(manifest.gameId);
    const game = games.get(manifest.gameId) ?? {
      id: manifest.gameId,
      nameKey: definition?.nameKey ?? `games.${manifest.gameId}.name`,
      descriptionKey:
        definition?.descriptionKey ?? `games.${manifest.gameId}.description`,
      editions: [],
    };
    game.editions.push({
      id: manifest.id,
      nameKey: `games.${manifest.id}.name`,
      descriptionKey: `games.${manifest.id}.description`,
      status: manifest.defaultStatus,
    });
    games.set(manifest.gameId, game);
  }
  return [...games.values()].filter((game) => game.editions.length > 0);
}

/** `null` — каталог ещё грузится. */
export function useGameCatalog(): CatalogGame[] | null {
  const [games, setGames] = useState<CatalogGame[] | null>(null);

  useEffect(() => {
    let active = true;
    void fetch('/api/games', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response
          .json()
          .catch(() => null)) as GamesResponse | null;
      })
      .then((data) => {
        if (!active) return;
        setGames(data?.success && data.games ? data.games : fallbackCatalog());
      })
      .catch(() => {
        if (active) setGames(fallbackCatalog());
      });
    return () => {
      active = false;
    };
  }, []);

  return games;
}
