import type { DnDAbility, DnDMulticlass } from './types';

/**
 * Правила мультикласса, вынесенные из компонента прогрессии: чистые функции
 * удобно проверять тестом, а компонент остаётся про разметку.
 *
 * Требования PHB: новый класс открывается по минимальным значениям
 * характеристик из таблицы мультиклассирования; суммарные уровни веток
 * оставляют хотя бы один уровень основному классу.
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

/** Одно условие требования: характеристика не ниже `min`. */
export interface MulticlassAbilityRequirement {
  readonly ability: DnDAbility;
  readonly min: number;
}

/**
 * Требования к новому классу. `anyOf` — варианты «или», внутри варианта
 * условия складываются через «и»: воин открывается при Силе 13 или Ловкости
 * 13, паладин — при Силе 13 и Харизме 13. Таблица «Требования к
 * мультиклассированию» PHB.
 */
export interface MulticlassRequirement {
  readonly anyOf: readonly (readonly MulticlassAbilityRequirement[])[];
}

export const MULTICLASS_REQUIREMENTS: Readonly<
  Record<string, MulticlassRequirement>
> = {
  Artificer: { anyOf: [[{ ability: 'intelligence', min: 13 }]] },
  Barbarian: { anyOf: [[{ ability: 'strength', min: 13 }]] },
  Bard: { anyOf: [[{ ability: 'charisma', min: 13 }]] },
  Cleric: { anyOf: [[{ ability: 'wisdom', min: 13 }]] },
  Druid: { anyOf: [[{ ability: 'wisdom', min: 13 }]] },
  Fighter: {
    anyOf: [
      [{ ability: 'strength', min: 13 }],
      [{ ability: 'dexterity', min: 13 }],
    ],
  },
  Monk: {
    anyOf: [
      [
        { ability: 'dexterity', min: 13 },
        { ability: 'wisdom', min: 13 },
      ],
    ],
  },
  Paladin: {
    anyOf: [
      [
        { ability: 'strength', min: 13 },
        { ability: 'charisma', min: 13 },
      ],
    ],
  },
  Ranger: {
    anyOf: [
      [
        { ability: 'dexterity', min: 13 },
        { ability: 'wisdom', min: 13 },
      ],
    ],
  },
  Rogue: { anyOf: [[{ ability: 'dexterity', min: 13 }]] },
  Sorcerer: { anyOf: [[{ ability: 'charisma', min: 13 }]] },
  Warlock: { anyOf: [[{ ability: 'charisma', min: 13 }]] },
  Wizard: { anyOf: [[{ ability: 'intelligence', min: 13 }]] },
};

/** Названия характеристик и союзы для текста требований в UI. */
export interface MulticlassRequirementLabels {
  readonly abilities: Readonly<Record<DnDAbility, string>>;
  readonly and: string;
  readonly or: string;
}

/**
 * Проходит ли персонаж по требованиям нового класса. Неизвестный класс
 * (homebrew, служебный NPC) не ограничиваем: таблица PHB его не описывает.
 */
export function meetsMulticlassRequirements(
  className: string,
  stats: MulticlassStats,
): boolean {
  const requirement = MULTICLASS_REQUIREMENTS[className];
  if (!requirement) return true;
  return requirement.anyOf.some((group) =>
    group.every(({ ability, min }) => stats[ability] >= min),
  );
}

/**
 * Текст требований для списка классов: «Сила 13 и Харизма 13», «Сила 13 или
 * Ловкость 13». Названия характеристик и союзы приходят из словаря, чтобы
 * правила не держали локализацию.
 */
export function describeMulticlassRequirement(
  className: string,
  labels: MulticlassRequirementLabels,
): string {
  const requirement = MULTICLASS_REQUIREMENTS[className];
  if (!requirement) return '';
  return requirement.anyOf
    .map((group) =>
      group
        .map(({ ability, min }) => `${labels.abilities[ability]} ${min}`)
        .join(` ${labels.and} `),
    )
    .join(` ${labels.or} `);
}

/**
 * Ветка с выбранным классом. Пустой `class` — нетронутый Add: такая строка
 * ещё не класс, поэтому не занимает уровни, не входит в кости хитов и не
 * считается активной, пока пользователь не выберет класс.
 */
export function isChosenMulticlass(entry: { class: string }): boolean {
  return entry.class.trim() !== '';
}

/** Суммарный уровень активных (не отключённых) веток мультикласса. */
export function activeMulticlassLevel(data: ProgressionData): number {
  return (data.multiclasses ?? []).reduce(
    (sum, entry) =>
      entry.isDisabled || !isChosenMulticlass(entry) ? sum : sum + entry.level,
    0,
  );
}

/**
 * Добавляет пустую ветку мультикласса: класс выбирает пользователь, значение
 * по умолчанию не подставляем. Уровень 1 — минимальный, который принимает
 * схема листа.
 */
export function addMulticlassEntry(data: ProgressionData): ProgressionData {
  return {
    ...data,
    multiclasses: [
      ...(data.multiclasses ?? []),
      { class: '', level: 1, isDisabled: false },
    ],
  };
}

/**
 * Включает или выключает мультикласс. При выключении ветки очищаются:
 * сервер не принимает «классы есть, мультикласс выключен». Включение не
 * выбирает класс автоматически — пустой список или ветка без класса
 * остаются допустимым состоянием, пока пользователь не выберет класс.
 */
export function toggleMulticlass(
  data: ProgressionData,
  enabled: boolean,
): ProgressionData {
  return {
    ...data,
    isMulticlass: enabled,
    multiclasses: enabled ? (data.multiclasses ?? []) : [],
  };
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
    // Пустая ветка не занимает бюджет: иначе Add на 1-м уровне сразу получал
    // бы `isDisabled`, а на 2-м — отнимал уровень у основного класса.
    if (!isChosenMulticlass(entry)) {
      return entry.isDisabled ? { ...entry, isDisabled: false } : entry;
    }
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
      entryIndex === index || entry.isDisabled || !isChosenMulticlass(entry)
        ? sum
        : sum + entry.level,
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
