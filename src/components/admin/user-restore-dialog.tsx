'use client';

import { useEffect, useState } from 'react';

import { Loader2, RotateCcw } from 'lucide-react';

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { useSudo } from '@/context/sudo-context';
import { useToast } from '@/hooks/use-toast';
import type { AdminUserSummary } from '@/lib/admin-types';

import { adminDaysLeft } from './admin-helpers';

interface UserRestoreDialogProps {
  user: AdminUserSummary | null;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}

/**
 * ─── LANDMARK: ADMIN_USER_RESTORE ─────────────────────────────────────────
 * Восстановление аккаунта из корзины. Пока каталог в корзине, логин и
 * подтверждённый email зарезервированы, поэтому конфликт — признак
 * повреждённых индексов, а не обычный сценарий. Гостевые ссылки и сессии
 * удаляются при удалении и не возвращаются.
 */
export function UserRestoreDialog({
  user,
  onOpenChange,
  onDone,
}: UserRestoreDialogProps) {
  const { t, tPlural } = useTranslation();
  const { toast } = useToast();
  const { sudoFetch } = useSudo();

  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    setError('');
    setIsSaving(false);
  }, [user]);

  const daysLeft = adminDaysLeft(user?.expiresAt ?? null);
  const expired = daysLeft <= 0;

  const handleOpenChange = (open: boolean) => {
    if (isSaving) return;
    onOpenChange(open);
  };

  const handleRestore = async () => {
    if (!user || isSaving || expired) return;
    setError('');
    setIsSaving(true);
    try {
      const response = await sudoFetch(`/api/admin/users/${user.uid}/restore`, {
        method: 'POST',
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) {
        setError(
          data?.reason === 'trash_expired'
            ? t('admin.restoreExpired')
            : data?.error || t('admin.restoreFailed'),
        );
        return;
      }
      toast({ title: t('admin.restoredToast') });
      onDone();
    } catch {
      setError(t('admin.restoreFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <AlertDialog open={!!user} onOpenChange={handleOpenChange}>
      <AlertDialogContent data-testid="admin-restore-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{t('admin.restoreTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('admin.restoreDescription')}
            {user ? ` (${user.displayName} · @${user.username})` : ''}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-2 text-sm">
          <p className="text-muted-foreground">
            {expired
              ? t('admin.restoreExpired')
              : tPlural('admin.daysLeft', daysLeft)}
          </p>
          {error && (
            <p className="text-destructive-soft-foreground" role="alert">
              {error}
            </p>
          )}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={isSaving}>
            {t('common.cancel')}
          </AlertDialogCancel>
          <Button
            type="button"
            onClick={() => void handleRestore()}
            disabled={isSaving || expired}
          >
            {isSaving ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RotateCcw className="mr-2 h-4 w-4" />
            )}
            {t('admin.restore')}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
