// src/hooks/use-game-catalog.ts
'use client';

import { useEffect, useState } from 'react';

import { listCatalog } from '@/games/character-system';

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
  return listCatalog()
    .map(({ game, editions }) => ({
      id: game.id,
      nameKey: game.nameKey,
      descriptionKey: game.descriptionKey,
      editions: editions
        .filter((gameModule) => gameModule.defaultStatus === 'published')
        .map((gameModule) => ({
          id: gameModule.id,
          nameKey: gameModule.nameKey,
          descriptionKey: gameModule.descriptionKey,
          status: gameModule.defaultStatus,
        })),
    }))
    .filter((game) => game.editions.length > 0);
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
