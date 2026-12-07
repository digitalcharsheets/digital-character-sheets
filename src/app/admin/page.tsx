'use client';

import { AdminOverview } from '@/components/admin/admin-overview';
import { AdminShell } from '@/components/admin/admin-shell';
import { useTranslation } from '@/context/language-context';

/**
 * ─── LANDMARK: ADMIN PAGE (/admin) ─────────────────────────────────────────
 * Обзор: счётчики, минимальная активность и нагрузка. Таблица пользователей
 * и настройки живут на отдельных вкладках, чтобы страница не разрасталась.
 */
export default function AdminPage() {
  const { t } = useTranslation();

  return (
    <AdminShell
      active="overview"
      title={t('admin.panel')}
      description={t('admin.panelSubtitle')}
    >
      <AdminOverview />
    </AdminShell>
  );
}
