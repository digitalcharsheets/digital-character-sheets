// src/app/layout.tsx
import type { Metadata, Viewport } from 'next';
import { cookies, headers } from 'next/headers';

import { ROOT_VIEWPORT } from '@/lib/viewport';

import './fonts/fonts.css';
import './globals.css';

import { BuildWatcher } from '@/components/layout/build-watcher';
import { ClientErrorGuard } from '@/components/layout/client-error-guard';
import { NavigationTrailRecorder } from '@/components/layout/navigation-trail-recorder';
import { UnsavedIndicator } from '@/components/layout/unsaved-indicator';
import { UnsavedRestoreBanner } from '@/components/layout/unsaved-restore-banner';
import { RecoveryModalWrapper } from '@/components/recovery-modal-wrapper';
import { ThemeProvider } from '@/components/theme-provider';
import { UIScaleWrapper } from '@/components/ui-scale-wrapper';
import { Toaster } from '@/components/ui/toaster';
import { CharacterProvider } from '@/context/character-context';
import {
  InstanceConfigProvider,
  type PublicInstanceConfig,
} from '@/context/instance-config-context';
import { LanguageProvider } from '@/context/language-context';
import { LocalAuthProvider } from '@/context/local-auth-context';
import { resolveCharacterSystemId } from '@/games/character-system-meta';
import { listPluginManifests } from '@/games/registry-meta';
import { getAppInfo } from '@/lib/app-info';
import { getInstanceConfig } from '@/lib/config';
import { isConnectEnabled } from '@/lib/connect/access';
import { loadTranslations, type PluginScope } from '@/lib/i18n/load';
import {
  LANGUAGE_COOKIE,
  resolveLanguage,
  type Language,
} from '@/lib/language';
import { PRIVACY_VERSION } from '@/lib/legal/privacy';
import { TERMS_VERSION } from '@/lib/legal/terms';
import { resolveServerLinkOrigin } from '@/lib/links/server-origin';
import { isCoreOnlyPath } from '@/lib/navigation/core-paths';
import { resolveSharedSheetCached } from '@/lib/shared-character';
import { resolveSiteName } from '@/lib/site-name';
import { readSiteSettingsCached } from '@/lib/site-settings';

import splashScreens from './splash.generated.json';

/*
  Шрифты лежат рядом, а не тянутся с `fonts.googleapis.com`: production-сборка
  обязана проходить без сети (DEP-9). `fonts.css` объявляет Inter и Manrope
  для латиницы и кириллицы; лицензия OFL — в `fonts/OFL-*.txt`.
*/

// Названия игр — из манифестов: новая игра не требует правок layout.
const GAME_TITLES = [
  ...new Set(listPluginManifests().map((manifest) => manifest.game.name.en)),
];

/*
  `og:locale` пишется как язык_территория, а `lib/language.ts` регион не
  различает: сайту нужны ровно две локали, поэтому соответствие объявлено
  здесь, рядом с местом, где выбирается язык.
*/
const OG_LOCALE: Record<Language, string> = { en: 'en_US', ru: 'ru_RU' };

/**
 * ─── LANDMARK: PAGE_METADATA ───────────────────────────────────────────────
 * `metadataBase` берётся из `instance.publicUrl`, а если он пуст — из
 * `DCS_PUBLIC_URL`: это тот же канонический адрес, на который опирается почта,
 * поэтому у оператора один переключатель на оба случая.
 *
 * Без `metadataBase` Next собирает абсолютный адрес `og:image` из заголовка
 * Host. За обратным прокси туда попадает внутренний `localhost:PORT`, и
 * Telegram, VK или Slack скачивают картинку со своего localhost — превью
 * приходит без неё. Адрес читаем на запрос, а не на сборке: self-hosted
 * инстанс может переехать без пересборки.
 *
 * iOS не читает manifest: полноэкранный режим, подпись ярлыка и экраны запуска
 * задаются мета-тегами, а иконку Next берёт из `app/apple-icon.png`.
 */
