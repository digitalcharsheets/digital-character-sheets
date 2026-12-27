'use client';

import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { useInstanceConfig } from '@/context/instance-config-context';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { cn } from '@/lib/utils';

/**
 * CTA витрины и демо: «Открыть демо» при включённом демо и переход
 * в аккаунт/панель. На /showcase авторизованный пользователь не должен
 * видеть приглашение войти — поэтому выбор зависит от сессии.
 */
export function ShowcaseActions({
  className,
  hideDemo = false,
}: {
  className?: string;
  /** На самой демо-странице ссылка «Открыть демо» не нужна. */
  hideDemo?: boolean;
}) {
  const { t } = useTranslation();
  const instance = useInstanceConfig();
  const { user, isUserLoading } = useLocalAuth();
  if (isUserLoading) return null;

  const showDemo = instance.showcase.demo && !hideDemo;
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-center gap-2',
        className,
      )}
    >
      {showDemo && (
        <Button asChild size="lg">
          <Link href="/demo">{t('showcase.openDemo')}</Link>
        </Button>
      )}
      {user ? (
        <Button asChild variant={showDemo ? 'outline' : 'default'} size="lg">
          <Link href="/">{t('common.backToDashboard')}</Link>
        </Button>
      ) : (
        <Button asChild variant={showDemo ? 'outline' : 'default'} size="lg">
          <Link href="/login">{t('common.signIn')}</Link>
        </Button>
      )}
    </div>
  );
}
