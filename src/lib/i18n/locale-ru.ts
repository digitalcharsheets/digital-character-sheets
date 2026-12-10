import { generatedGameI18n, generatedI18n } from '@/games/i18n.ru.generated';
import { ru as gamesCoreRu } from '@/games/i18n/ru';

import type { PluginScope } from './locale-en';
import { mergeDictionaries } from './merge';
import { pluginMessagesFor } from './plugin-messages';
import { ruTranslations } from './translations.ru';

function pluginLayers(scope: PluginScope): Readonly<Record<string, string>>[] {
  const ids = scope === 'all' ? Object.keys(generatedI18n) : scope;
  return ids
    .filter((id) => id in generatedI18n)
    .map((id) => pluginMessagesFor(generatedI18n[id], 'ru'));
}

/** Словарь русской локали: ядро + выбранные плагины. */
export function build(scope: PluginScope = 'all') {
  return mergeDictionaries([
    ruTranslations,
    gamesCoreRu,
    generatedGameI18n.ru,
    ...pluginLayers(scope),
  ]);
}

/** Полный словарь (легаси/тесты). */
export default build('all');
