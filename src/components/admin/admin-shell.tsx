'use client';

import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';

import { Loader2 } from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { AccessPanel } from '@/components/settings/access-panel';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';

import { AdminTabs, type AdminTab } from './admin-tabs';

/**
 * ─── LANDMARK: ADMIN SHELL ─────────────────────────────────────────────────
 * Общая рамка вкладок: локальная проверка роли (сервер всё равно проверит
 * каждый запрос), заголовок, вкладки и панель 10-минутного подтверждения.
 * Пока профиль грузится, рендерим спиннер, чтобы не мигнуть чужим экраном.
 */
export function AdminShell({
  active,
  title,
  description,
  backHref,
  children,
}: {
  active: AdminTab;
  title: string;
  description: string;
  backHref?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { user, isUserLoading } = useLocalAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isUserLoading && (!user || user.role !== 'admin')) {
      router.replace('/error/403');
    }
  }, [isUserLoading, user, router]);

  if (isUserLoading || !user || user.role !== 'admin') {
    return (
      <div className="flex h-dvh items-center justify-center">
        <Loader2
          className="text-muted-foreground h-8 w-8 animate-spin"
          aria-label={t('common.loading')}
        />
      </div>
    );
  }

  return (
    <AppFrame
      variant="wide"
      width="standard"
      header={backHref ? { backHref } : {}}
    >
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader title={title} description={description} />
        <AdminTabs active={active} />
        <AccessPanel scope="admin" sticky={false} />
        {children}
      </div>
    </AppFrame>
  );
}
