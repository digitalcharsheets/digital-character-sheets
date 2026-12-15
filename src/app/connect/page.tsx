import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';

import { ConnectView } from '@/components/connect/connect-view';
import { resolveConnectUrls } from '@/lib/connect/connect-urls';
import { loadTranslations } from '@/lib/i18n/load';
import { LANGUAGE_COOKIE, resolveLanguage } from '@/lib/language';
import { resolveSiteName } from '@/lib/site-name';

/**
 * ─── LANDMARK: CONNECT PAGE (/connect) ──────────────────────────────────────
 * Публичная страница для игроков: QR на LAN-адрес, текстовая ссылка, три шага
 * и предупреждение о доверенной сети. Без авторизации и секретов: адрес и так
 * виден всем в локальной сети, а на странице только RFC1918/link-local
 * (публичные IP и loopback в список не попадают).
 *
 * `force-dynamic`: список интерфейсов, порт и схема берутся на запросе, а не
 * запекаются на сборке. HTML не кэшируется (`Cache-Control: no-store` — общее
 * правило next.config и явное правило для `/connect`), индексация закрыта
 * `robots` и `X-Robots-Tag: noindex, nofollow`.
 *
 * `/connect` входит в `CORE_ONLY_PATHS` (ядро словаря, без плагинов) и в
 * `MAINTENANCE_OPEN_PATHS` прокси: во время обслуживания страница остаётся
 * доступной, иначе игроки не смогли бы узнать адрес.
 */
export const dynamic = 'force-dynamic';

async function requestLanguage(): Promise<'en' | 'ru'> {
  const [cookieStore, requestHeaders] = await Promise.all([
    cookies(),
    headers(),
  ]);
  return resolveLanguage({
    cookie: cookieStore.get(LANGUAGE_COOKIE)?.value,
    acceptLanguage: requestHeaders.get('accept-language'),
  });
}

/**
 * Заголовок вкладки — на активной локали, как и текст страницы: браузер не
 * должен показывать английское «Connect» поверх русской инструкции. Шаблон
 * `%s — <siteName>` подставляет root layout.
 */
export async function generateMetadata(): Promise<Metadata> {
  const language = await requestLanguage();
  const messages = await loadTranslations(language, []);
  return {
    title: messages['connect.metaTitle'],
    description: messages['connect.metaDescription'],
    robots: { index: false, follow: false },
  };
}

export default async function ConnectPage() {
  const [requestHeaders, siteName] = await Promise.all([
    headers(),
    resolveSiteName(),
  ]);
  const { urls, loopbackUrl } = resolveConnectUrls({
    headers: {
      host: requestHeaders.get('host'),
      forwardedHost: requestHeaders.get('x-forwarded-host'),
      forwardedProto: requestHeaders.get('x-forwarded-proto'),
    },
    env: process.env,
  });

  return (
    <ConnectView siteName={siteName} urls={urls} loopbackUrl={loopbackUrl} />
  );
}
