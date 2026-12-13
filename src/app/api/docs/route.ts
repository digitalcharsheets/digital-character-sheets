/**
 * ─── LANDMARK: API DOCS (SCALAR) ───────────────────────────────────────────
 * GET /api/docs — интерактивная документация по `/api/openapi.json`.
 *
 * UI собирается Scalar в браузере, а сам бандл отдаётся со своего origin из
 * `public/vendor/scalar/`: CSP приложения (`script-src 'self'`, next.config.ts)
 * не пропускает сторонние хосты скриптов, и внешний cdn оставлял страницу
 * пустой. Оттуда же берётся работа в закрытом контуре без интернета.
 *
 * Страница — статический HTML без npm-обёртки: вендоренный бандл несёт весь
 * UI, а локальный шаблон заменяет пакет, который отдавал те же 600 байт
 * разметки. Версия бандла фиксирована и совпадает с именем файла в vendor:
 * внешний мажорный релиз не может изменить страницу без правки репозитория.
 */
const SCALAR_VERSION = '1.78.0';

export const dynamic = 'force-static';

const HTML = `<!doctype html>
<html lang="ru">
  <head>
    <title>Digital Character Sheets API</title>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
  </head>
  <body>
    <div id="app"></div>
    <script src="/vendor/scalar/api-reference-${SCALAR_VERSION}.js"></script>
    <script>
      Scalar.createApiReference('#app', { url: '/api/openapi.json' });
    </script>
  </body>
</html>`;

export function GET(): Response {
  return new Response(HTML, {
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}
