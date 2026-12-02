'use client';

import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';

/**
 * Локальные вкладки админки: «Обзор» и «Почта». Это не глобальная навигация
 * ядра, а разделы одного консольного экрана (D12); ссылки остаются настоящими
 * URL, чтобы вкладку можно было открыть и перезагрузить.
 */
export function AdminTabs({ active }: { active: 'overview' | 'mail' }) {
  const { t } = useTranslation();
  const tabs = [
    { id: 'overview' as const, href: '/admin', label: t('admin.tabOverview') },
    { id: 'mail' as const, href: '/admin/mail', label: t('admin.mail') },
  ];

  return (
    <nav
      aria-label={t('admin.panel')}
      className="mb-5 flex flex-wrap items-center gap-2"
    >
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
