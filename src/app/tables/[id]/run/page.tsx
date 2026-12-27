// src/app/tables/[id]/run/page.tsx
import { redirect } from 'next/navigation';

import { tableRunPath } from '@/components/parties/gm-run-routes';

/**
 * ─── LANDMARK: LEGACY TABLE RUN PAGE (/tables/[id]/run) ──────────────────
 * Старый адрес ведения — редирект на мастерскую. Query сохраняется целиком
 * (`scene`, `mode`, `chapter`, `location` и служебные параметры), чтобы
 * закладки и старые deep-link'и открывали то же место без потери состояния.
 * `parentRoute` таблицы по-прежнему считает `/run` ребёнком стола: переход
 * происходит до отрисовки, но история/навигация старых ссылок не ломается.
 */
export default async function TableRunPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) {
      for (const item of value) search.append(key, item);
    } else if (value !== undefined) {
      search.set(key, value);
    }
  }
  const suffix = search.toString();
  redirect(`${tableRunPath(id)}${suffix ? `?${suffix}` : ''}`);
}
