import type { Language } from '@/lib/language';

export type Messages = Readonly<Record<string, string>>;

/**
 * Ленивая загрузка словаря локали. Динамический импорт держит вторую локаль
 * вне первого кадра: сервер грузит активную, клиент — только при переключении.
 */
export function loadTranslations(locale: Language): Promise<Messages> {
  return locale === 'ru'
    ? import('./locale-ru').then((module) => module.default)
    : import('./locale-en').then((module) => module.default);
}
