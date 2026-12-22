import type { DnDAbility } from './types';

/**
 * ─── LANDMARK: DND5E ABILITY LABELS ───────────────────────────────────────
 * Подписи характеристик 5e живут в словаре плагина (`dnd.*`), а не в ядре:
 * это игровая механика. Карты статические, потому что unused-guard словаря
 * (`i18n-labels.test.ts`) видит только литеральные ключи, а не шаблоны
 * `dnd.${ability}`. Полные имена, сокращения истории/статов (STR/СИЛ) и
 * короткие подписи строки атаки (Str/Сил) — разные наборы текстов, поэтому
 * это три отдельные карты.
 */
export const ABILITY_NAME_KEYS: Record<DnDAbility, string> = {
  strength: 'dnd.strength',
  dexterity: 'dnd.dexterity',
  constitution: 'dnd.constitution',
  intelligence: 'dnd.intelligence',
  wisdom: 'dnd.wisdom',
  charisma: 'dnd.charisma',
};

export const ABILITY_STAT_ABBR_KEYS: Record<DnDAbility, string> = {
  strength: 'dnd.statStrAbbr',
  dexterity: 'dnd.statDexAbbr',
  constitution: 'dnd.statConAbbr',
  intelligence: 'dnd.statIntAbbr',
  wisdom: 'dnd.statWisAbbr',
  charisma: 'dnd.statChaAbbr',
};

export const ABILITY_SHORT_KEYS: Record<DnDAbility, string> = {
  strength: 'dnd.abilityAbbrStrength',
  dexterity: 'dnd.abilityAbbrDexterity',
  constitution: 'dnd.abilityAbbrConstitution',
  intelligence: 'dnd.abilityAbbrIntelligence',
  wisdom: 'dnd.abilityAbbrWisdom',
  charisma: 'dnd.abilityAbbrCharisma',
};

type Translate = (key: string) => string;

const isAbility = (value: string | undefined): value is DnDAbility =>
  value !== undefined && value in ABILITY_NAME_KEYS;

/** Полное имя характеристики; `none`/неизвестное — общий «Нет». */
export function abilityNameLabel(
  t: Translate,
  ability: string | undefined,
): string {
  if (!ability || ability === 'none') return t('common.none');
  return t(isAbility(ability) ? ABILITY_NAME_KEYS[ability] : 'common.none');
}

/** Сокращение STR/СИЛ (история, массовый редактор, компактная полоса). */
export function abilityStatAbbrLabel(
  t: Translate,
  ability: string | undefined,
): string {
  if (!ability || ability === 'none') return t('common.none');
  return t(
    isAbility(ability) ? ABILITY_STAT_ABBR_KEYS[ability] : 'common.none',
  );
}

/** Короткая подпись строки атаки (Str/Сил); фолбэк — полное имя. */
export function abilityShortLabel(
  t: Translate,
  ability: string | undefined,
): string {
  if (!ability || ability === 'none') return t('common.none');
  return t(isAbility(ability) ? ABILITY_SHORT_KEYS[ability] : 'common.none');
}