export async function generateMetadata(): Promise<Metadata> {
  let metadataBase: URL | undefined;
  try {
    const publicUrl =
      getInstanceConfig().instance.publicUrl.trim() ||
      (process.env.DCS_PUBLIC_URL ?? '').trim();
    metadataBase = publicUrl ? new URL(publicUrl) : undefined;
  } catch {
    // Кривой URL в конфиге не должен ронять страницу: остаёмся на Host.
    metadataBase = undefined;
  }

  const siteName = await resolveSiteName();
  const description =
    `Character sheets, GM tables and a TV screen for ${GAME_TITLES.join(', ')} — ` +
    'self-hosted, no database.';

  /*
    Язык карточки ссылки читается там же, где язык разметки: страница на
    русском не должна объявлять себя английской. Это те же динамические API,
    что уже читает `RootLayout`, поэтому пререндер от новой пары вызовов не
    страдает — документы и так рендерятся на запрос.
  */
  const [cookieStore, requestHeaders] = await Promise.all([
    cookies(),
    headers(),
  ]);
  const language = resolveLanguage({
    cookie: cookieStore.get(LANGUAGE_COOKIE)?.value,
    acceptLanguage: requestHeaders.get('accept-language'),
  });

  return {
    metadataBase,
    /*
      Шаблон применяется к заголовкам вложенных страниц; `default` — то, что
      видит главная. Имя инстанса подставляется одно на всё: иначе оператор,
      переименовавший сайт, получал бы свой бренд в шапке и чужой во вкладке.
    */
    title: { default: siteName, template: `%s — ${siteName}` },
    description,
    applicationName: siteName,
    /*
      Превью ссылки: картинка одна на инстанс, а подпись к ней берётся из того
      же имени, что в шапке и во вкладке. `og:type` мессенджеры читают, чтобы
      выбрать крупную карточку вместо строки со ссылкой.
    */
    openGraph: {
      type: 'website',
      /*
        `og:url` — четвёртый обязательный тег OGP рядом с title, type и image.
        Адрес относительный: Next достраивает его от `metadataBase`. Если
        publicUrl не задан, тега не будет вовсе: относительный `og:url`
        мессенджеры не принимают, а неверный адрес хуже отсутствующего.
      */
      url: metadataBase ? '/' : undefined,
      siteName,
      locale: OG_LOCALE[language],
      alternateLocale: [OG_LOCALE[language === 'ru' ? 'en' : 'ru']],
      title: siteName,
      description,
      images: [
        {
          url: '/og.png',
          width: 1200,
          height: 630,
          alt: `${siteName}: a character sheet with a portrait`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: siteName,
      description,
      images: ['/og.png'],
    },
    appleWebApp: {
      capable: true,
      title: 'DCS',
      statusBarStyle: 'default',
    },
    /*
      Next ставит стандартную `mobile-web-app-capable`, но iOS до сих пор
      смотрит на своё имя — дублируем, иначе ярлык открывается в Safari с
      адресной строкой.
    */
    other: { 'apple-mobile-web-app-capable': 'yes' },
    icons: {
      /*
        Закреплённая вкладка Safari: монохромный силуэт, цвет она применяет
        сама. Остальные иконки Next выводит из файловых конвенций.
      */
      other: [{ rel: 'mask-icon', url: '/brand/mask-icon.svg' }],
    },
  };
}

/*
  Мета-тег viewport (и `minimum-scale=1` против ужимания страницы на Android
  при масштабе интерфейса меньше 100%) живёт в `lib/viewport.ts` — там же его
  проверяет unit-тест и визуальный сценарий ТВ на телефоне. Цвет
  системной полосы и адресной строки остаётся здесь: это цвет плитки знака,
  и ui-kit-гейт разрешает raw-цвет только в этом файле/манифесте.
*/
export const viewport: Viewport = {
  ...ROOT_VIEWPORT,
  themeColor: '#4F60C9',
};

/**
 * Срез словаря по маршруту. `/login` и публичные документы живут на
 * ядре; `/share/<token>` — ядро + словарь листа одной редакции; остальные
 * страницы (дашборд, админка) — все плагины. Сам список путей —
 * в `core-paths.ts`, общий с `LanguageProvider` (клиентская навигация).
 */
async function resolvePluginScope(pathname: string): Promise<PluginScope> {
  if (isCoreOnlyPath(pathname)) return [];
  const shareMatch = /^\/share\/([^/?#]+)/.exec(pathname);
  if (shareMatch) {
    try {
      const shared = await resolveSharedSheetCached(
        decodeURIComponent(shareMatch[1]),
      );
      const systemId = shared
        ? resolveCharacterSystemId(shared.character)
        : undefined;
      return systemId ? [systemId] : [];
    } catch {
      return [];
    }
  }
  return 'all';
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  /*
    Id сборки, с которой отрендерен этот документ: сторож сравнивает его с
    `/api/version` и понимает, что сервер уже другой. `data-dpl-id` для этого
    не годится — Next удаляет атрибут до гидратации.
  */
  const { buildId } = await getAppInfo();

  /*
    Язык читается на сервере, чтобы первый же HTML был отдан с правильными
    `<html lang>` и текстами: клиентский выбор языка после гидратации давал
    английский кадр и «прыжок» вёрстки. Cookie и `Accept-Language` —
    динамические API, поэтому страницы рендерятся на запрос; HTML всё равно
    отдаётся `no-store` (LANDMARK: HTML_MUST_REVALIDATE в next.config.ts),
    так что этот выбор не отнимает у документа HTTP-кэш, только экономию
    пререндера.
  */
  const [cookieStore, requestHeaders] = await Promise.all([
    cookies(),
    headers(),
  ]);
  const language = resolveLanguage({
    cookie: cookieStore.get(LANGUAGE_COOKIE)?.value,
    acceptLanguage: requestHeaders.get('accept-language'),
  });
  // SSR-first: первый HTML уже на активной локали; вторая локаль не грузится,
  // а словари плагинов — только те, что нужны странице.
  const pluginScope = await resolvePluginScope(
    requestHeaders.get('x-dcs-pathname') ?? '',
  );
  const initialMessages = await loadTranslations(language, pluginScope);

  /*
    Публичная часть настроек — в провайдер: клиенту нужны включённость
    политики/условий, открытость регистрации и возрастной порог, а читать
    `dcs.config.json` из браузера нельзя. Переключатели из data-dir читаются
    на каждый запрос (кэш — секунда), поэтому тумблер в админке виден сразу.
  */
  const instanceConfig = getInstanceConfig();
  const siteSettings = await readSiteSettingsCached();
  const connectEnabled = isConnectEnabled({
    env: process.env,
    privacyEnabled: instanceConfig.legal.privacy.enabled,
  });
  /*
    Origin для ссылок приглашений/экрана/шаринга считается здесь, а не в
    браузере: мастер может открыть админку по `localhost`, а ссылка обязана
    вести на адрес, доступный игрокам. Приоритет и LAN-fallback — в
    `src/lib/links/server-origin.ts`.
  */
  const linkOrigin = resolveServerLinkOrigin({
    headers: {
      host: requestHeaders.get('host'),
      forwardedHost: requestHeaders.get('x-forwarded-host'),
      forwardedProto: requestHeaders.get('x-forwarded-proto'),
    },
    env: process.env,
    publicUrl:
      instanceConfig.instance.publicUrl.trim() ||
      (process.env.DCS_PUBLIC_URL ?? '').trim(),
    connectEnabled,
  });
  const publicConfig: PublicInstanceConfig = {
    privacy: {
      enabled: instanceConfig.legal.privacy.enabled,
      version: PRIVACY_VERSION,
    },
    terms: {
      enabled: instanceConfig.legal.terms.enabled,
      version: TERMS_VERSION,
    },
    registration: { open: siteSettings.registration.open },
    access: {
      loginRestrictedToStaff: siteSettings.access.loginRestrictedToStaff,
    },
    ageMinimum: instanceConfig.legal.ageMinimum,
    /*
      Карточка «Доступ по локальной сети» в `/admin` видна только в LAN-режиме
      или приватном пресете: в публичном HTTPS внутренние адреса бесполезны и
      раскрывали бы сеть. Признак считается здесь, потому что клиент не читает
      env и `dcs.config.json`.
    */
    connect: { enabled: connectEnabled },
    showcase: instanceConfig.showcase,
    links: { origin: linkOrigin },
  };

  return (
    <html lang={language} suppressHydrationWarning className="h-full">
      {/*
        Ни `<title>`, ни `<meta name="viewport">` здесь не дублируются: их
        отдают `metadata` и `viewport` выше. App Router вставляет их в <head>
        сам, а ручная копия давала два viewport-тега в документе.
      */}
      <body className="font-body h-full overflow-x-hidden antialiased">
        {/*
          Экраны запуска iOS: без них ярлык с домашнего экрана открывается
          белой вспышкой. Список печёт `scripts/icons/build.mjs` из
          `assets/brand/mark-paper.svg`; React переносит эти <link> в <head>.
        */}
        {splashScreens.map(({ href, media }) => (
          <link
            key={href}
            rel="apple-touch-startup-image"
            href={href}
            media={media}
          />
        ))}
        {/* Без сохранённого выбора тема идёт за системой (prefers-color-scheme),
            а «Системная» в меню возвращает к ней после ручного выбора. Тёплая
            не входит в системную пару — её выбирают явно. */}
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          themes={['light', 'dark', 'warm']}
          disableTransitionOnChange
        >
          <InstanceConfigProvider config={publicConfig}>
            <LocalAuthProvider>
              <LanguageProvider
                initialLanguage={language}
                initialMessages={initialMessages}
                pluginScope={pluginScope}
              >
                <CharacterProvider>
                  {/* LANDMARK: UI_SCALE_WRAPPER_INTEGRATION */}
                  <UIScaleWrapper>
                    {/* Трейл кнопки «назад» — один на вкладку, вне страниц:
                        шапка перемонтируется, история переходов — нет. */}
                    <NavigationTrailRecorder />
                    {children}
                    <RecoveryModalWrapper />
                    <Toaster />
                    <BuildWatcher ownBuildId={buildId} />
                    <UnsavedRestoreBanner />
                    <UnsavedIndicator />
                    <ClientErrorGuard />
                  </UIScaleWrapper>
                </CharacterProvider>
              </LanguageProvider>
            </LocalAuthProvider>
          </InstanceConfigProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
