'use client';

import Link from 'next/link';

import { Button } from '@/components/ui/button';

export interface LocalTab {
  id: string;
  href: string;
  label: string;
}

/**
 * ─── LANDMARK: LOCAL TABS ───────────────────────────────────────────────────
 * Один паттерн локальных разделов для `/admin` и `/settings`: Button size="sm",
 * без иконок, flex-wrap, настоящие Link с `aria-current`. Один источник —
 * чтобы кабинет и админка не разъезжались по форме (D13).
 */
export function LocalTabs({
  active,
  tabs,
  label,
}: {
  active: string;
  tabs: LocalTab[];
  label: string;
}) {
  return (
    <nav aria-label={label} className="mb-5 flex flex-wrap items-center gap-2">
      {tabs.map((tab) => (
        <Button
          key={tab.id}
          asChild
          size="sm"
          variant={active === tab.id ? 'default' : 'outline'}
        >
          <Link
            href={tab.href}
            aria-current={active === tab.id ? 'page' : undefined}
          >
            {tab.label}
          </Link>
        </Button>
      ))}
    </nav>
  );
}
