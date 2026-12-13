'use client';

import { ArchiveRestore, Trash2, Undo2 } from 'lucide-react';

import { DeleteCharacterDialog } from '@/components/characters/delete-character-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';
import { formatDateMedium } from '@/lib/utils';

import { type ArchiveEntry, type CharacterTab } from './archive-model';

/**
 * Карточка листа в архиве или корзине. Действия зависят от вкладки: из архива
 * лист возвращают или отправляют в корзину, из корзины — возвращают или
 * удаляют навсегда. Срок хранения показываем только в корзине: в архиве его
 * нет, листы там лежат бессрочно.
 */
export function ArchiveCharacterItem({
  entry,
  tab,
  busy,
  onRestore,
  onTrash,
  onPurge,
}: {
  entry: ArchiveEntry;
  tab: CharacterTab;
  /** Идёт запрос по этому листу — кнопки блокируются. */
  busy: boolean;
  onRestore: (entry: ArchiveEntry) => Promise<void>;
  onTrash: (entry: ArchiveEntry) => Promise<void>;
  onPurge: (entry: ArchiveEntry) => Promise<void>;
}) {
  const { t, language } = useTranslation();

  return (
    <Card data-testid={`archive-item-${entry.id}`}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="text-base break-words">
              {entry.name}
            </CardTitle>
            <CardDescription className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              {entry.systemId && (
                <Badge variant="secondary" className="text-10px">
                  {entry.systemId}
                </Badge>
              )}
              <span>
                {tab === 'archive'
                  ? t('common.archivedAt')
                  : t('common.deletedAt')}
                :{' '}
                {formatDateMedium(
                  entry.archivedAt ?? entry.deletedAt,
                  language,
                )}
              </span>
              {tab === 'trash' && entry.expiresAt && (
                <span>
                  {t('common.expiresAt')}:{' '}
                  {formatDateMedium(entry.expiresAt, language)}
                </span>
              )}
            </CardDescription>
          </div>
          <div className="flex shrink-0 gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void onRestore(entry)}
              disabled={busy}
              data-testid={`restore-${entry.id}`}
            >
              {tab === 'archive' ? (
                <ArchiveRestore className="mr-2 h-4 w-4" />
              ) : (
                <Undo2 className="mr-2 h-4 w-4" />
              )}
              {t('common.restore')}
            </Button>
            {tab === 'trash' ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-md"
                className="text-destructive-soft-foreground"
                onClick={() => void onPurge(entry)}
                disabled={busy}
                title={t('common.deleteForever')}
                aria-label={t('common.deleteForever')}
                data-testid={`purge-${entry.id}`}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            ) : (
              <DeleteCharacterDialog
                name={entry.name}
                onDelete={() => void onTrash(entry)}
                triggerVariant="ghost"
              />
            )}
          </div>
        </div>
      </CardHeader>
    </Card>
  );
}
