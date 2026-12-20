import type { NextConfig } from 'next';

import { createMDX } from 'fumadocs-mdx/next';

import { API_VERSION } from './src/lib/api-version';
import { loadInstanceConfig } from './src/lib/config';
import { validateRuntimeEnv } from './src/lib/env';
import { readGitCheckoutSync } from './src/lib/git-commit';
import { buildContentSecurityPolicy } from './src/lib/security/csp';

// next.config.ts загружается до старта сервера и при сборке: битый DCS_* должен
// останавливать процесс здесь, а не оставлять полу-запущенный Next.
validateRuntimeEnv();

/**
 * ─── LANDMARK: SECURITY HEADERS ─────────────────────────────────────────────
 * Браузерные границы приложения. CSP, anti-frame и nosniff закрывают класс
 * атак, которых серверный код не видит: встраивание в чужой iframe
 * (кликджекинг), подмена типа ответа, утечка полного URL во внешние ресурсы.
 *
 * CSP собрана под Next 16: inline-скрипты бутстрапа и inline-стили требуют
 * `'unsafe-inline'`, а dev-режим — ещё и `'unsafe-eval'` с websocket для HMR.
 * Внешние картинки разрешены только с явно перечисленных хостов (демо-данные),
 * всё остальное — `'self'`.
 */
const isDev = process.env.NODE_ENV !== 'production';

/**
 * ─── LANDMARK: DEPLOYMENT ID ────────────────────────────────────────────────
 * `deploymentId` — framework-нативная защита от «старой» вкладки: Next ставит
 * `?dpl=` в URL статики, `data-dpl-id` в `<html>` и делает hard navigation,
 * если клиент и сервер разошлись по id. Своё сравнение версий не пишем.
 *
 * Значение берётся здесь, а не из окружения systemd: у юнита только
 * `NODE_ENV=production`, и деплой-скрипт не может положить в него переменную.
 * `next start` заново читает этот конфиг, поэтому id одинаков у сборки и у
 * рантайма (`NEXT_DEPLOYMENT_ID` из окружения Next всё равно приоритетнее).
 *
 * Только production: в dev `?dpl=` попал бы в HMR-URL и ничего не даёт.
 * В образе без `.git` и без `DCS_GIT_COMMIT` id не задаётся — тогда клиент
 * сравнивает `.next/BUILD_ID` из `/api/version` (см. `src/lib/app-info.ts`).
 */
const deploymentId = isDev
  ? undefined
  : process.env.DCS_GIT_COMMIT?.trim() ||
    process.env.GIT_COMMIT?.trim() ||
    readGitCheckoutSync()?.commit ||
    undefined;

/*
  CSP отдаётся статически: замер nonce-варианта (proxy + dynamic rendering всех
  страниц) дал p95 21–22 мс против 6–10 мс, поэтому строгая политика отложена
  и остаточный риск зафиксирован в docs/security.md и ADR. `script-src`
  по-прежнему с `'unsafe-inline'`; `buildContentSecurityPolicy` умеет собрать
  и nonce-вариант, когда решим вернуться.
*/
const contentSecurityPolicy = buildContentSecurityPolicy({ isDev });

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  },
];

