'use client';

import { Trash2, Undo2 } from 'lucide-react';

import { ArchiveSection } from '@/components/archive/archive-section';
import { EntityCard } from '@/components/entity-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { formatDateMedium } from '@/lib/utils';

import type { PartyTrashEntry } from './use-archive-tables';

/**
 * Столы в корзине: отдельный блок внутри вкладки «Корзина», потому что
 * восстанавливаются они другим эндпоинтом и живут по тому же сроку хранения,
 * что и листы. Карточка собирается из общего `EntityCard`, как у листов,
 * столов на дашборде и в архиве; отличие только в системе-владельце.
 */
export function ArchivePartyTrashCard({
  entries,
  busyId,
  onRestore,
  onPurge,
}: {
  entries: PartyTrashEntry[];
  /** `partyId` стола, по которому сейчас идёт запрос. */
  busyId: string | null;
  onRestore: (entry: PartyTrashEntry) => Promise<void>;
  onPurge: (entry: PartyTrashEntry) => Promise<void>;
}) {
  const { t, language } = useTranslation();

  return (
    <ArchiveSection
      testId="archive-party-trash"
      title={t('common.trashTablesTitle')}
      description={t('common.trashTablesDesc')}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {entries.map((entry) => (
          <EntityCard
            key={entry.partyId}
            data-testid={`archive-party-trash-${entry.partyId}`}
            surface="muted"
            className="focus-within:ring-ring p-4 focus-within:ring-2"
            title={entry.name}
            titleClassName="mt-3"
            badges={<Badge variant="secondary">{t('common.trashBadge')}</Badge>}
            descriptionClassName="mt-2 flex flex-wrap items-center gap-2 text-xs"
            description={
              <>
                <span>
                  {t('common.deletedAt')}:{' '}
                  {formatDateMedium(entry.deletedAt, language)}
                </span>
                <span>
                  {t('common.expiresAt')}:{' '}
                  {formatDateMedium(entry.expiresAt, language)}
                </span>
              </>
            }
            footerClassName="flex-wrap items-end justify-end gap-2 pt-3"
            footer={
              <>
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
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-md"
                  className="text-destructive-soft-foreground"
                  onClick={() => void onPurge(entry)}
                  disabled={busyId === entry.partyId}
                  title={t('common.deleteForever')}
                  aria-label={t('common.deleteForever')}
                  data-testid={`archive-party-trash-purge-${entry.partyId}`}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </>
            }
          />
        ))}
      </div>
    </ArchiveSection>
  );
}
