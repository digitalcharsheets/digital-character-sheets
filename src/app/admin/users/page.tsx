'use client';

import { AdminShell } from '@/components/admin/admin-shell';
import { UsersSection } from '@/components/admin/users-section';
import { useTranslation } from '@/context/language-context';

/**
 * Вкладка «Пользователи»: список, фильтры, страницы и диалоги. Обзор и
 * настройки живут на соседних вкладках.
 */
export default function AdminUsersPage() {
  const { t } = useTranslation();

  return (
    <AdminShell
      active="users"
      title={t('admin.usersTitle')}
      description={t('admin.usersPanelSubtitle')}
    >
      <UsersSection />
    </AdminShell>
  );
}
