'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import {
  ArchiveRestore,
  Eye,
  Info,
  Loader2,
  Trash2,
  Undo2,
} from 'lucide-react';

import { DeleteCharacterDialog } from '@/components/characters/delete-character-dialog';
import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { PartyCard } from '@/components/parties/party-card';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { usePartyAccent } from '@/hooks/use-party-accent';
import { usePartyList } from '@/hooks/use-party-list';
import { useToast } from '@/hooks/use-toast';
import type { Language } from '@/lib/language';
import type { PartyView } from '@/lib/parties/shared';
import { currentPathname, loginPath, tablePath } from '@/lib/routes';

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
 * Архивные столы приходят из `GET /api/parties?archived=1` параллельно с
 * архивом листов: вкладки не должны ждать друг друга, а счётчики — появляться
 * после переключения.
 */
interface ArchiveEntry {
  id: string;
  name: string;
  systemId: string | null;
  updatedAt: string | null;
  archivedAt?: string;
  deletedAt?: string;
  expiresAt?: string;
}

interface ArchiveResponse {
  success: boolean;
  archive: ArchiveEntry[];
  trash: ArchiveEntry[];
  retentionDays: number;
}

interface PartyTrashEntry {
  partyId: string;
  name: string;
  deletedAt: string;
  expiresAt: string;
}

type CharacterTab = 'archive' | 'trash';
type Tab = CharacterTab | 'tables';

function parseTab(value: string | null): Tab {
  if (value === 'trash' || value === 'tables') return value;
  return 'archive';
}

function tabUrl(tab: Tab): string {
  return tab === 'archive' ? '/archive' : `/archive?tab=${tab}`;
}

function formatDate(
  value: string | null | undefined,
  language: Language,
): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(language === 'ru' ? 'ru-RU' : 'en-GB', {
    dateStyle: 'medium',
  }).format(date);
}

