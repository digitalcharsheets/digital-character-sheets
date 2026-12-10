import { generatedGameI18n, generatedI18n } from '@/games/i18n.en.generated';
import { en as gamesCoreEn } from '@/games/i18n/en';

import { mergeDictionaries } from './merge';
import { pluginMessagesFor } from './plugin-messages';
import { enTranslations } from './translations.en';

/** Полный словарь английской локали (собирается при ленивой загрузке). */
export default mergeDictionaries([
  enTranslations,
  gamesCoreEn,
  generatedGameI18n.en,
  ...Object.values(generatedI18n).map((messages) =>
    pluginMessagesFor(messages, 'en'),
  ),
]);
