'use client';

import { ShieldAlert } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { useInstanceConfig } from '@/context/instance-config-context';
import { useTranslation } from '@/context/language-context';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: PRIVATE_INSTANCE_NOTICE ─────────────────────────────────────
 * Уведомление приватного LAN-инстанса: политика и условия выключены, данные
 * под ответственностью оператора, наружу инстанс выставлять нельзя.
 *
 * Показывается только при `legal.privacy.enabled=false`; в публичном режиме
 * возвращает `null`, поэтому разметка и эталоны обычного инстанса не меняются.
 * Живёт на `/` для гостя и залогиненного: это первое, что видит игрок, и
 * единственное место, где он узнаёт о доверенной сети до входа.
 */
export function PrivateInstanceNotice({ className }: { className?: string }) {
  const { t } = useTranslation();
  const instance = useInstanceConfig();

  if (instance.privacy.enabled) return null;

  return (
    <Alert
      variant="warning"
      className={cn('mb-6', className)}
      data-testid="private-instance-notice"
    >
      <ShieldAlert className="h-4 w-4" />
      <AlertDescription>
        <p className="text-foreground font-medium">
          {t('privateInstance.title')}
        </p>
        <p className="mt-0.5">{t('privateInstance.notice')}</p>
      </AlertDescription>
    </Alert>
  );
}
