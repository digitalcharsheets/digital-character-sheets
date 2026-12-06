// src/components/dynamic-favicon.tsx
'use client';

import { useEffect } from 'react';

import { faviconHref } from '@/lib/favicon-href';

/**
 * ─── LANDMARK: DYNAMIC_FAVICON ──────────────────────────────────────────────
 * Иконка вкладки выбранной игры. Путь приходит из слота плагина
 * (`getGameFavicon`): ядро не угадывает игру по словам в `gameSystem`.
 *
 * При смене игры узел пересоздаётся. Мутировать `href` у существующего
 * `link[rel=icon]` нельзя: Chromium такую правку не перечитывает, и вкладка
 * остаётся с иконкой ядра до перезагрузки. Чужие `link[rel*=icon]` удалять
 * тоже нельзя — их рендерит Next из `app/favicon.ico`, а React владеет этими
 * узлами: после удаления следующий переход по SPA падал с `removeChild of
 * null`.
 */
const LINK_ID = 'dynamic-favicon';

/**
 * Собрать свежий `<link>` для иконки.
 *
 * Узел с тем же id мог остаться от предыдущей игры (например, если React
 * успел смонтировать новый компонент раньше, чем снял старый) — убираем его,
 * чтобы не копить дубли.
 */
function createIconLink(href?: string): HTMLLinkElement {
  document.getElementById(LINK_ID)?.remove();

  const link = document.createElement('link');
  link.id = LINK_ID;
  link.rel = 'icon';
  link.type = 'image/png';
  // Без sizes Chromium считает иконку 16×16 и может предпочесть кадр 16 из
  // favicon.ico; мастер игры — 32×32, объявляем честно.
  link.setAttribute('sizes', '32x32');
  // Ревизия кэша детерминирована: URL меняется вместе с мастерами иконок,
  // а не на каждый маунт.
  link.href = faviconHref(href);
  return link;
}

export function DynamicFavicon({ href }: { href?: string }) {
  useEffect(() => {
    const link = createIconLink(href);
    document.head.appendChild(link);

    // Ушли со страницы — убираем свою иконку, вкладка возвращается к той,
    // что объявил Next в `app/favicon.ico`.
    return () => link.remove();
  }, [href]);

  return null;
}
