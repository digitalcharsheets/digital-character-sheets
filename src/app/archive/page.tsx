'use client';

import { useState } from 'react';

import { Loader2 } from 'lucide-react';

import { ArchiveSection } from '@/components/archive/archive-section';
import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { ArchivePartyTrashCard } from '@/components/parties/archive-party-trash-card';
import { ArchivePartyTrashDialog } from '@/components/parties/archive-party-trash-dialog';
import { ArchiveTablesPanel } from '@/components/parties/archive-tables-panel';
import { useArchiveTables } from '@/components/parties/use-archive-tables';
import { ArchiveCharacterPanel } from '@/components/sheets/archive/archive-character-panel';
import { ArchiveClearDialog } from '@/components/sheets/archive/archive-clear-dialog';
import type { Tab } from '@/components/sheets/archive/archive-model';
import { ArchiveTabBar } from '@/components/sheets/archive/archive-tab-bar';
import { useArchivePage } from '@/components/sheets/archive/use-archive-page';
import { Card, CardContent } from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';

/**
 * ─── LANDMARK: ARCHIVE PAGE (/archive) ──────────────────────────────────────
 * Три вкладки в порядке «Персонажи → Столы → Корзина»: «Персонажи» — листы,
 * убранные владельцем (хранятся бессрочно, пока не очистят), «Столы» —
 * архивные столы, «Корзина» — удалённые листы и столы (живут
 * TRASH_RETENTION_DAYS). Восстановление возвращает лист или стол в активный
 * список; очистка архива переносит записи в корзину, очистка корзины
 * необратима и подтверждается. Стол из архива удаляется в корзину отдельным
 * действием.
 *
 * Очистка общая для обеих систем: кнопка на вкладке «Корзина» чистит и листы,
 * и столы, а кнопка на «Столах» — только архив владельца. Целевое состояние
 * хранится здесь, потому что действие затрагивает оба хука.
 *
 * Активную вкладку задаёт `?tab=archive|trash|tables`, и это единственный
 * источник deep link: страница клиентская, поэтому query читается в эффекте
 * из `window.location`, а переключение синхронизирует адрес через
 * `history.replaceState` — без RSC-навигации ради одного флага.
 */
export default function ArchivePage() {
  const { t } = useTranslation();
  const [clearTarget, setClearTarget] = useState<Tab | null>(null);
  const {
    tab,
    data,
    items,
    accentedSystems: characterAccentedSystems,
    accentCss: characterAccentCss,
    loading,
    error,
    busyId,
    selectTab,
    restore,
    trash,
    purge,
    clearArchive: clearCharacterArchive,
    clearTrash: clearCharacterTrash,
  } = useArchivePage();
  const {
    parties,
    archivedParties,
    accentedSystems,
    accentCss,
    partyTrash,
    busyPartyId,
    busyTrashPartyId,
    trashTarget,
    requestTrashParty,
    closeTrashParty,
    restoreParty,
    trashParty,
    restoreTrashParty,
    purgeTrashParty,
    clearArchive: clearTableArchive,
    clearTrash: clearTableTrash,
  } = useArchiveTables();

  const hasItems =
    tab === 'archive'
      ? items.length > 0
      : tab === 'tables'
        ? archivedParties.some((party) => party.role === 'gm')
        : items.length > 0 || partyTrash.length > 0;

  const clear = async (target: Tab) => {
    try {
      if (target === 'archive') {
        await clearCharacterArchive();
      } else if (target === 'tables') {
        await clearTableArchive();
      } else {
        await Promise.all([clearCharacterTrash(), clearTableTrash()]);
      }
    } finally {
      setClearTarget(null);
    }
  };

  return (
    <AppFrame width="wide" header={{}}>
      <div className="mx-auto max-w-4xl space-y-4" data-testid="archive-page">
        {accentCss || characterAccentCss ? (
          <style>
            {[accentCss, characterAccentCss].filter(Boolean).join('\n')}
          </style>
        ) : null}
        <PageHeader
          title={t('common.archiveTitle')}
          description={t('common.archiveDescription')}
        />

        <ArchiveTabBar
          tab={tab}
          archiveCount={data?.archive.length ?? 0}
          tablesCount={archivedParties.length}
          trashCount={(data?.trash.length ?? 0) + partyTrash.length}
          hasItems={hasItems}
          onSelect={selectTab}
          onClearRequest={setClearTarget}
        />

        {error && (
          <Card>
            <CardContent className="pt-6">
              <p
                className="text-destructive-soft-foreground text-sm"
                role="alert"
              >
                {error}
              </p>
            </CardContent>
          </Card>
        )}

        {tab === 'tables' ? (
          <ArchiveTablesPanel
            parties={parties}
            archivedParties={archivedParties}
            accentedSystems={accentedSystems}
            busyPartyId={busyPartyId}
            onRestore={restoreParty}
            onTrashRequest={requestTrashParty}
          />
        ) : loading ? (
          <div className="flex justify-center p-8">
            <Loader2 className="text-muted-foreground h-6 w-6 animate-spin" />
            <span className="sr-only">{t('common.loading')}</span>
          </div>
        ) : tab === 'archive' ? (
          <ArchiveCharacterPanel
            tab="archive"
            items={items}
            busyId={busyId}
            accentedSystems={characterAccentedSystems}
            onRestore={restore}
            onTrash={trash}
            onPurge={purge}
          />
        ) : items.length > 0 || partyTrash.length > 0 ? (
          <>
            {items.length > 0 && (
              <ArchiveCharacterPanel
                tab="trash"
                items={items}
                busyId={busyId}
                accentedSystems={characterAccentedSystems}
                onRestore={restore}
                onTrash={trash}
                onPurge={purge}
              />
            )}
            {partyTrash.length > 0 && (
              <ArchivePartyTrashCard
                entries={partyTrash}
                accentedSystems={accentedSystems}
                busyId={busyTrashPartyId}
                onRestore={restoreTrashParty}
                onPurge={purgeTrashParty}
              />
            )}
          </>
        ) : (
          <ArchiveSection
            testId="archive-empty"
            title={t('common.trashEmpty')}
            description={t('common.trashEmptyDesc')}
          >
            {null}
          </ArchiveSection>
        )}
      </div>

      <ArchiveClearDialog
        target={clearTarget}
        onClose={() => setClearTarget(null)}
        onConfirm={clear}
      />

      <ArchivePartyTrashDialog
        target={trashTarget}
        onClose={closeTrashParty}
        onConfirm={trashParty}
      />
    </AppFrame>
  );
}
