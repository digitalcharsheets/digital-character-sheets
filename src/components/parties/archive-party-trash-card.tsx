'use client';

import {
  ArchiveCardActions,
  ArchiveDangerButton,
  ArchiveRestoreButton,
} from '@/components/archive/archive-card-actions';
import { ArchiveSection } from '@/components/archive/archive-section';
import { Badge } from '@/components/ui/badge';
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
                  <ArchiveCardActions>
                    <ArchiveRestoreButton
                      kind="trash"
                      label={t('common.restore')}
                      onClick={() => void onRestore(entry)}
                      disabled={busyId === entry.partyId}
                      testId={`archive-party-trash-restore-${entry.partyId}`}
                    />
                    <ArchiveDangerButton
                      title={t('common.deleteForever')}
                      onClick={() => void onPurge(entry)}
                      disabled={busyId === entry.partyId}
                      testId={`archive-party-trash-purge-${entry.partyId}`}
                    />
                  </ArchiveCardActions>
                }
              />
            </div>
          );
        })}
      </div>
    </ArchiveSection>
  );
}
