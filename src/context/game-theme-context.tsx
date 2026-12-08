'use client';

import { createContext, useContext, type ReactNode } from 'react';

/**
 * ─── LANDMARK: GAME THEME SURFACE ──────────────────────────────────────────
 * Скоуп темы игры для портальных окон и панелей. Тема задана атрибутом
 * `data-system` на обёртке страницы листа, а Radix рендерит `Dialog`, `Sheet`,
 * `Popover`, `Select` и `Tooltip` в `document.body` — вне этой обёртки, и
 * CSS-переменные игры до них не доходят.
 *
 * Здесь хранится только `systemId` (без имён игр и правил): контент оверлея
 * получает тот же `data-system`, по которому ядро уже раздаёт токены в
 * `game-theme-css`. Шрифт заголовков включается классом `font-headline`:
 * CSS-модуль плагина сам решает, какое семейство этому классу дать.
 *
 * Контекст живёт на `GameThemeScope`, поэтому окна, открытые с дашборда или
 * из админки (импорт, шаринг), остаются в палитре ядра: игры там нет.
 */
const GameThemeSurfaceContext = createContext<string | undefined>(undefined);

export function GameThemeSurfaceProvider({
  systemId,
  children,
}: {
  systemId?: string;
  children: ReactNode;
}) {
  return (
    <GameThemeSurfaceContext.Provider value={systemId}>
      {children}
    </GameThemeSurfaceContext.Provider>
  );
}

/** `systemId` игры, если оверлей открыт из листа с включённым оформлением. */
export function useGameThemeSurface(): string | undefined {
  return useContext(GameThemeSurfaceContext);
}
