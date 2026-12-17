'use client';

import { Trash2, Undo2 } from 'lucide-react';

import { ArchiveSection } from '@/components/archive/archive-section';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { formatDateMedium } from '@/lib/utils';

import { PartyCard, type PartyCardData } from './party-card';
import type { PartyTrashEntry } from './use-archive-tables';

/**
 * Столы в корзине: тот же `PartyCard`, что на главной и в архиве, но с
 * датами удаления/хранения, бейджем «В корзине» и действиями восстановления
 * и окончательного удаления. Ссылка на стол выключена: каталога по старому
 * адресу уже нет.
 */
export function ArchivePartyTrashCard({
  entries,
  accentedSystems,
  busyId,
  onRestore,
  onPurge,
}: {
  entries: PartyTrashEntry[];
  /** Системы столов, которым разрешён акцент редакции. */
  accentedSystems: ReadonlySet<string>;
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
        {entries.map((entry) => {
          const party: PartyCardData = {
            id: entry.partyId,
            name: entry.name,
            systemId: entry.systemId ?? '',
            role: 'gm',
            archivedAt: null,
            memberCount: entry.memberCount,
            grantCount: entry.grantCount,
            lastSessionAt: null,
          };
          return (
            <div
              key={entry.partyId}
              className="h-full"
              data-testid={`archive-party-trash-${entry.partyId}`}
            >
              <PartyCard
                party={party}
                accent={
                  entry.systemId ? accentedSystems.has(entry.systemId) : false
                }
                surface="muted"
                showOpenHint={false}
                showLink={false}
                extraBadge={
                  <Badge variant="secondary">{t('common.trashBadge')}</Badge>
                }
                statusLine={
                  <>
                    {t('common.deletedAt')}:{' '}
                    {formatDateMedium(entry.deletedAt, language)} ·{' '}
                    {t('common.expiresAt')}:{' '}
                    {formatDateMedium(entry.expiresAt, language)}
                  </>
                }
                actions={
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void onRestore(entry)}
                      disabled={busyId === entry.partyId}
                      data-testid={`archive-party-trash-restore-${entry.partyId}`}
                    >
                      <Undo2 aria-hidden className="mr-2 h-4 w-4" />
                      {t('common.restore')}
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="icon-md"
                      onClick={() => void onPurge(entry)}
                      disabled={busyId === entry.partyId}
                      title={t('common.deleteForever')}
                      aria-label={t('common.deleteForever')}
                      data-testid={`archive-party-trash-purge-${entry.partyId}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                }
              />
            </div>
          );
        })}
      </div>
    </ArchiveSection>
  );
}
