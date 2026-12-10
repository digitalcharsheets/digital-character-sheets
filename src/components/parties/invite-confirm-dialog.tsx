'use client';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useTranslation } from '@/context/language-context';

/**
 * Подтверждение опасного действия с общим кодом: отзыв и перевыпуск.
 * Перевыпуск убивает старый код сразу, поэтому предупреждение говорит об
 * уже отправленных ссылках, а не только о самом столе.
 */
export function InviteConfirmDialog({
  kind,
  onOpenChange,
  onConfirm,
}: {
  kind: 'revoke' | 'reissue' | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const revoke = kind === 'revoke';

  return (
    <AlertDialog open={kind !== null} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t(
              revoke ? 'tables.inviteRevokeTitle' : 'tables.inviteReissueTitle',
            )}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t(revoke ? 'tables.inviteRevokeDesc' : 'tables.inviteReissueDesc')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            {t(revoke ? 'tables.inviteRevoke' : 'tables.inviteReissue')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
