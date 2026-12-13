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
import type { PartyView } from '@/lib/parties/shared';

/**
 * Подтверждение переноса архивного стола в корзину. Стол у мастеров
 * восстанавливается из корзины, но действующего стола в списке больше не
 * будет, поэтому одно действие — один диалог, без «отменить» после запроса.
 */
export function ArchivePartyTrashDialog({
  target,
  onClose,
  onConfirm,
}: {
  /** `null` — диалог закрыт; иначе переносим этот стол. */
  target: PartyView | null;
  onClose: () => void;
  onConfirm: (party: PartyView) => Promise<void>;
}) {
  const { t } = useTranslation();

  return (
    <AlertDialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('common.archiveTableDeleteTitle')}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('common.archiveTableDeleteDesc')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => target && void onConfirm(target)}
            data-testid="archive-table-trash-confirm"
          >
            {t('common.archiveTableMoveToTrash')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
