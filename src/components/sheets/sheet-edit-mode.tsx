'use client';

import { useCallback, useState } from 'react';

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
import { useCharacterContext } from '@/context/character-context';
import { useTranslation } from '@/context/language-context';

import { useSheetSaveRegistryStore } from './sheet-save-registry';

/**
 * Диалог ухода с неотправленными локальными черновиками: «Сохранить /
 * Не сохранять / Остаться». Показывается при выключении правки, смене секции
 * на телефоне и уходе с листа. Уже отданные в очередь записи диалогом не
 * управляются — их доводит `UnsavedIndicator`.
 */
export function SheetUnsavedDialog({
  open,
  onSave,
  onDiscard,
  onStay,
}: {
  open: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onStay: () => void;
}) {
  const { t } = useTranslation();
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onStay();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('common.unsavedChanges')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('common.unsavedChangesDesc')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onStay}>
            {t('common.stayAndEdit')}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={onDiscard}
            className="border-destructive text-destructive-soft-foreground hover:bg-destructive hover:text-destructive-foreground"
          >
            {t('common.discardAndContinue')}
          </AlertDialogAction>
          <AlertDialogAction onClick={onSave}>
            {t('auth.saveAndContinue')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export interface EditModeControl {
  editMode: boolean;
  /** Включить правку или выйти из неё (с диалогом при dirty-черновиках). */
  toggleEditMode: () => void;
  pendingExit: boolean;
  confirmSave: () => void;
  confirmDiscard: () => void;
  stay: () => void;
}

/**
 * Общий вход в единый режим правки для шапки и мобильного рейла. Выход
 * досылает черновики и сбрасывает пустые Add; если `save` не смог сохранить
 * что-то (вернул `false`), правка остаётся открытой, чтобы не потерять ввод.
 */
export function useEditModeControl(): EditModeControl {
  const { editMode, setEditMode } = useCharacterContext();
  const registry = useSheetSaveRegistryStore();
  const [pendingExit, setPendingExit] = useState(false);

  const exitEditMode = useCallback(
    (save: boolean): boolean => {
      if (save) {
        registry.saveAll();
        if (registry.hasDirty()) return false;
      }
      registry.discardAll();
      setEditMode(false);
      return true;
    },
    [registry, setEditMode],
  );

  const toggleEditMode = useCallback(() => {
    if (!editMode) {
      setEditMode(true);
      return;
    }
    if (registry.hasDirty()) {
      // Пауза автосохранения: иначе таймер или blur записали бы черновик до
      // выбора «Не сохранять».
      registry.suspendAutoSave();
      setPendingExit(true);
      return;
    }
    registry.discardAll();
    setEditMode(false);
  }, [editMode, registry, setEditMode]);

  const confirmSave = useCallback(() => {
    exitEditMode(true);
    registry.resumeAutoSave();
    setPendingExit(false);
  }, [exitEditMode, registry]);

  const confirmDiscard = useCallback(() => {
    exitEditMode(false);
    registry.resumeAutoSave();
    setPendingExit(false);
  }, [exitEditMode, registry]);

  const stay = useCallback(() => {
    registry.resumeAutoSave();
    setPendingExit(false);
  }, [registry]);

  return {
    editMode,
    toggleEditMode,
    pendingExit,
    confirmSave,
    confirmDiscard,
    stay,
  };
}
