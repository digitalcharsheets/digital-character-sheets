import { generatedGameI18n, generatedI18n } from '@/games/i18n.ru.generated';
import { ru as gamesCoreRu } from '@/games/i18n/ru';

import { mergeDictionaries } from './merge';
import { pluginMessagesFor } from './plugin-messages';
import { ruTranslations } from './translations.ru';

/** Полный словарь русской локали (собирается при ленивой загрузке). */
export default mergeDictionaries([
  ruTranslations,
  gamesCoreRu,
  generatedGameI18n.ru,
  ...Object.values(generatedI18n).map((messages) =>
    pluginMessagesFor(messages, 'ru'),
  ),
]);
