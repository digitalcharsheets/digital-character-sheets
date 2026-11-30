'use client';

import { useEffect, useState } from 'react';

/**
 * Имя инстанса для шапки: переопределение из админки, иначе
 * `instance.publicName`, иначе имя продукта — сервер отдаёт готовую строку
 * (`siteName`), потому что конфиг клиенту не виден.
 *
 * Кэш на уровне модуля: шапка есть на каждой странице, лишние запросы не
 * нужны. `null` — сервер не ответил, шапка показывает имя продукта.
 */
let cached: string | null | undefined;
let request: Promise<string | null> | null = null;

function fetchSiteTitle(): Promise<string | null> {
  if (request) return request;
  request = fetch('/api/games', { cache: 'no-store' })
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json().catch(() => null)) as {
        siteName?: unknown;
      } | null;
      return typeof data?.siteName === 'string' && data.siteName.trim()
        ? data.siteName.trim()
        : null;
    })
    .catch(() => null);
  return request;
}

export function useSiteTitle(): string | null {
  const [title, setTitle] = useState<string | null>(cached ?? null);

  useEffect(() => {
    if (cached !== undefined) {
      setTitle(cached);
      return;
    }
    let active = true;
    void fetchSiteTitle().then((value) => {
      cached = value;
      if (active) setTitle(value);
    });
    return () => {
      active = false;
    };
  }, []);

  return title;
}
