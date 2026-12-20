'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { FileDown, Settings2, Wrench } from 'lucide-react';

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
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ToastAction } from '@/components/ui/toast';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { useToast } from '@/hooks/use-toast';
import { downloadJSON } from '@/lib/download';
import { requestExportJson } from '@/lib/export-request';
import type { PortableTable } from '@/lib/portable-table';
import { type Character } from '@/lib/types';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: TOOLS MENU ──────────────────────────────────────────────────
 * Один вход в инструменты вместо дублей на дашборде: редактор характеристик
 * (страница) и резервная копия всех листов (действие). Живёт в шапке, поэтому
 * доступен с любого экрана; на телефоне — та же кнопка, а не отдельные пункты
 * в нижней панели.
 */
export function ToolsMenu({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { user } = useLocalAuth();
  const { toast } = useToast();
  const pathname = usePathname();
  const [backupConfirmOpen, setBackupConfirmOpen] = useState(false);
  const onStatsEditor = pathname === '/stats-editor';

  // Оба инструмента требуют сессии: редактор уводит на логин, резервная копия
  // без владельца бессмысленна. У гостя меню обещало бы действия, которых нет.
  if (!user) return null;

  // Тот же тост для обоих запросов бэкапа: сеть/401 не должны выглядеть как
  // «файл скачался». Повтор перезапускает весь бэкап, а не половину.
  const showExportFailure = (reason: 'unauthorized' | 'failed') => {
    const sessionExpired = reason === 'unauthorized';
    toast({
      variant: 'destructive',
      title: t('common.error'),
      description: sessionExpired
        ? t('common.sessionExpired')
        : t('io.backupFailed'),
      action: sessionExpired ? undefined : (
        <ToastAction
          altText={t('common.retry')}
          onClick={() => void handleBackupAll()}
        >
          {t('common.retry')}
        </ToastAction>
      ),
    });
  };

  // «Backup All»: сервер отдаёт листы и owner-столы в переносимом виде,
  // клиент складывает оба ответа в конверт 5.0 и называет файл по шаблону
  // dcs_backup_<логин>_<дата>.json.
  //
  // Ошибка сети/HTTP не должна выглядеть как «файл скачался»: пользователь
  // уходит без бэкапа, поэтому показываем тост с повтором. 401 отдельным
  // текстом: без входа повтор упадёт так же. Слишком большой бэкап не
  // обрезаем молча: файл, который импорт отвергнет, хуже понятной ошибки.
  const handleBackupAll = async () => {
    const [charactersResult, archivedResult, tablesResult] = await Promise.all([
      requestExportJson('/api/export'),
      requestExportJson('/api/export?archived=1'),
      requestExportJson('/api/export?tables=1'),
    ]);
    if (!charactersResult.ok) {
      showExportFailure(charactersResult.reason);
      return;
    }
    if (!archivedResult.ok) {
      showExportFailure(archivedResult.reason);
      return;
    }
    if (!tablesResult.ok) {
      showExportFailure(tablesResult.reason);
      return;
    }
    const { buildBackupExport, exportFileName } =
      await import('@/lib/export-utils');
    const backup = buildBackupExport(charactersResult.data as Character[], {
      account: user.username,
      archivedCharacters: archivedResult.data as Character[],
      tables: tablesResult.data as PortableTable[],
    });
    // Размер не ограничиваем: это доступ к своим данным, а лимиты 8/20 MiB
    // относятся к импорту и проверяются там. Обрезать бэкап нельзя.
    downloadJSON(backup, exportFileName('backup', { login: user.username }));
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          aria-label={t('common.tools')}
          title={t('common.tools')}
          data-testid="tools-menu-trigger"
          className={cn(className)}
        >
          <Wrench className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem asChild>
          <Link
            href="/stats-editor"
            aria-current={onStatsEditor ? 'page' : undefined}
            className={cn(
              'flex cursor-pointer items-center',
              onStatsEditor && 'bg-accent text-accent-foreground',
            )}
          >
            <Settings2 className="mr-2 h-4 w-4" />
            <span>{t('common.statsEditor')}</span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="flex cursor-pointer items-center"
          onSelect={() => setBackupConfirmOpen(true)}
          data-testid="tools-backup"
        >
          <FileDown className="mr-2 h-4 w-4" />
          <span>{t('common.backupAll')}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>

      {/* Полный бэкап содержит GM-заметки и раздатки: предупреждаем до скачивания,
          как в диалоге экспорта стола, а не после. */}
      <AlertDialog open={backupConfirmOpen} onOpenChange={setBackupConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('common.backupConfirmTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('common.backupConfirmDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              data-testid="backup-confirm"
              onClick={() => void handleBackupAll()}
            >
              {t('common.backupConfirmAction')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DropdownMenu>
  );
}
