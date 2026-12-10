/**
 * Точка входа i18n: только типы и чистые функции. Словари лежат в
 * `load.ts`/`translations.ts` и грузятся лениво по локали.
 */

/**
 * Форматирование переведённых строк: подстановка `{name}` и формы числа.
 * Живут рядом со словарями, потому что правило «плейсхолдеры одинаковы во
 * всех локалях» проверяется тестами словарей.
 */
export type { PluralKey, TranslationKey } from './keys';
export {
  interpolate,
  pluralForm,
  splitPlaceholder,
  type TranslationVars,
} from './interpolate';
