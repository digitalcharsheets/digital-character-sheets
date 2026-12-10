import type { Language } from '@/lib/language';

import en from './locale-en';
import ru from './locale-ru';

/**
 * Оба словаря сразу — только для тестов и легаси-утилит. Рантайм обязан
 * пользоваться `loadTranslations`, иначе обе локали снова попадут в бандл.
 */
export const translations: Record<
  Language,
  Readonly<Record<string, string>>
> = {
  en,
  ru,
};