export default function ArchivePage() {
  const { t, language } = useTranslation();
  const { user, isUserLoading } = useLocalAuth();
  const { toast } = useToast();
  const router = useRouter();

  const parties = usePartyList(Boolean(user), true);

  const [data, setData] = useState<ArchiveResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('archive');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyPartyId, setBusyPartyId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<CharacterTab | null>(null);
  const [trashTarget, setTrashTarget] = useState<PartyView | null>(null);
  // Восстановленный/удалённый стол убираем локально: повторный fetch
  // перезагрузил бы обе вкладки и сбросил позицию, а нам нужно убрать карточку.
  const [removedPartyIds, setRemovedPartyIds] = useState<string[]>([]);
  const [partyTrash, setPartyTrash] = useState<PartyTrashEntry[]>([]);
  const [busyTrashPartyId, setBusyTrashPartyId] = useState<string | null>(null);

  const archivedParties = useMemo(
    () =>
      parties.parties.filter((party) => !removedPartyIds.includes(party.id)),
    [parties.parties, removedPartyIds],
  );
  const { accentedSystems, accentCss } = usePartyAccent(archivedParties);

  useEffect(() => {
    setTab(parseTab(new URLSearchParams(window.location.search).get('tab')));
  }, []);

  const selectTab = (next: Tab) => {
    setTab(next);
    window.history.replaceState(window.history.state, '', tabUrl(next));
  };

  useEffect(() => {
    if (!isUserLoading && !user) {
      router.replace(loginPath(currentPathname()));
    }
  }, [isUserLoading, user, router]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void fetch('/api/characters/archive', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`archive_load_${res.status}`);
        return (await res.json()) as ArchiveResponse;
      })
      .then((body) => {
        if (!active) return;
        setData(body);
        setError('');
      })
      .catch(() => {
        if (active) setError(t('common.archiveLoadError'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user, t]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void fetch('/api/parties/trash', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`party_trash_load_${res.status}`);
        return (await res.json()) as { parties?: PartyTrashEntry[] };
      })
      .then((body) => {
        if (active) setPartyTrash(body.parties ?? []);
      })
      .catch(() => {
        // Корзина столов не должна ломать вкладку персонажей/архив.
        if (active) setPartyTrash([]);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const items: ArchiveEntry[] =
    tab === 'trash' ? (data?.trash ?? []) : (data?.archive ?? []);

  const removeFromList = (id: string) => {
    setData((previous) => {
      if (!previous) return previous;
      return {
        ...previous,
        archive: previous.archive.filter((item) => item.id !== id),
        trash: previous.trash.filter((item) => item.id !== id),
      };
    });
  };

  const restore = async (entry: ArchiveEntry) => {
    if (busyId) return;
    setBusyId(entry.id);
    try {
      const response = await fetch(
        tab === 'archive'
          ? `/api/characters/${encodeURIComponent(entry.id)}/archive`
          : `/api/characters/${encodeURIComponent(entry.id)}/restore`,
        { method: tab === 'archive' ? 'DELETE' : 'POST' },
      );
      if (!response.ok) throw new Error(`restore_failed_${response.status}`);
      removeFromList(entry.id);
      toast({ title: t('common.characterRestored') });
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('common.restoreFailed'),
      });
    } finally {
      setBusyId(null);
    }
  };

  const trash = async (entry: ArchiveEntry) => {
    if (busyId) return;
    setBusyId(entry.id);
    try {
      const response = await fetch(
        `/api/characters/${encodeURIComponent(entry.id)}`,
        { method: 'DELETE' },
      );
      const body = (await response.json().catch(() => null)) as {
        deletedAt?: string;
        expiresAt?: string;
      } | null;
      if (!response.ok) throw new Error(`trash_failed_${response.status}`);
      setData((previous) =>
        previous
          ? {
              ...previous,
              archive: previous.archive.filter((item) => item.id !== entry.id),
              trash: [
                {
                  ...entry,
                  deletedAt: body?.deletedAt,
                  expiresAt: body?.expiresAt,
                },
                ...previous.trash,
              ],
            }
          : previous,
      );
      toast({
        title: t('common.characterDeleted'),
        description: `${entry.name} ${t('common.characterDeletedDesc')}`,
      });
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('common.trashFailed'),
      });
    } finally {
      setBusyId(null);
    }
  };

  const purge = async (entry: ArchiveEntry) => {
    if (busyId) return;
    setBusyId(entry.id);
    try {
      const response = await fetch(
        `/api/characters/trash/${encodeURIComponent(entry.id)}`,
        { method: 'DELETE' },
      );
      if (!response.ok) throw new Error(`purge_failed_${response.status}`);
      removeFromList(entry.id);
      toast({ title: t('common.characterPurged') });
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('common.clearTrashFailed'),
      });
    } finally {
      setBusyId(null);
    }
  };

  const clear = async (which: CharacterTab) => {
    try {
      const response = await fetch(
        which === 'archive'
          ? '/api/characters/archive'
          : '/api/characters/trash',
        { method: 'DELETE' },
      );
      if (!response.ok) throw new Error(`clear_failed_${response.status}`);
      // Архив переезжает в корзину, поэтому перечитываем обе вкладки:
      // счётчики и срок 14 дней должны появиться без перезагрузки.
      const fresh = await fetch('/api/characters/archive', {
        cache: 'no-store',
      });
      if (fresh.ok) {
        setData((await fresh.json()) as ArchiveResponse);
        return;
      }
      setData((previous) =>
        previous
          ? {
              ...previous,
              archive: which === 'archive' ? [] : previous.archive,
              trash: which === 'trash' ? [] : previous.trash,
            }
          : previous,
      );
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description:
          which === 'archive'
            ? t('common.clearArchiveFailed')
            : t('common.clearTrashFailed'),
      });
    } finally {
      setConfirm(null);
    }
  };

  const restoreParty = async (party: PartyView) => {
    if (busyPartyId) return;
    setBusyPartyId(party.id);
    try {
      const response = await fetch(
        `/api/parties/${encodeURIComponent(party.id)}/restore`,
        { method: 'POST' },
      );
      if (!response.ok) throw new Error(`party_restore_${response.status}`);
      setRemovedPartyIds((previous) =>
        previous.includes(party.id) ? previous : [...previous, party.id],
      );
      toast({
        title: t('common.archiveTableRestored'),
        description: party.name,
      });
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('common.archiveTableRestoreFailed'),
      });
    } finally {
      setBusyPartyId(null);
    }
  };

  const trashParty = async (party: PartyView) => {
    if (busyPartyId) return;
    setBusyPartyId(party.id);
    try {
      const response = await fetch(
        `/api/parties/${encodeURIComponent(party.id)}`,
        { method: 'DELETE' },
      );
      if (!response.ok) throw new Error(`party_trash_${response.status}`);
      setRemovedPartyIds((previous) =>
        previous.includes(party.id) ? previous : [...previous, party.id],
      );
      void fetch('/api/parties/trash', { cache: 'no-store' })
        .then(
          async (res) => (await res.json()) as { parties?: PartyTrashEntry[] },
        )
        .then((body) => setPartyTrash(body.parties ?? []))
        .catch(() => undefined);
      toast({
        title: t('common.archiveTableDeleted'),
        description: party.name,
      });
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('common.archiveTableDeleteFailed'),
      });
    } finally {
      setBusyPartyId(null);
      setTrashTarget(null);
    }
  };

  const restoreTrashParty = async (entry: PartyTrashEntry) => {
    if (busyTrashPartyId) return;
    setBusyTrashPartyId(entry.partyId);
    try {
      const response = await fetch(
        `/api/parties/trash/${encodeURIComponent(entry.partyId)}/restore`,
        { method: 'POST' },
      );
      if (!response.ok)
        throw new Error(`party_trash_restore_${response.status}`);
      setPartyTrash((previous) =>
        previous.filter((item) => item.partyId !== entry.partyId),
      );
      toast({
        title: t('common.archiveTableRestored'),
        description: entry.name,
      });
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('common.archiveTableRestoreFailed'),
      });
    } finally {
      setBusyTrashPartyId(null);
    }
  };

  return (
    <AppFrame width="wide" header={{}}>
      <div className="mx-auto max-w-4xl space-y-4" data-testid="archive-page">
        {accentCss ? <style>{accentCss}</style> : null}
        <PageHeader
          title={t('common.archiveTitle')}
          description={t('common.archiveDescription')}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2" role="tablist">
            <Button
              type="button"
              role="tab"
              aria-selected={tab === 'archive'}
              variant={tab === 'archive' ? 'default' : 'outline'}
              size="sm"
              onClick={() => selectTab('archive')}
              data-testid="archive-tab"
            >
              {t('common.archiveTabCharacters')} ({data?.archive.length ?? 0})
            </Button>
            <Button
              type="button"
              role="tab"
              aria-selected={tab === 'tables'}
              variant={tab === 'tables' ? 'default' : 'outline'}
              size="sm"
              onClick={() => selectTab('tables')}
              data-testid="tables-tab"
            >
              {t('common.archiveTabTables')} ({archivedParties.length})
            </Button>
            <Button
              type="button"
              role="tab"
              aria-selected={tab === 'trash'}
              variant={tab === 'trash' ? 'default' : 'outline'}
              size="sm"
              onClick={() => selectTab('trash')}
              data-testid="trash-tab"
            >
              {t('common.trash')} (
              {(data?.trash.length ?? 0) + partyTrash.length})
            </Button>
          </div>

          {tab !== 'tables' && items.length > 0 && (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => setConfirm(tab)}
              data-testid={tab === 'archive' ? 'clear-archive' : 'clear-trash'}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              {tab === 'archive'
                ? t('common.clearArchive')
                : t('common.clearTrash')}
            </Button>
          )}
        </div>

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
          <Card data-testid="archive-tables">
            <CardHeader>
              <CardTitle>{t('common.archiveTablesTitle')}</CardTitle>
              <CardDescription>{t('common.archiveTablesDesc')}</CardDescription>
            </CardHeader>
            <CardContent>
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
                    <p className="font-medium">
                      {t('common.archiveTablesEmpty')}
                    </p>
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
                              <div className="flex w-full flex-col items-stretch gap-2">
                                <div className="flex flex-wrap justify-end gap-2">
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => void restoreParty(party)}
                                    disabled={busyPartyId === party.id}
                                    data-testid={`archive-table-restore-${party.id}`}
                                  >
                                    <ArchiveRestore
                                      aria-hidden
                                      className="mr-2 h-4 w-4"
                                    />
                                    {t('common.archiveTableRestore')}
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setTrashTarget(party)}
                                    disabled={busyPartyId === party.id}
                                    data-testid={`archive-table-trash-${party.id}`}
                                  >
                                    <Trash2
                                      aria-hidden
                                      className="mr-2 h-4 w-4"
                                    />
                                    {t('common.archiveTableMoveToTrash')}
                                  </Button>
                                </div>
                                <span className="text-muted-foreground text-10px text-right">
                                  {t('common.archiveTableOwnerOnly')}
                                </span>
                              </div>
                            ) : (
                              <div className="flex w-full flex-col items-stretch gap-2">
                                <div className="flex flex-wrap justify-end gap-2">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    asChild
                                  >
                                    <Link
                                      href={tablePath(party.id)}
                                      data-testid={`archive-table-open-${party.id}`}
                                    >
                                      <Eye
                                        aria-hidden
                                        className="mr-2 h-4 w-4"
                                      />
                                      {t('common.archiveTableOpenReadOnly')}
                                    </Link>
                                  </Button>
                                </div>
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
              <Alert
                variant="info"
                className="mt-4"
                data-testid="archive-tables-note"
              >
                <Info aria-hidden className="h-4 w-4" />
                <AlertDescription>
                  <span className="font-semibold">
                    {t('common.archiveTablesNoteLead')}
                  </span>{' '}
                  {t('common.archiveTablesNoteText')}
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>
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
          <div className="space-y-2">
            {tab === 'trash' && (
              <p className="text-muted-foreground text-xs">
                {t('common.trashHint')}
              </p>
            )}
            {items.map((entry) => (
              <Card key={entry.id} data-testid={`archive-item-${entry.id}`}>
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
                          {formatDate(
                            entry.archivedAt ?? entry.deletedAt,
                            language,
                          )}
                        </span>
                        {tab === 'trash' && entry.expiresAt && (
                          <span>
                            {t('common.expiresAt')}:{' '}
                            {formatDate(entry.expiresAt, language)}
                          </span>
                        )}
                      </CardDescription>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void restore(entry)}
                        disabled={busyId === entry.id}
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
                          onClick={() => void purge(entry)}
                          disabled={busyId === entry.id}
                          title={t('common.deleteForever')}
                          aria-label={t('common.deleteForever')}
                          data-testid={`purge-${entry.id}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      ) : (
                        <DeleteCharacterDialog
                          name={entry.name}
                          onDelete={() => void trash(entry)}
                          triggerVariant="ghost"
                        />
                      )}
                    </div>
                  </div>
                </CardHeader>
              </Card>
            ))}

            {tab === 'trash' && partyTrash.length > 0 && (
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
                  {partyTrash.map((entry) => (
                    <div
                      key={entry.partyId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
                      data-testid={`archive-party-trash-${entry.partyId}`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {entry.name}
                        </p>
                        <p className="text-muted-foreground text-xs">
                          {t('common.deletedAt')}:{' '}
                          {formatDate(entry.deletedAt, language)} ·{' '}
                          {t('common.expiresAt')}:{' '}
                          {formatDate(entry.expiresAt, language)}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void restoreTrashParty(entry)}
                        disabled={busyTrashPartyId === entry.partyId}
                        data-testid={`archive-party-trash-restore-${entry.partyId}`}
                      >
                        <Undo2 aria-hidden className="mr-2 h-4 w-4" />
                        {t('common.restore')}
                      </Button>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </div>

      <AlertDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm === 'trash'
                ? t('common.clearTrashConfirmTitle')
                : t('common.clearArchiveConfirmTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === 'trash'
                ? t('common.clearTrashConfirmDesc')
                : t('common.clearArchiveConfirmDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => confirm && void clear(confirm)}
              data-testid="confirm-clear"
            >
              {confirm === 'trash'
                ? t('common.clearTrash')
                : t('common.clearArchive')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={trashTarget !== null}
        onOpenChange={(open) => {
          if (!open) setTrashTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('common.archiveTableDeleteTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('common.archiveTableDeleteDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => trashTarget && void trashParty(trashTarget)}
              data-testid="archive-table-trash-confirm"
            >
              {t('common.archiveTableMoveToTrash')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppFrame>
  );
}
