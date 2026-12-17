// src/hooks/use-party-accent.ts
'use client';

import { useMemo } from 'react';

import { getPluginManifest } from '@/games/plugin-manifests';
import type { SystemId } from '@/games/types';
import { useEditionThemeFlags } from '@/hooks/use-edition-theme';
import { useUISettings } from '@/hooks/use-ui-settings';
import { gameAccentCss } from '@/lib/game-theme';

/**
 * ─── LANDMARK: PARTY ACCENT ─────────────────────────────────────────────────
 * Акцент редакции для карточек столов и листов собирается на странице: один
 * `<style>` c `--card-accent` на системы видимых карточек плюс набор систем,
 * которым можно ставить `data-card-accent`. Хук принимает любые записи с
 * `systemId` — стол, архивный лист или корзина, — поэтому архиву не нужна
 * вторая копия правила.
 *
 * Условие включения одно и то же на `/tables` и `/archive`: флаги редакций
 * загружены, игрок включил оформление игр в настройках, админ не включил
 * «стили ядра». Пока хотя бы одно неизвестно, карточки остаются нейтральными:
 * иначе первый кадр показывал бы цвет игры и переключался после ответа
 * `/api/games`. Хук не знает конкретных игр — только манифест по `systemId`.
 */
export interface PartyAccentState {
  /** Редакции, карточкам которых можно ставить `data-card-accent`. */
  accentedSystems: ReadonlySet<string>;
  /** Один `<style>` на все акцентированные системы; пустая строка — нечего. */
  accentCss: string;
}

export interface PartyAccentEntry {
  systemId?: string | null;
}

export function usePartyAccent(
  entries: readonly PartyAccentEntry[],
): PartyAccentState {
  const themeFlags = useEditionThemeFlags();
  const { gameThemeEnabled } = useUISettings();

  const accentedSystems = useMemo(() => {
    const accented = new Set<string>();
    if (!themeFlags || !gameThemeEnabled) return accented;
    for (const entry of entries) {
      if (entry.systemId && !themeFlags[entry.systemId]) {
        accented.add(entry.systemId);
      }
    }
    return accented;
  }, [entries, themeFlags, gameThemeEnabled]);

  const accentCss = useMemo(() => {
    if (!themeFlags || !gameThemeEnabled) return '';
    const seen = new Set<string>();
    let css = '';
    for (const entry of entries) {
      const systemId = entry.systemId;
      if (!systemId || seen.has(systemId) || themeFlags[systemId]) continue;
      seen.add(systemId);
      css += gameAccentCss(
        systemId,
        getPluginManifest(systemId as SystemId)?.ui?.theme,
      );
    }
    return css;
  }, [entries, themeFlags, gameThemeEnabled]);

  return { accentedSystems, accentCss };
}
