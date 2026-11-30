import type { MetadataRoute } from 'next';

/**
 * ─── LANDMARK: PWA_MANIFEST ────────────────────────────────────────────────
 * Манифест нужен не ради «установки» как таковой, а ради того, как значок
 * выглядит на домашнем экране: без него Android рисует ярлык из favicon на
 * белой подложке, а iOS снимает скриншот страницы.
 *
 * Имя здесь статическое: `siteTitle` из data-dir — настройка инстанса, а
 * манифест собирается один раз на сборку. Короткое имя — `DCS`: под иконкой
 * помещается оно, полное «Digital Character Sheets» обрезается.
 *
 * Иконки печёт `scripts/icons/build.mjs` из `assets/brand/icon-app.svg` и
 * `icon-maskable.svg`; маска лаунчера не наша, поэтому фон идёт во весь
 * квадрат, а знак держится в круге 80 %.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Digital Character Sheets',
    short_name: 'DCS',
    description:
      'Self-hosted character sheets for D&D 5e, Dark Heresy and custom systems.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#F8F3E6',
    theme_color: '#4F60C9',
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
