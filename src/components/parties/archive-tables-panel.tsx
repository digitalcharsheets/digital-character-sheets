'use client';

import Link from 'next/link';

import { Eye, Loader2 } from 'lucide-react';

import {
  ArchiveCardActions,
  ArchiveDangerButton,
  ArchiveRestoreButton,
} from '@/components/archive/archive-card-actions';
import { ArchiveRuleNote } from '@/components/archive/archive-rule-note';
import { ArchiveSection } from '@/components/archive/archive-section';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import type { PartyListState } from '@/hooks/use-party-list';
import type { PartyView } from '@/lib/parties/shared';
import { tablePath } from '@/lib/routes';

import { PartyCard } from './party-card';

/**
 * Вкладка «Столы»: архивные столы и действия по роли. Мастер восстанавливает
 * стол или отправляет его в корзину, игрок открывает архивный стол только для
 * чтения — сервер всё равно не даст игроку управлять чужим столом, поэтому
 * кнопки различаются сразу, а не после отказа.
 */
export function ArchiveTablesPanel({
  parties,
  archivedParties,
  accentedSystems,
  busyPartyId,
  onRestore,
  onTrashRequest,
}: {
  parties: PartyListState;
  archivedParties: PartyView[];
  accentedSystems: ReadonlySet<string>;
  busyPartyId: string | null;
  onRestore: (party: PartyView) => Promise<void>;
  onTrashRequest: (party: PartyView) => void;
}) {
  const { t } = useTranslation();

  return (
    <ArchiveSection
      testId="archive-tables"
      title={t('common.archiveTablesTitle')}
      description={t('common.archiveTablesDesc')}
      note={<ArchiveRuleNote subject="table" />}
    >
      {parties.isLoading ? (
        <div className="flex justify-center p-8">
          <Loader2 className="text-muted-foreground h-6 w-6 animate-spin" />
          <span className="sr-only">{t('common.loading')}</span>
        </div>
      ) : parties.loadFailed ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border p-4">
          <p className="text-sm" role="alert">
            {t('common.archiveTablesLoadError')}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={parties.reload}
            data-testid="archive-tables-retry"
          >
            {t('common.retry')}
          </Button>
        </div>
      ) : archivedParties.length === 0 ? (
        <div
          className="flex flex-col items-start gap-3"
          data-testid="archive-tables-empty"
        >
          <div>
            <p className="font-medium">{t('common.archiveTablesEmpty')}</p>
            <p className="text-muted-foreground text-sm">
              {t('common.archiveTablesEmptyDesc')}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {archivedParties.map((party) => {
            const isOwner = party.role === 'gm';
            return (
              <div
                key={party.id}
                className="h-full"
                data-testid={`archive-table-${party.id}`}
              >
                <PartyCard
                  party={party}
                  accent={accentedSystems.has(party.systemId)}
                  surface="muted"
                  showOpenHint={false}
                  actions={
                    isOwner ? (
                      <ArchiveCardActions>
                        <ArchiveRestoreButton
                          kind="archive"
                          label={t('common.restore')}
                          onClick={() => void onRestore(party)}
                          disabled={busyPartyId === party.id}
                          testId={`archive-table-restore-${party.id}`}
                        />
                        <ArchiveDangerButton
                          title={t('common.moveToTrash')}
                          onClick={() => onTrashRequest(party)}
                          disabled={busyPartyId === party.id}
                          testId={`archive-table-trash-${party.id}`}
                        />
                      </ArchiveCardActions>
                    ) : (
                      <div className="flex w-full flex-col items-stretch gap-2">
                        <ArchiveCardActions>
                          <Button
                            type="button"
                            size="touch"
                            variant="outline"
                            asChild
                          >
                            <Link
                              href={tablePath(party.id)}
                              data-testid={`archive-table-open-${party.id}`}
                            >
                              <Eye aria-hidden className="mr-2 h-4 w-4" />
                              {t('common.archiveTableOpenReadOnly')}
                            </Link>
                          </Button>
                        </ArchiveCardActions>
                        <span className="text-muted-foreground text-10px text-right">
                          {t('common.archiveTablePlayerRestore')}
                        </span>
                      </div>
                    )
                  }
                />
              </div>
            );
          })}
        </div>
      )}
    </ArchiveSection>
  );
}
