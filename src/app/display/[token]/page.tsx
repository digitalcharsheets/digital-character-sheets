import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { DisplayScreen } from '@/components/parties/display-screen';
import { resolvePartyDisplay } from '@/lib/parties/display';
import { buildDisplayPayload } from '@/lib/parties/display-payload';

/**
 * ─── LANDMARK: PUBLIC DISPLAY PAGE (/display/<token>) ─────────────────────
 * Страница без сессии и без шапки сайта: токен проверяется на каждый запрос,
 * поэтому отзыв, истечение, архив и блокировка владельца действуют сразу.
 * Неизвестный/отозванный токен — `notFound()`: HTTP 404 и собственный экран
 * «недоступно», который не подтверждает, существовала ли ссылка.
 *
 * Первый кадр рендерится сервером из того же allowlist-payload, что отдаёт
 * `/api/display/<token>`; клиент дальше опрашивает endpoint с ETag. Payload
 * и страница не кэшируются (`force-dynamic`), поисковики и Referer закрыты.
 */
export const dynamic = 'force-dynamic';

/**
 * Метаданные и рендер живут в одном запросе: без кэша токен резолвится
 * дважды, то есть дважды перебирается каталог столов. `cache()` схлопывает
 * оба вызова в один резолв на запрос.
 */
const resolveForRequest = cache(resolvePartyDisplay);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const resolved = await resolveForRequest(token);
  return {
    title: resolved ? resolved.party.name : 'Display',
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

export default async function DisplayPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const resolved = await resolveForRequest(token);
  if (!resolved) notFound();

  const payload = await buildDisplayPayload(resolved.party);
  return <DisplayScreen token={token} initialPayload={payload} />;
}
