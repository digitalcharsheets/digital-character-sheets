'use client';

import { LocalTabs } from '@/components/layout/local-tabs';
import { useTranslation } from '@/context/language-context';

export type AdminTab = 'overview' | 'users' | 'manage' | 'mail';

/**
 * Локальные вкладки админки. Ссылки остаются настоящими URL, чтобы вкладку
 * можно было открыть и перезагрузить; состояние раздела живёт в пути, а не в
 * query-параметре.
 */
export function AdminTabs({ active }: { active: AdminTab }) {
  const { t } = useTranslation();
  const tabs = [
    { id: 'overview', href: '/admin', label: t('admin.tabOverview') },
    { id: 'users', href: '/admin/users', label: t('admin.tabUsers') },
    { id: 'manage', href: '/admin/manage', label: t('admin.tabManage') },
    { id: 'mail', href: '/admin/mail', label: t('admin.mail') },
  ];

  return <LocalTabs active={active} tabs={tabs} label={t('admin.panel')} />;
}
