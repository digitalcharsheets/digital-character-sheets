'use client';

import { LocalTabs } from '@/components/layout/local-tabs';
import { useTranslation } from '@/context/language-context';

/**
 * Локальные вкладки админки: «Обзор» и «Почта». Это не глобальная навигация
 * ядра, а разделы одного консольного экрана (D12); ссылки остаются настоящими
 * URL, чтобы вкладку можно было открыть и перезагрузить.
 */
export function AdminTabs({ active }: { active: 'overview' | 'mail' }) {
  const { t } = useTranslation();
  const tabs = [
    { id: 'overview', href: '/admin', label: t('admin.tabOverview') },
    { id: 'mail', href: '/admin/mail', label: t('admin.mail') },
  ];

  return <LocalTabs active={active} tabs={tabs} label={t('admin.panel')} />;
}
