import { generatedGameI18n, generatedI18n } from '@/games/i18n.en.generated';
import { en as gamesCoreEn } from '@/games/i18n/en';

import { mergeDictionaries } from './merge';
import { pluginMessagesFor } from './plugin-messages';
import { enTranslations } from './translations.en';

/** Какие словари плагинов включить: `'all'` — все, массив — только эти id. */
export type PluginScope = 'all' | readonly string[];

function pluginLayers(scope: PluginScope): Readonly<Record<string, string>>[] {
  const ids = scope === 'all' ? Object.keys(generatedI18n) : scope;
  return ids
    .filter((id) => id in generatedI18n)
    .map((id) => pluginMessagesFor(generatedI18n[id], 'en'));
}

/** Словарь английской локали: ядро + выбранные плагины. */
export function build(scope: PluginScope = 'all') {
  return mergeDictionaries([
    enTranslations,
    gamesCoreEn,
    generatedGameI18n.en,
    ...pluginLayers(scope),
  ]);
}

/** Полный словарь (легаси/тесты). */
export default build('all');
