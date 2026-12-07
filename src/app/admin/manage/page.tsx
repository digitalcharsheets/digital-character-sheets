'use client';

import { AdminShell } from '@/components/admin/admin-shell';
import { AdminGamesSection } from '@/components/admin/games-section';
import { SiteSettingsSection } from '@/components/admin/site-settings-section';
import { useTranslation } from '@/context/language-context';

/**
 * Управление инстансом: режимы сайта, каталог игр и заголовок. Все мутации
 * внутри секций идут через sudoFetch.
 */
export default function AdminManagePage() {
  const { t } = useTranslation();

  return (
    <AdminShell
      active="manage"
      title={t('admin.manageTitle')}
      description={t('admin.manageSubtitle')}
    >
      <SiteSettingsSection />
      <AdminGamesSection />
    </AdminShell>
  );
}
