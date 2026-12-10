import type { Language } from '@/lib/language';

import type { PluginScope } from './locale-en';

export type { PluginScope } from './locale-en';

export type Messages = Readonly<Record<string, string>>;

/**
 * Ленивая загрузка словаря локали. Динамический импорт держит вторую локаль
 * вне первого кадра, а `scope` — только словари нужных плагинов: на /login
 * это ядро, на /share — ядро + лист одного плагина (этап 3, Q14).
 */
export function loadTranslations(
  locale: Language,
  scope: PluginScope = 'all',
): Promise<Messages> {
  return locale === 'ru'
    ? import('./locale-ru').then((module) => module.build(scope))
    : import('./locale-en').then((module) => module.build(scope));
}
