'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';

import type { SceneMemberVitals } from '@/lib/scene';

import {
  sceneMemberVitalsFromRoster,
  SceneMemberVitalsProvider,
} from './scene-member-vitals';
import type { SceneRosterEntry } from './scene-roster';

/**
 * ─── LANDMARK: SCENE MEMBER COLORS ────────────────────────────────────────
 * Цвета участников для GM-превью сцен: галерея, карта локации и строки
 * обзора показывают PC-токены тем же цветом, что редактор и ТВ. Прокидывать
 * карту цветов через SceneLibrary → LocationOverview → LocationMap →
 * LocationSceneRow → SceneCard → ScenePreview значило бы добавить её в
 * полдюжины пропсов, поэтому она живёт в контексте вокруг библиотеки/обзора.
 * Там же провайдер отдаёт живые HP связанных листов (`SceneMemberVitals`):
 * оба значения выводятся из одного ростера, который у мастера уже загружен.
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
  roster,
  memberVitals,
  children,
}: {
  memberColors?: SceneMemberColors;
  /**
   * Ростер стола: из него выводятся и цвета PC, и живые HP связанных листов.
   * Удобнее `memberColors` там, где ростер уже загружен (редактор, ведение).
   */
  roster?: readonly SceneRosterEntry[];
  /** Готовые HP листов, если вызывающий уже посчитал их из ростера. */
  memberVitals?: SceneMemberVitals;
  children?: ReactNode;
}) {
  const colors = useMemo(
    () =>
      memberColors ??
      (roster
        ? Object.fromEntries(
            roster.map((entry) => [entry.memberId, entry.memberColor]),
          )
        : undefined),
    [memberColors, roster],
  );
  const vitals = useMemo(
    () =>
      memberVitals ??
      (roster ? sceneMemberVitalsFromRoster(roster) : undefined),
    [memberVitals, roster],
  );
  return (
    <SceneMemberColorsContext.Provider value={colors}>
      <SceneMemberVitalsProvider memberVitals={vitals}>
        {children}
      </SceneMemberVitalsProvider>
    </SceneMemberColorsContext.Provider>
  );
}

/** Карта memberId → цвет профиля; `undefined`, если провайдера нет. */
export function useSceneMemberColors(): SceneMemberColors | undefined {
  return useContext(SceneMemberColorsContext);
}
