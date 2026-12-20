// src/components/transfer/table-export-dialog.tsx
'use client';

import { useState } from 'react';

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
import { useToast } from '@/hooks/use-toast';
import { downloadJSON } from '@/lib/download';
import { requestExportJson } from '@/lib/export-request';
import { logConsole } from '@/lib/log';
import type { PartyView } from '@/lib/parties/shared';
import type { PortableTable } from '@/lib/portable-table';
import { buildTableExport, exportFileName } from '@/lib/table-export';

/**
 * ─── LANDMARK: TABLE EXPORT DIALOG ──────────────────────────────────────────
 * Экспорт стола — действие владельца-мастера на карточке `/tables`. Файл
 * содержит заметки мастера, раздатки и журнал, поэтому перед скачиванием
 * показывается предупреждение: это личные секреты кампании, а не публичный
 * отчёт.
 *
 * Сервер отдаёт только `PortableTable` (`?tableId=`); конверт 5.0 собирает
 * `buildTableExport` здесь, как и для листа. Имя файла —
 * `dcs_table_<имя>_<дата>.json`, дата на клиенте.
 */
export function TableExportDialog({
  party,
  open,
  onOpenChange,
}: {
  /** Стол для экспорта; `null` — диалог закрыт. */
  party: PartyView | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    if (!party || exporting) return;
    setExporting(true);
    try {
      const result = await requestExportJson(
        `/api/export?tableId=${encodeURIComponent(party.id)}`,
      );
      if (!result.ok) {
        toast({
          variant: 'destructive',
          title: t('common.error'),
          description:
            result.reason === 'unauthorized'
              ? t('common.sessionExpired')
              : t('tables.exportFailed'),
        });
        return;
      }
      const table = result.data as PortableTable;
      downloadJSON(
        buildTableExport(table),
        exportFileName('table', { name: party.name }),
      );
      toast({
        title: t('tables.exportSuccess'),
        description: party.name,
      });
    } catch (error) {
      logConsole(
        'error',
        'client.table_export.failed',
        'Table export failed:',
        error,
      );
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('tables.exportFailed'),
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent data-testid="table-export-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{t('tables.exportTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('tables.exportConfirmDesc')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
          <AlertDialogAction
            data-testid="table-export-confirm"
            disabled={exporting}
            onClick={() => void handleExport()}
          >
            {t('tables.exportAction')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
