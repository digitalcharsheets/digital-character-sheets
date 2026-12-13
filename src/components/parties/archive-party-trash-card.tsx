'use client';

import { Undo2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';
import { formatDateMedium } from '@/lib/utils';

import type { PartyTrashEntry } from './use-archive-tables';

/**
 * Столы в корзине: отдельный блок внутри вкладки «Корзина», потому что
 * восстанавливаются они другим эндпоинтом и живут по тому же сроку хранения,
 * что и листы. Пустой список блок не рисует — заголовок без содержимого
 * выглядел бы как ошибка загрузки.
 */
export function ArchivePartyTrashCard({
  entries,
  busyId,
  onRestore,
}: {
  entries: PartyTrashEntry[];
  /** `partyId` стола, по которому сейчас идёт запрос. */
  busyId: string | null;
  onRestore: (entry: PartyTrashEntry) => Promise<void>;
}) {
  const { t, language } = useTranslation();

  return (
    <Card data-testid="archive-party-trash">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">
          {t('common.trashTablesTitle')}
        </CardTitle>
        <CardDescription className="text-xs">
          {t('common.trashTablesDesc')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {entries.map((entry) => (
          <div
            key={entry.partyId}
            className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
            data-testid={`archive-party-trash-${entry.partyId}`}
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{entry.name}</p>
              <p className="text-muted-foreground text-xs">
                {t('common.deletedAt')}:{' '}
                {formatDateMedium(entry.deletedAt, language)} ·{' '}
                {t('common.expiresAt')}:{' '}
                {formatDateMedium(entry.expiresAt, language)}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void onRestore(entry)}
              disabled={busyId === entry.partyId}
              data-testid={`archive-party-trash-restore-${entry.partyId}`}
            >
              <Undo2 aria-hidden className="mr-2 h-4 w-4" />
              {t('common.restore')}
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
