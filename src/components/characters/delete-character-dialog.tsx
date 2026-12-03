'use client';

import { Trash2 } from 'lucide-react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { cn } from '@/lib/utils';

/**
 * Подтверждение удаления листа. Одинаково для компактной и обычной карточки:
 * кнопка-корзина, диалог и тексты не должны расходиться между вёрстками.
 */
export function DeleteCharacterDialog({
  name,
  onDelete,
  dense = false,
  triggerVariant = 'destructive',
}: {
  name: string;
  onDelete: () => void;
  /** Плотный вид карточки: кнопка ниже 36 px, иначе она не влезает в ряд. */
  dense?: boolean;
  /** В архиве хватает тихой иконки: красная заливка слишком акцентна. */
  triggerVariant?: 'destructive' | 'ghost';
}) {
  const { t } = useTranslation();

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant={triggerVariant}
          size="icon"
          className={cn(
            triggerVariant === 'ghost'
              ? 'text-destructive-soft-foreground h-8 w-8 shrink-0'
              : 'h-11 w-11 shrink-0 sm:h-9 sm:w-9',
            triggerVariant === 'destructive' && dense && 'sm:h-8 sm:w-8',
          )}
          title={t('common.delete')}
          aria-label={t('common.delete')}
          data-testid="delete-character"
        >
          <Trash2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent
        onClick={(event) => {
          event.stopPropagation();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{t('common.confirmDelete')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('common.deleteWarning')}
            {name}.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={onDelete}>
            {t('common.delete')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
