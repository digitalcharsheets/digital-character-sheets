import { resolveCharacterSystemId } from '@/games/character-system-meta';
import { loadGameUiSlots } from '@/games/registry-ui';
import type { CardSummary } from '@/games/types';
import { interpolate, type TranslationVars } from '@/lib/i18n';
import { loadTranslations } from '@/lib/i18n/load';
import type { Language } from '@/lib/language';
import type { Character } from '@/lib/types';

/**
 * ─── LANDMARK: CHARACTER CARD SUMMARY (SERVER) ──────────────────────────────
 * Список архива и корзины отдаёт готовую подпись карточки, а не только имя и
 * даты: карточка должна выглядеть как на главной, но полные листы в список
 * не попадают. Подпись строит тот же слот плагина `CardSummary`, что и
 * дашборд, поэтому язык берётся из запроса, а данные — из полного листа
 * только на время этого вычисления.
 *
 * Модуль серверный: его нельзя импортировать из клиентского бандла.
 */
export async function buildCharacterCardSummaries(
  characters: readonly (Character | null)[],
  language: Language,
): Promise<(CardSummary | null)[]> {
  if (characters.every((character) => character === null)) {
    return characters.map(() => null);
  }

  const messages = await loadTranslations(language);
  const t = (key: string, vars?: TranslationVars) =>
    interpolate(messages[key] ?? key, vars);

  return Promise.all(
    characters.map(async (character) => {
      if (!character) return null;
      const systemId = resolveCharacterSystemId(character);
      if (!systemId) return null;
      const slots = await loadGameUiSlots(systemId);
      const summary = slots?.CardSummary?.(character, t);
      return summary ?? null;
    }),
  );
}