const nextConfig: NextConfig = {
  deploymentId,
  /*
    Явный build id: без него Turbopack переиспользует прежний `.next/BUILD_ID`,
    и открытая вкладка не замечает новую сборку. Релизный скрипт передаёт
    commit и дату, поэтому id меняется на каждом релизе; локальная сборка без
    env получает отметку времени.
  */
  generateBuildId: async () => {
    const commit =
      process.env.DCS_GIT_COMMIT?.trim() || readGitCheckoutSync()?.commit;
    const buildDate = process.env.DCS_BUILD_DATE?.trim();
    const stamp = buildDate ? Date.parse(buildDate) : Number.NaN;
    const suffix = Number.isFinite(stamp)
      ? stamp.toString(36)
      : Date.now().toString(36);
    return `${commit ? commit.slice(0, 7) : 'build'}-${suffix}`;
  },
  /*
    Standalone-сборка кладёт `server.js` и трассированные node_modules в
    `.next/standalone`: релизный архив запускается без `npm install`.
  */
  output: 'standalone',
  /*
    Единственный нативный модуль в трассировке — sharp и его libvips
    (`@img/**`, около 19 МБ): Next тянет их из `image-optimizer`, хотя
    оптимизация изображений выключена (`images.unoptimized`). Sharp нужен
    только скрипту иконок на этапе сборки, поэтому в standalone его не кладём:
    архив остаётся платформенно-нейтральным (ни одного `*.node`) и не несёт
    LGPL-библиотеку libvips.
  */
  outputFileTracingExcludes: {
    '*': ['node_modules/sharp/**/*', 'node_modules/@img/**/*'],
  },
  /*
    Next 16 по умолчанию блокирует cross-origin обращения к dev-ресурсам
    (/_next/hmr и т.п.). Хосты стенда перечислены в локальном
    `dcs.config.json` (`dev.allowedOrigins`): у каждого инстанса свои, и
    правка конфига не требует лезть в этот файл.
  */
  allowedDevOrigins: loadInstanceConfig().dev.allowedOrigins,
  // `X-Powered-By: Next.js` сообщает стек без пользы для приложения.
  poweredByHeader: false,
  /*
    Image optimizer не используется (в приложении нет `next/image`), но
    `/_next/image` оставался открытым эндпоинтом, который по URL тянет чужие
    ресурсы от имени сервера. `unoptimized` выключает оптимизацию и убирает
    эту поверхность; внешние картинки демо-данных грузит сам браузер.
  */
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        // Все ответы, включая статику и API.
        source: '/:path*',
        headers: securityHeaders,
      },
      {
        /*
          ─── LANDMARK: HTML_MUST_REVALIDATE ─────────────────────────────────
          HTML живёт по стабильному URL (`/`, `/login`, `/demo`), но ссылается
          на клиентские чанки с контент-хэшем в имени. Пересборка удаляет
          старые файлы из `.next/static`, поэтому закэшированная копия HTML
          запрашивает уже несуществующие чанки: `nosniff` не позволяет
          исполнить HTML-тело ответа 404, гидратация не стартует, и
          пререндеренный скелет остаётся навсегда — на `/` это бесконечный
          спиннер.

          Поэтому HTML не кэшируется вовсе — так же, как его отдаёт dev-стенд,
          и строже дефолта `next start`, который помечает пререндеренные
          страницы как `s-maxage=31536000`. Правило идёт после общего, чтобы
          переопределить `Cache-Control` только на нестатике: вечно кэшируется
          лишь статика с хэшем в имени.
        */
        source: '/((?!_next/static|api/characters).*)',
        headers: [{ key: 'Cache-Control', value: 'no-store' }],
      },
      {
        /* Иконки/логотип статичны и не меняются между сборками. */
        source: '/(favicon.ico|favicon-default.png|brand-mark.svg)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        /*
          Вендор SheetJS (mini) неизменяем по содержимому: имя фиксировано,
          версия закреплена scripts/vendor-xlsx.mjs. Повторный экспорт не
          должен тянуть библиотеку из сети (этап 5).
        */
        source: '/vendor/xlsx/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        /*
          Вендор Scalar (`api-reference-<version>.js`, ~5 МБ) версионирован в
          имени файла: повторное открытие `/api/docs` не должно тянуть его из
          сети. Правило сужено до версионированного бандла — README и LICENSE
          рядом с ним не версионируются и остаются под общим no-store.
        */
        source: '/vendor/scalar/api-reference-:version.js',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        /* Версия контракта API — одним заголовком на всех ответах /api. */
        source: '/api/:path*',
        headers: [{ key: 'X-API-Version', value: API_VERSION }],
      },
      {
        /*
          Список листов — единственный API GET с валидатором: ETag/304
          разрешают браузеру хранить копию, но требуют ревалидации. HTML и
          остальные API остаются no-store (правило выше).
        */
        source: '/api/characters',
        headers: [{ key: 'Cache-Control', value: 'private, no-cache' }],
      },
      {
        /*
          Один лист (`GET /api/characters/<id>`) сам ставит `private, no-cache`
          и ETag по телу без `rev`. Поэтому общее правило сужено до подпутей:
          история, ссылка, архив и восстановление несут токен/приватные данные
          и остаются no-store.
        */
        source: '/api/characters/:id/:rest+',
        headers: [{ key: 'Cache-Control', value: 'no-store' }],
      },
      {
        /* Порядок карточек — мутация профиля, кэшировать ответ нечего. */
        source: '/api/characters/order',
        headers: [{ key: 'Cache-Control', value: 'no-store' }],
      },
      {
        /*
          Чанки, шрифты и media адресуются по контент-хэшу: имя меняется
          вместе с содержимым, поэтому их можно отдавать как immutable.
        */
        source: '/_next/static/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        /*
          Страница входа — служебная: в поиске она бесполезна, а ссылка на неё
          в выдаче выглядит как приглашение оставить пароль на чужом сайте.
        */
        source: '/login',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      {
        /*
          Страница подключения `/connect` раскрывает внутренние LAN-адреса
          инстанса (и доступна только в LAN/private; в публичном HTTPS — 404):
          в поиске ей не место. `Cache-Control: no-store` дублирует общее
          правило HTML, чтобы контракт `no-store + noindex` был виден рядом с
          остальными приватными маршрутами.
        */
        source: '/connect',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        /*
          Токен подтверждения живёт во fragment ссылки; страница не должна
          попадать в индекс, кэш или Referer внешнего сайта.
        */
        source: '/verify-email',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
      {
        source: '/reset-password',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
      {
        /*
          Токен гостевой ссылки живёт в URL: его нельзя индексировать,
          кэшировать и отдавать во внешний Referer. Правило идёт после общего,
          чтобы переопределить Referrer-Policy именно на /share/*.
        */
        source: '/share/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
      {
        /*
          Код приглашения — bearer-секрет в URL: страница подтверждения не
          должна попадать в индекс, кэш или Referer внешнего сайта.
        */
        source: '/join/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
      {
        /*
          Ссылка на экран — bearer-токен в URL. `metadata.robots` страницы
          закрывает индексацию, но заголовки нужны и для кэша/Referer.
        */
        source: '/display/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
      {
        /*
          HTML столов — приватный экран с составом партии и заметками:
          индексировать его незачем. `Cache-Control: no-store` уже даёт
          общее правило для HTML выше.
        */
        source: '/tables/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
        ],
      },
    ];
  },
};

/*
  ─── LANDMARK: DOCS MDX (FUMADOCS) ──────────────────────────────────────────
  Страница `/docs` рендерит существующие `docs/*.md` (см. `src/lib/docs/source.ts`).
  Плагин добавляет Turbopack/webpack-лоадер MDX и meta-файлов, а также
  собирает типы коллекций; сам конфиг приложения он не переписывает — все
  ключи выше остаются как есть.

  Macro API (`fumadocs-mdx/macro`) выбран, чтобы не генерировать `.source/`:
  коллекция объявляется прямо в `src/lib/docs/source.ts`. Поэтому `dir`
  документации задаётся там, а не здесь.
*/
const withMDX = createMDX();

export default withMDX(nextConfig);
