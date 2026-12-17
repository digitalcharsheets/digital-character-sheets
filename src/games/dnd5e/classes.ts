import { isChosenMulticlass } from './progression-rules';

/**
 * ─── LANDMARK: DND5E CLASS DATA ────────────────────────────────────────────
 * Кость хитов по классу — данные редакции в одном месте. До этого карта
 * лежала в `sections/combat-section.tsx`, а дефолты и `derive` считали «под
 * d8»: лист волшебника получал `1d8` и 8 хитов.
 *
 * Значения — таблицы классов PHB (d6…d12); `NPC` — служебный класс листа
 * спутника/мастера, для него средняя кость d8.
 */
export const CLASS_HIT_DICE: Readonly<Record<string, number>> = {
  Artificer: 8,
  Barbarian: 12,
  Bard: 8,
  Cleric: 8,
  Druid: 8,
  Fighter: 10,
  Monk: 8,
  Paladin: 10,
  Ranger: 10,
  Rogue: 8,
  Sorcerer: 6,
  Warlock: 8,
  Wizard: 6,
  NPC: 8,
};

/** Классы PHB + Artificer: список для выбора класса заклинателя. */
export const DND_CLASS_NAMES: readonly string[] = Object.keys(
  CLASS_HIT_DICE,
).filter((name) => name !== 'NPC');

/** Кость хитов класса; неизвестный класс и пустая строка — d8. */
export function hitDieForClass(className: string | undefined): number {
  return CLASS_HIT_DICE[String(className ?? '').trim()] ?? 8;
}

/** Минимум для строки костей: уровень листа клампится в 1–20 как в схеме. */
const MIN_LEVEL = 1;
const MAX_LEVEL = 20;

export interface HitDiceSource {
  level?: number;
  characterClass?: string;
  isMulticlass?: boolean;
  multiclasses?: readonly {
    class: string;
    level: number;
    isDisabled?: boolean;
  }[];
}

/**
 * Строка костей хитов листа: `5d10`, для мультикласса — `3d10+2d6`.
 *
 * Основной уровень при мультиклассе — суммарный минус активные уровни веток
 * (та же арифметика, что в `progression-section`); ветки с `isDisabled` и
 * пустым классом (нетронутый Add) не считаются. `hitDiceUsed` при этом
 * ведётся по классам отдельно.
 */
export function hitDiceForCharacter(source: HitDiceSource): string {
  const rawLevel = Number.isFinite(source.level)
    ? Math.trunc(source.level as number)
    : MIN_LEVEL;
  const level = Math.min(Math.max(rawLevel, MIN_LEVEL), MAX_LEVEL);
  const active = (source.multiclasses ?? []).filter(
    (entry) =>
      !entry.isDisabled && entry.level > 0 && isChosenMulticlass(entry),
  );
  if (source.isMulticlass && active.length > 0) {
    const activeLevel = active.reduce((sum, entry) => sum + entry.level, 0);
    const primaryLevel = Math.max(1, level - activeLevel);
    return [
      `${primaryLevel}d${hitDieForClass(source.characterClass)}`,
      ...active.map((entry) => `${entry.level}d${hitDieForClass(entry.class)}`),
    ].join('+');
  }
  return `${level}d${hitDieForClass(source.characterClass)}`;
}
