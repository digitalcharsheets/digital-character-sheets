'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { usePathname } from 'next/navigation';

import {
  interpolate,
  pluralForm,
  type PluralKey,
  type TranslationKey,
  type TranslationVars,
} from '@/lib/i18n';
import {
  loadTranslations,
  type Messages,
  type PluginScope,
} from '@/lib/i18n/load';
import {
  DEFAULT_LANGUAGE,
  isLanguage,
  LANGUAGE_STORAGE_KEY,
  parseLanguage,
  persistLanguageCookie,
  readLanguageCookie,
  type Language,
} from '@/lib/language';
import { isCoreOnlyPath } from '@/lib/navigation/core-paths';

export type { Language };

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  /** Перевод с подстановкой `{name}`/`{count}`; ключ проверяет `tsc`. */
  t: (key: TranslationKey, vars?: TranslationVars) => string;
  /**
   * Ключ, собранный из данных (`dh1.${kind}Abbr`): проверки нет, потому что
   * его нельзя вывести статически. Единственная разрешённая дверь.
   */
  tUnsafe: (key: string, vars?: TranslationVars) => string;
  /**
   * Перевод с формой числа: ключ `<key>_<form>` (`_one`/`_few`/`_many`),
   * фолбэк — `<key>_other`, затем сам ключ. `count` подставляется всегда.
   */
  tPlural: (key: PluralKey, count: number, vars?: TranslationVars) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(
  undefined,
);

/** Срез словаря для текущего клиентского маршрута. */
function clientScopeFor(pathname: string, initial: PluginScope): PluginScope {
  if (pathname.startsWith('/share/')) return initial;
  // Тот же список публичных/служебных маршрутов, что у root layout: ядро без
  // плагинов. `/connect` входит в него, поэтому клиентский переход на неё не
  // тянет словари плагинов.
  if (isCoreOnlyPath(pathname)) return [];
  return 'all';
}

const EMPTY_MESSAGES: Messages = {};

/**
 * ─── LANDMARK: LANGUAGE PROVIDER ────────────────────────────────────────────
 * Начальный язык приходит пропом из root layout: его уже прочитал сервер из
 * cookie/`Accept-Language`, поэтому первый HTML и первое состояние клиента
 * совпадают и гидратация не находит расхождения.
 *
 * Источник истины — cookie `dcs_language`; `localStorage` остался зеркалом,
 * потому что только его изменения видны другим вкладкам (`storage`-событие).
 * Запись выбора идёт и туда, и туда.
 */
