'use client';

import { Loader2 } from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { ArchivePartyTrashCard } from '@/components/parties/archive-party-trash-card';
import { ArchivePartyTrashDialog } from '@/components/parties/archive-party-trash-dialog';
import { ArchiveTablesPanel } from '@/components/parties/archive-tables-panel';
import { useArchiveTables } from '@/components/parties/use-archive-tables';
import { ArchiveCharacterPanel } from '@/components/sheets/archive/archive-character-panel';
import { ArchiveClearDialog } from '@/components/sheets/archive/archive-clear-dialog';
import { ArchiveTabBar } from '@/components/sheets/archive/archive-tab-bar';
import { useArchivePage } from '@/components/sheets/archive/use-archive-page';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';

/**
 * ─── LANDMARK: ARCHIVE PAGE (/archive) ──────────────────────────────────────
 * Три вкладки в порядке «Персонажи → Столы → Корзина»: «Персонажи» — листы,
 * убранные владельцем (хранятся бессрочно, пока не очистят), «Столы» —
 * архивные столы, «Корзина» — удалённые листы и столы (живут
 * TRASH_RETENTION_DAYS). Восстановление возвращает
 * лист или стол в активный список; очистка листов необратима и
 * подтверждается, а стол из архива удаляется в корзину отдельным действием.
 *
 * Активную вкладку задаёт `?tab=archive|trash|tables`, и это единственный
 * источник deep link: страница клиентская, поэтому query читается в эффекте
 * из `window.location`, а переключение синхронизирует адрес через
 * `history.replaceState` — без RSC-навигации ради одного флага.
 *
 * Архив листов и архивные столы приходят разными системами
 * (`useArchivePage` и `useArchiveTables`) и грузятся параллельно: вкладки не
 * должны ждать друг друга, а счётчики — появляться после переключения.
 */
export default function ArchivePage() {
  const { t } = useTranslation();
  const {
    tab,
    data,
    items,
    loading,
    error,
    busyId,
    confirm,
    selectTab,
    requestClear,
    closeClear,
    restore,
    trash,
    purge,
    clear,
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
  } = useArchiveTables();

  return (
    <AppFrame width="wide" header={{}}>
      <div className="mx-auto max-w-4xl space-y-4" data-testid="archive-page">
        {accentCss ? <style>{accentCss}</style> : null}
        <PageHeader
          title={t('common.archiveTitle')}
          description={t('common.archiveDescription')}
        />

        <ArchiveTabBar
          tab={tab}
          archiveCount={data?.archive.length ?? 0}
          tablesCount={archivedParties.length}
          trashCount={(data?.trash.length ?? 0) + partyTrash.length}
          hasItems={items.length > 0}
          onSelect={selectTab}
          onClearRequest={requestClear}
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
        ) : items.length === 0 &&
          !(tab === 'trash' && partyTrash.length > 0) ? (
          <Card data-testid="archive-empty">
            <CardHeader>
              <CardTitle className="text-base">
                {tab === 'archive'
                  ? t('common.archiveEmpty')
                  : t('common.trashEmpty')}
              </CardTitle>
              <CardDescription>
                {tab === 'archive'
                  ? t('common.archiveEmptyDesc')
                  : t('common.trashEmptyDesc')}
              </CardDescription>
            </CardHeader>
          </Card>
        ) : (
          <ArchiveCharacterPanel
            tab={tab}
            items={items}
            busyId={busyId}
            onRestore={restore}
            onTrash={trash}
            onPurge={purge}
          />
        )}

        {tab === 'trash' && partyTrash.length > 0 ? (
          <ArchivePartyTrashCard
            entries={partyTrash}
            busyId={busyTrashPartyId}
            onRestore={restoreTrashParty}
          />
        ) : null}
      </div>

      <ArchiveClearDialog
        target={confirm}
        onClose={closeClear}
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
