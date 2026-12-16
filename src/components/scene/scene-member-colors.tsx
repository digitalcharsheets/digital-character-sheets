'use client';

import { createContext, useContext, type ReactNode } from 'react';

/**
 * ─── LANDMARK: SCENE MEMBER COLORS ────────────────────────────────────────
 * Цвета участников для GM-превью сцен: галерея, карта локации и строки
 * обзора показывают PC-токены тем же цветом, что редактор и ТВ. Прокидывать
 * карту цветов через SceneLibrary → LocationOverview → LocationMap →
 * LocationSceneRow → SceneCard → ScenePreview значило бы добавить её в
 * полдюжины пропсов, поэтому она живёт в контексте вокруг библиотеки/обзора.
 *
 * Без провайдера (`undefined`) превью не падает и берёт детерминированный
 * цвет личности, как раньше; player-путь контекст не читает вовсе — его
 * презентация приходит готовой из allowlist-вида.
 */
export type SceneMemberColors = Readonly<Record<string, string>>;

const SceneMemberColorsContext = createContext<SceneMemberColors | undefined>(
  undefined,
);

export function SceneMemberColorsProvider({
  memberColors,
  children,
}: {
  memberColors?: SceneMemberColors;
  children: ReactNode;
}) {
  return (
    <SceneMemberColorsContext.Provider value={memberColors}>
      {children}
    </SceneMemberColorsContext.Provider>
  );
}

/** Карта memberId → цвет профиля; `undefined`, если провайдера нет. */
export function useSceneMemberColors(): SceneMemberColors | undefined {
  return useContext(SceneMemberColorsContext);
}