export function LanguageProvider({
  children,
  initialLanguage = DEFAULT_LANGUAGE,
  initialMessages,
  pluginScope = 'all',
}: {
  children: React.ReactNode;
  initialLanguage?: Language;
  /**
   * Словарь активной локали, который сервер уже загрузил для первого кадра.
   * Вторая локаль грузится только при переключении.
   */
  initialMessages?: Messages;
  /**
   * Срез плагинов для этого маршрута (Q14). Если он не `all`, после
   * гидратации догружаем все словари в фоне — иначе клиентская навигация
   * на дашборд/лист показала бы ключи вместо подписей плагинов.
   */
  pluginScope?: PluginScope;
}) {
  const [language, setLanguageState] = useState<Language>(initialLanguage);
  const [messages, setMessages] = useState<Messages | undefined>(
    initialMessages,
  );
  const messagesRef = useRef<Messages | undefined>(initialMessages);

  // `<html lang>` обязан совпадать с текстами: сервер ставит его сразу,
  // клиент — при каждом переключении и при возврате вкладки.
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    // Cookie нет — это либо первая загрузка после обновления (выбор лежал
    // только в localStorage), либо явно очищенные cookie. Сохраняем действующий
    // язык в cookie, чтобы следующий SSR не гадал.
    if (!readLanguageCookie()) {
      let restored: Language | null = null;
      try {
        restored = parseLanguage(localStorage.getItem(LANGUAGE_STORAGE_KEY));
      } catch {
        // Хранилище недоступно (приватный режим) — остаётся язык сервера.
      }
      persistLanguageCookie(restored ?? initialLanguage);

      if (restored && restored !== initialLanguage) {
        /*
          Документ уже отрендерен на языке сервера, а выбор пользователя другой.
          Менять текст на клиенте — это и есть «мигание» языка; один перезагруз
          с готовой cookie отдаёт весь документ на выбранном языке сразу.
          Повторно не случится: cookie теперь есть.
        */
        window.location.reload();
        return;
      }
    }

    // Другая вкладка переключила язык: cookie уже записана ею, здесь только
    // состояние и атрибут — иначе вкладки показывают разные языки.
    const onStorage = (event: StorageEvent) => {
      if (event.key !== LANGUAGE_STORAGE_KEY) return;
      const next = parseLanguage(event.newValue);
      if (next) {
        setLanguageState(next);
        void loadTranslations(next).then((loaded) => {
          messagesRef.current = loaded;
          setMessages(loaded);
        });
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [initialLanguage]);

  /** Догрузить словарь, если сервер/тест не передал его синхронно. */
  useEffect(() => {
    if (messagesRef.current) return;
    let active = true;
    void loadTranslations(language).then((loaded) => {
      if (!active) return;
      messagesRef.current = loaded;
      setMessages(loaded);
    });
    return () => {
      active = false;
    };
  }, [language]);

  const pathname = usePathname() ?? '/';
  const scopeKey = Array.isArray(pluginScope)
    ? pluginScope.join(',')
    : pluginScope;
  /*
   * Срез, реально загруженный в `messages`, а не тот, что пришёл из layout:
   * после клиентского перехода на core-only маршрут (`/login`) словарь
   * сужается до ядра, и возврат в приложение обязан снова догрузить плагины.
   * Сравнение с `scopeKey` пропа пропускало этот возврат и оставляло ключи
   * плагинов сырыми до полной перезагрузки.
   */
  const loadedScopeRef = useRef(scopeKey);
  // Root layout живёт между клиентскими переходами, а срез словаря зависит от
  // маршрута (Q14). При смене пути догружаем нужный срез: публичные страницы —
  // ядро, приложение — все плагины. Это не первый кадр: SSR уже отдал HTML,
  // поэтому переход не показывает пустой экран.
  useEffect(() => {
    const desiredScope = clientScopeFor(pathname, pluginScope);
    const desiredKey = Array.isArray(desiredScope)
      ? desiredScope.join(',')
      : desiredScope;
    if (desiredKey === loadedScopeRef.current) return;
    let active = true;
    void loadTranslations(language, desiredScope).then((loaded) => {
      if (!active) return;
      loadedScopeRef.current = desiredKey;
      messagesRef.current = loaded;
      setMessages(loaded);
    });
    return () => {
      active = false;
    };
  }, [language, pathname, pluginScope, scopeKey]);

  const setLanguage = useCallback(
    (lang: Language) => {
      if (!isLanguage(lang)) return;
      setLanguageState(lang);
      document.documentElement.lang = lang;
      persistLanguageCookie(lang);
      try {
        localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
      } catch {
        // Хранилище недоступно — cookie остаётся источником истины.
      }
      const desiredScope = clientScopeFor(pathname, pluginScope);
      const desiredKey = Array.isArray(desiredScope)
        ? desiredScope.join(',')
        : desiredScope;
      void loadTranslations(lang, desiredScope).then((loaded) => {
        loadedScopeRef.current = desiredKey;
        messagesRef.current = loaded;
        setMessages(loaded);
      });
    },
    [pathname, pluginScope],
  );

  // Пока словарь не пришёл, t() возвращает ключи: первый кадр без мигания
  // обеспечивает сервер, передавая activeMessages синхронно.
  const dict = messages ?? EMPTY_MESSAGES;
  // Ключи всегда полные (`namespace.key`): suffix-fallback эпохи перехода
  // удалён; namespaced-ключи проверяет tests/unit/translations.test.ts.
  const translate = (key: string, vars?: TranslationVars) =>
    interpolate(dict[key] ?? key, vars);

  const t = (key: TranslationKey, vars?: TranslationVars) =>
    translate(key, vars);
  const tUnsafe = (key: string, vars?: TranslationVars) => translate(key, vars);

  const tPlural = (key: PluralKey, count: number, vars?: TranslationVars) => {
    const form = pluralForm(language, count);
    const template =
      dict[`${key}_${form}`] ?? dict[`${key}_other`] ?? dict[key];
    return interpolate(template ?? key, { count, ...vars });
  };

  return (
    <LanguageContext.Provider
      value={{ language, setLanguage, t, tUnsafe, tPlural }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export const useTranslation = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useTranslation must be used within a LanguageProvider');
  }
  return context;
};
