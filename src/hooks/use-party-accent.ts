// src/hooks/use-party-accent.ts
'use client';

import { useMemo } from 'react';

import { getPluginManifest } from '@/games/plugin-manifests';
import type { SystemId } from '@/games/types';
import { useEditionThemeFlags } from '@/hooks/use-edition-theme';
import { useUISettings } from '@/hooks/use-ui-settings';
import { gameAccentCss } from '@/lib/game-theme';
import type { PartyView } from '@/lib/parties/shared';

/**
 * ─── LANDMARK: PARTY ACCENT ─────────────────────────────────────────────────
 * Акцент редакции для карточек столов собирается на странице, как у карточек
 * персонажей на `/`: один `<style>` c `--card-accent` на системы видимых
 * столов плюс набор систем, которым можно ставить `data-card-accent`.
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

export function usePartyAccent(
  parties: readonly PartyView[],
): PartyAccentState {
  const themeFlags = useEditionThemeFlags();
  const { gameThemeEnabled } = useUISettings();

  const accentedSystems = useMemo(() => {
    const accented = new Set<string>();
    if (!themeFlags || !gameThemeEnabled) return accented;
    for (const party of parties) {
      if (!themeFlags[party.systemId]) accented.add(party.systemId);
    }
    return accented;
  }, [parties, themeFlags, gameThemeEnabled]);

  const accentCss = useMemo(() => {
    if (!themeFlags || !gameThemeEnabled) return '';
    const seen = new Set<string>();
    let css = '';
    for (const party of parties) {
      if (seen.has(party.systemId) || themeFlags[party.systemId]) continue;
      seen.add(party.systemId);
      css += gameAccentCss(
        party.systemId,
        getPluginManifest(party.systemId as SystemId)?.ui?.theme,
      );
    }
    return css;
  }, [parties, themeFlags, gameThemeEnabled]);

  return { accentedSystems, accentCss };
}
