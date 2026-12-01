import { splitSkillName } from '@/games/shared/skill-name';

import {
  DARK_HERESY_CORE_STATS,
  type CharacteristicCode,
  type Skill,
} from './types';

/**
 * ─── LANDMARK: SKILL CHARACTERISTIC ────────────────────────────────────────
 * Характеристика умения: поле `characteristic` у новых строк и разбор старого
 * суффикса названия `(Инт)` для показа. Модуль общий для секции умений и
 * Excel-экспорта, чтобы оба читали значение одинаково и не расходились.
 *
 * На чтении листа данные не переписываются: суффикс — только отображение.
 */

/** Коды характеристик в порядке бумажного листа: подписи — в словаре. */
export const CHARACTERISTICS: readonly CharacteristicCode[] = [
  ...DARK_HERESY_CORE_STATS,
  'influence',
];

/**
 * Аббревиатуры, которыми характеристику писали в названии умения: русские и
 * английские сокращения, с точкой и без. Значение — код из `stats`. Влияние
 * (`influence`) есть только во 2-й редакции.
 */
export const ABBR_TO_CODE: Record<string, CharacteristicCode> = {
  WS: 'weaponSkill',
  НР: 'weaponSkill',
  ББ: 'weaponSkill',
  BS: 'ballisticSkill',
  НС: 'ballisticSkill',
  ДБ: 'ballisticSkill',
  S: 'strength',
  С: 'strength',
  СЛ: 'strength',
  T: 'toughness',
  Вын: 'toughness',
  'Вын.': 'toughness',
  СТ: 'toughness',
  Ag: 'agility',
  AG: 'agility',
  Agi: 'agility',
  Лов: 'agility',
  'Лов.': 'agility',
  ЛВ: 'agility',
  Int: 'intelligence',
  INT: 'intelligence',
  Инт: 'intelligence',
  'Инт.': 'intelligence',
  ИН: 'intelligence',
  ИНТ: 'intelligence',
  Per: 'perception',
  PER: 'perception',
  Вос: 'perception',
  'Вос.': 'perception',
  ВП: 'perception',
  WP: 'willpower',
  СВ: 'willpower',
  Fel: 'fellowship',
  FEL: 'fellowship',
  Общ: 'fellowship',
  'Общ.': 'fellowship',
  ОБ: 'fellowship',
  Ifl: 'influence',
  IFL: 'influence',
  Inf: 'influence',
  INF: 'influence',
  Вл: 'influence',
  'Вл.': 'influence',
  ВЛ: 'influence',
};

/**
 * Аббревиатура для колонки «Хар.». Ключ собирается из кода: характеристик
 * десять, и таблица подписей повторяла бы список кодов.
 */
export function characteristicLabel(
  code: string,
  t: (key: string) => string,
): string {
  const key = `dh2.${code}Abbr`;
  const text = t(key);
  return text === key ? code : text;
}

export interface ResolvedSkillCharacteristic {
  /** Название без суффикса, если суффикс — подпись характеристики. */
  name: string;
  /** Код из поля или из суффикса; null — характеристики нет. */
  code: CharacteristicCode | null;
  /** Текст в скобках в конце названия, если он похож на аббревиатуру. */
  suffix: string | null;
  /** Код выведен из названия, а не взят из поля. */
  fromName: boolean;
}

/**
 * Характеристика умения для показа. Поле — источник истины: если оно
 * заполнено, название не разбирается, чтобы скобки вроде «(Тзынч)» остались
 * частью имени. Разбор суффикса нужен только старым листам без поля и только
 * для известных кодов; незнакомые скобки остаются в названии.
 */
export function resolveSkillCharacteristic(
  skill: Pick<Skill, 'name' | 'characteristic'>,
): ResolvedSkillCharacteristic {
  const stored = skill.characteristic as string | undefined;
  if (stored) {
    return {
      name: skill.name.trim(),
      code: stored as CharacteristicCode,
      suffix: null,
      fromName: false,
    };
  }

  const { name, suffix } = splitSkillName(skill.name);
  const parsed = suffix ? ABBR_TO_CODE[suffix] : undefined;
  if (!parsed) {
    return {
      name: skill.name.trim(),
      code: null,
      suffix: null,
      fromName: false,
    };
  }
  return { name, code: parsed, suffix, fromName: true };
}

/**
 * Переносит характеристику из суффикса названия в поле — один раз, когда
 * игрок открывает правку секции. Работает только со старыми листами без поля
 * и только с известным кодом: иначе скобки — часть имени, и терять их нельзя.
 */
export function materializeSkills(skills: readonly Skill[]): Skill[] {
  return skills.map((skill) => {
    if (skill.characteristic) return skill;
    const { name, suffix } = splitSkillName(skill.name);
    const parsed = suffix ? ABBR_TO_CODE[suffix] : undefined;
    if (!parsed) return skill;
    return { ...skill, name, characteristic: parsed };
  });
}
