'use client';

import { createContext, useContext, type ReactNode } from 'react';

import {
  hpFromSummaryVitals,
  type SceneMemberVitals,
  type SceneToken,
} from '@/lib/scene';
import type { HpValue } from '@/lib/vitals';

import type { SceneRosterEntry } from './scene-roster';

/**
 * ─── LANDMARK: SCENE MEMBER VITALS ────────────────────────────────────────
 * Живые HP связанных листов для GM-превью и экрана ведения: галерея, карта
 * локации, строки обзора и токены GM-RUN берут здоровье из витрины ростера
 * (`/characters`), а не из записи сцены. Провайдер живёт рядом с
 * `SceneMemberColorsProvider` и в `GmRunWorkspace`; без него (`undefined`)
 * адаптеры ведут себя как раньше, а ТВ/игрок контекст не читают вовсе.
 */
const SceneMemberVitalsContext = createContext<SceneMemberVitals | undefined>(
  undefined,
);

/** `characterId` → HP листа; записи без числового HP пропускаются. */
export function sceneMemberVitalsFromRoster(
  roster: readonly SceneRosterEntry[],
): SceneMemberVitals {
  const byCharacter: Record<string, HpValue> = {};
  for (const entry of roster) {
    const hp = hpFromSummaryVitals(
      entry.summary?.vitals,
      entry.summary?.healthVitalId,
    );
    if (hp) byCharacter[entry.characterId] = hp;
  }
  return byCharacter;
}

/**
 * HP токена для списков и панели ведения. У несвязанного токена — ручные
 * виталии, как раньше (мастер видит их независимо от `showHp`); у связанного
 * — живой HP листа только при `showHp`, с тем же fallback на ручные при
 * недоступном листе. Скрытость токена HP не меняет.
 */
export function runTokenHp(
  token: Pick<SceneToken, 'showHp' | 'characterId' | 'manualVitals'>,
  memberVitals?: SceneMemberVitals,
): HpValue | null {
  if (!token.characterId) return token.manualVitals ?? null;
  if (!token.showHp || !memberVitals) return null;
  return memberVitals[token.characterId] ?? token.manualVitals ?? null;
}

export function SceneMemberVitalsProvider({
  memberVitals,
  children,
}: {
  memberVitals?: SceneMemberVitals;
  children?: ReactNode;
}) {
  return (
    <SceneMemberVitalsContext.Provider value={memberVitals}>
      {children}
    </SceneMemberVitalsContext.Provider>
  );
}

/** HP связанных листов; `undefined`, если провайдера нет. */
export function useSceneMemberVitals(): SceneMemberVitals | undefined {
  return useContext(SceneMemberVitalsContext);
}
