import { DND_CLASS_NAMES } from './classes';
import type { DnDMulticlass } from './types';

/**
 * Правила мультикласса, вынесенные из компонента прогрессии: чистые функции
 * удобно проверять тестом, а компонент остаётся про разметку.
 *
 * Требования PHB: класс открывается, если соблюдены требования и по основной,
 * и по новой характеристике; суммарные уровни веток оставляют хотя бы один
 * уровень основному классу.
 */

export type MulticlassStats = {
  strength: number;
  dexterity: number;
  constitution: number;
  intelligence: number;
  wisdom: number;
  charisma: number;
};

export interface ProgressionData {
  characterClass: string;
  level: number;
  experiencePoints: number;
  isMulticlass: boolean;
  multiclasses: DnDMulticlass[];
}

export const MULTICLASS_REQUIREMENTS: Record<
  string,
  (stats: MulticlassStats) => boolean
> = {
  Artificer: (s) => s.intelligence >= 13,
  Barbarian: (s) => s.strength >= 13,
  Bard: (s) => s.charisma >= 13,
  Cleric: (s) => s.wisdom >= 13,
  Druid: (s) => s.wisdom >= 13,
  Fighter: (s) => s.strength >= 13 || s.dexterity >= 13,
  Monk: (s) => s.dexterity >= 13 && s.wisdom >= 13,
  Paladin: (s) => s.strength >= 13 && s.charisma >= 13,
  Ranger: (s) => s.dexterity >= 13 && s.wisdom >= 13,
  Rogue: (s) => s.dexterity >= 13,
  Sorcerer: (s) => s.charisma >= 13,
  Warlock: (s) => s.charisma >= 13,
  Wizard: (s) => s.intelligence >= 13,
};

/** Суммарный уровень активных (не отключённых) веток мультикласса. */
export function activeMulticlassLevel(data: ProgressionData): number {
  return (data.multiclasses ?? []).reduce(
    (sum, entry) => (entry.isDisabled ? sum : sum + entry.level),
    0,
  );
}

/**
 * Класс, который можно взять вторым: не основной, ещё не взят и проходит
 * проверку характеристик. `undefined` — брать нечего.
 */
export function firstAvailableMulticlass(
  data: ProgressionData,
  stats: MulticlassStats,
): string | undefined {
  const used = new Set([
    data.characterClass,
    ...(data.multiclasses ?? []).map((entry) => entry.class),
  ]);
  return DND_CLASS_NAMES.find(
    (className) =>
      !used.has(className) &&
      (MULTICLASS_REQUIREMENTS[className]?.(stats) ?? true),
  );
}

/**
 * Переключает мультикласс, не нарушая серверных инвариантов:
 * при выключении список веток очищается (иначе лист отклоняется записью
 * «классы есть, мультикласс выключен»), при включении без веток добавляется
 * первый доступный класс (иначе — «мультикласс включён, классов нет»).
 * Если подходящего класса нет, включение не происходит: включённый
 * мультикласс без веток сервер тоже отклонит.
 */
export function toggleMulticlass(
  data: ProgressionData,
  enabled: boolean,
  stats: MulticlassStats,
): ProgressionData {
  let multiclasses = enabled ? [...(data.multiclasses ?? [])] : [];
  if (enabled && multiclasses.every((entry) => entry.isDisabled)) {
    const available = firstAvailableMulticlass(
      { ...data, multiclasses },
      stats,
    );
    if (available) {
      multiclasses = [{ class: available, level: 1, isDisabled: false }];
    } else {
      return data;
    }
  }
  return { ...data, isMulticlass: enabled, multiclasses };
}

/**
 * Пересчитывает флаг `isDisabled` по правилу «суммарные уровни веток не
 * съедают уровень основного класса». Возвращает тот же объект, если ничего
 * не изменилось — эффект в компоненте не должен плодить лишние рендеры.
 */
export function syncMulticlassDisabled(data: ProgressionData): ProgressionData {
  if (!data.multiclasses || data.multiclasses.length === 0) return data;
  const maxTotal = Math.max(0, data.level - 1);
  let sum = 0;
  const multiclasses = data.multiclasses.map((entry) => {
    sum += entry.level;
    const isDisabled = sum > maxTotal;
    return isDisabled === entry.isDisabled ? entry : { ...entry, isDisabled };
  });
  const changed = multiclasses.some(
    (entry, index) => entry !== data.multiclasses[index],
  );
  return changed ? { ...data, multiclasses } : data;
}

/**
 * Ограничивает уровень ветки свободными уровнями. Отключённые ветки не
 * занимают бюджет: раньше они учитывались и активная ветка молча теряла
 * уровень при редактировании.
 */
export function clampMulticlassLevel(
  data: ProgressionData,
  index: number,
  rawLevel: number,
): ProgressionData {
  const maxTotal = Math.max(0, data.level - 1);
  const otherLevels = (data.multiclasses ?? []).reduce(
    (sum, entry, entryIndex) =>
      entryIndex === index || entry.isDisabled ? sum : sum + entry.level,
    0,
  );
  const maxAllowed = Math.max(1, maxTotal - otherLevels);
  const level = Math.max(1, Math.min(maxAllowed, Math.trunc(rawLevel) || 1));
  return {
    ...data,
    multiclasses: (data.multiclasses ?? []).map((entry, entryIndex) =>
      entryIndex === index ? { ...entry, level } : entry,
    ),
  };
}
