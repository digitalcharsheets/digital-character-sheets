import type { MetadataRoute } from 'next';

import { getInstanceConfig } from '@/lib/config';

/**
 * ─── LANDMARK: PWA_MANIFEST ────────────────────────────────────────────────
 * Манифест нужен не ради «установки» как таковой, а ради того, как значок
 * выглядит на домашнем экране: без него Android рисует ярлык из favicon на
 * белой подложке, а iOS снимает скриншот страницы.
 *
 * `name` берётся из `instance.publicName` на сборке: манифест пререндерится,
 * поэтому переименование в админке до него не доезжает — там нужна пересборка.
 * Короткое имя — `DCS`: под иконкой помещается оно, длинное название
 * обрезается.
 *
 * Иконки печёт `scripts/icons/build.mjs` из `assets/brand/icon-app.svg` и
 * `icon-maskable.svg`; маска лаунчера не наша, поэтому фон идёт во весь
 * квадрат, а знак держится в круге 80 %.
 */
export default function manifest(): MetadataRoute.Manifest {
  const siteName =
    getInstanceConfig().instance.publicName.trim() ||
    'Digital Character Sheets';
  return {
    name: siteName,
    short_name: 'DCS',
    description:
      'Self-hosted campaign hub: character sheets, GM tables, scenes and a shared TV screen.',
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
      /*
        Android 13+ перекрашивает такую иконку под обои: она обязана быть
        одним силуэтом без фона, иначе система покажет цветной квадрат.
      */
      {
        src: '/icons/monochrome-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'monochrome',
      },
    ],
    /*
      Долгое нажатие на иконку. Подписи английские, как и остальные поля
      манифеста: он собирается на сборке и не знает языка пользователя.
    */
    shortcuts: [
      {
        name: 'New sheet',
        short_name: 'New sheet',
        url: '/new',
        icons: [
          {
            src: '/icons/shortcut-new-96.png',
            sizes: '96x96',
            type: 'image/png',
          },
        ],
      },
      {
        name: 'Archive',
        short_name: 'Archive',
        url: '/archive',
        icons: [
          {
            src: '/icons/shortcut-archive-96.png',
            sizes: '96x96',
            type: 'image/png',
          },
        ],
      },
    ],
  };
}
