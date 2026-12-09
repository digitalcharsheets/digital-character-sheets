'use client';

import Link from 'next/link';

import { FileDown, Settings2, Wrench } from 'lucide-react';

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

  // Оба инструмента требуют сессии: редактор уводит на логин, резервная копия
  // без владельца бессмысленна. У гостя меню обещало бы действия, которых нет.
  if (!user) return null;

  // «Backup All»: сервер отдаёт листы, клиент упаковывает их в стандартный
  // конверт и называет файл по шаблону dcs_characters_all_<логин>_<дата>.json.
  //
  // Ошибка сети/HTTP не должна выглядеть как «файл скачался»: пользователь
  // уходит без бэкапа, поэтому показываем тост с повтором. 401 отдельным
  // текстом: без входа повтор упадёт так же.
  const handleBackupAll = async () => {
    try {
      // export-utils тянет схемы движков и xlsx: грузим только по клику.
      const { buildBackupExport, exportFileName } =
        await import('@/lib/export-utils');
      const response = await fetch('/api/export');
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          reason?: string;
        } | null;
        const sessionExpired =
          response.status === 401 || body?.reason === 'unauthorized';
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
        return;
      }
      const exported = await response.json();
      const backup = buildBackupExport(exported as Character[], user.username);
      downloadJSON(backup, exportFileName('backup', { login: user.username }));
    } catch (error) {
      console.error('Backup export failed:', error);
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('io.backupFailed'),
        action: (
          <ToastAction
            altText={t('common.retry')}
            onClick={() => void handleBackupAll()}
          >
            {t('common.retry')}
          </ToastAction>
        ),
      });
    }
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
            className="flex cursor-pointer items-center"
          >
            <Settings2 className="mr-2 h-4 w-4" />
            <span>{t('common.statsEditor')}</span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="flex cursor-pointer items-center"
          onSelect={() => {
            void handleBackupAll();
          }}
          data-testid="tools-backup"
        >
          <FileDown className="mr-2 h-4 w-4" />
          <span>{t('common.backupAll')}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
