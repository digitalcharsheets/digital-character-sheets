// src/app/tables/page.tsx
'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Archive, Download, Link2, PlusCircle, UserPlus } from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { PageLoader } from '@/components/loader';
import { InviteDialog } from '@/components/parties/invite-dialog';
import { JoinByCodeDialog } from '@/components/parties/join-by-code-dialog';
import { PartyCard } from '@/components/parties/party-card';
import { TableExportDialog } from '@/components/transfer/table-export-dialog';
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
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { usePartyAccent } from '@/hooks/use-party-accent';
import { usePartyList } from '@/hooks/use-party-list';
import { useBackNavigation } from '@/hooks/use-smart-back';
import { useToast } from '@/hooks/use-toast';
import { isPlainLeftClick } from '@/lib/navigation-click';
import type { PartyView } from '@/lib/parties/shared';
import {
  currentPathname,
  loginPath,
  newTablePath,
  tablesPath,
} from '@/lib/routes';

/**
 * ─── LANDMARK: TABLES PAGE (/tables) ───────────────────────────────────────
 * Рабочий список столов: только активные. Архив живёт отдельно, в
 * `/archive?tab=tables`: badge со счётчиком ведёт туда, а прямое
 * управление (восстановление, удаление) — в архиве. Deep link
 * `/tables?archived=1` остаётся списком архива только для чтения — его можно
 * сохранить в закладку и показать игроку, но действий на нём нет.
 *
 * Убрать стол в архив может только владелец — с рабочей карточки, рядом с
 * приглашением. Это не «удаление»: каталог остаётся, `archivedAt` скрывает
 * стол из активных списков, а вернуть его можно из `/archive?tab=tables`.
 * После успеха карточка убирается локально: полная перезагрузка списка здесь
 * лишняя, а счётчик в badge растёт сразу.
 *
 * `?archived=1` читаем через `window.location` в эффекте, а не
 * `useSearchParams`: страница клиентская, но первый кадр рендерится на сервере,
 * и Suspense-обвязка ради одного query-флага только усложняла бы дерево.
 *
 * «К активным столам» из архивного вида — back-like: обычный клик возвращает
 * к предыдущему месту истории (обычно `/tables`), а холодный deep link
 * заменяет текущую запись на `/tables`, не добавляя шаг и не оставляя стрелку
 * «вперёд». Вид архива синхронизируется с URL по `popstate`, поэтому возврат
 * стрелкой шапки и браузерной кнопкой показывает тот же список.
 *
 * Роль — своя на каждом столе, поэтому мастер видит приглашение и архивацию
 * не на всех карточках: у стола, где он игрок, таких действий нет.
 */
export default function TablesPage() {
  const { t } = useTranslation();
  const { user, isUserLoading } = useLocalAuth();
  const { toast } = useToast();
  const router = useRouter();
  const { navigateBackTo } = useBackNavigation();
  const active = usePartyList(Boolean(user));
  const archived = usePartyList(Boolean(user), true);
  const [archivedView, setArchivedView] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [inviteParty, setInviteParty] = useState<PartyView | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<PartyView | null>(null);
  const [exportTarget, setExportTarget] = useState<PartyView | null>(null);
  const [busyPartyId, setBusyPartyId] = useState<string | null>(null);
  // Архивные локально, но ещё не попавшие в `archived.parties`: второй запрос
  // не перезапускаем, список активных просто фильтруем.
  const [locallyArchivedIds, setLocallyArchivedIds] = useState<string[]>([]);

  useEffect(() => {
    const sync = () =>
      setArchivedView(
        new URLSearchParams(window.location.search).get('archived') === '1',
      );
    sync();
    // Возврат из архива в активные и кнопка «назад» меняют только query:
    // без подписки вид оставался архивным до F5.
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const visibleActiveParties = useMemo(
    () =>
      active.parties.filter((party) => !locallyArchivedIds.includes(party.id)),
    [active.parties, locallyArchivedIds],
  );

  /*
    Акцент редакции — по тому списку, который реально виден: на рабочем
    экране это активные столы, на архивном — архивные. Один `<style>` на всю
    страницу; условие включения считает общий хук, как на главной у листов.
  */
  const list = archivedView ? archived : active;
  const visibleParties = archivedView ? archived.parties : visibleActiveParties;
  const { accentedSystems, accentCss } = usePartyAccent(visibleParties);

  useEffect(() => {
    if (!isUserLoading && !user) {
      router.replace(loginPath(currentPathname()));
    }
  }, [isUserLoading, user, router]);

  if (isUserLoading || !user) {
    return <PageLoader variant="tables" />;
  }

  const loading = !list.hasLoaded;
  // Счётчик badge учитывает и только что архивные столы: до перезагрузки
  // списка архива их там ещё нет.
  const freshlyArchived = locallyArchivedIds.filter(
    (id) => !archived.parties.some((party) => party.id === id),
  ).length;
  const archivedCount = archived.parties.length + freshlyArchived;

  const archiveParty = async (party: PartyView) => {
    if (busyPartyId) return;
    setBusyPartyId(party.id);
    try {
      const response = await fetch(
        `/api/parties/${encodeURIComponent(party.id)}/archive`,
        { method: 'POST' },
      );
      if (!response.ok) throw new Error(`party_archive_${response.status}`);
      setLocallyArchivedIds((previous) =>
        previous.includes(party.id) ? previous : [...previous, party.id],
      );
      toast({ title: t('tables.archivedToast'), description: party.name });
    } catch {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('tables.archiveFailed'),
      });
    } finally {
      setBusyPartyId(null);
      setArchiveTarget(null);
    }
  };

  return (
    <AppFrame width="standard" header={{}}>
      {/* Один `<style>` акцента на всю страницу: карточки одного списка
          используют одни и те же правила `[data-card-accent]`. */}
      {accentCss ? <style>{accentCss}</style> : null}
      <PageHeader
        title={t('tables.title')}
        description={
          archivedView ? t('tables.archivedViewDesc') : t('tables.description')
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {archivedView ? (
              <>
                <Button variant="outline" size="sm" asChild>
                  <Link
                    href={tablesPath()}
                    data-testid="tables-back-active"
                    onClick={(event) => {
                      // Обычный клик — назад по истории: из архива возвращаемся
                      // туда, откуда пришли, а холодный deep link заменяет
                      // запись на /tables, не добавляя шаг и не оставляя
                      // стрелку «вперёд». Модификаторы (новая вкладка) отдаём
                      // браузеру.
                      if (!isPlainLeftClick(event)) return;
                      event.preventDefault();
                      setArchivedView(false);
                      navigateBackTo(tablesPath());
                    }}
                  >
                    {t('tables.backToActive')}
                  </Link>
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <Link href="/archive?tab=tables">
                    <Archive aria-hidden className="mr-2 h-4 w-4" />
                    {t('tables.archiveSection')}
                  </Link>
                </Button>
              </>
            ) : (
              <>
                {archivedCount > 0 && (
                  <Button variant="outline" size="sm" asChild>
                    <Link
                      href="/archive?tab=tables"
                      data-testid="tables-archive-badge"
                    >
                      <Archive aria-hidden className="mr-2 h-4 w-4" />
                      {t('tables.archiveBadge', { count: archivedCount })}
                    </Link>
                  </Button>
                )}
                {visibleParties.length > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setJoinOpen(true)}
                    data-testid="tables-join"
                  >
                    <Link2 aria-hidden className="mr-2 h-4 w-4" />
                    {t('dashboard.joinTitle')}
                  </Button>
                )}
                <Button size="sm" asChild>
                  <Link href={newTablePath()} data-testid="tables-new">
                    <PlusCircle aria-hidden className="mr-2 h-4 w-4" />
                    {t('tables.newTable')}
                  </Link>
                </Button>
              </>
            )}
          </div>
        }
      />

      <Card data-testid={archivedView ? 'tables-archived-view' : undefined}>
        <CardHeader>
          <CardTitle>
            {archivedView
              ? t('tables.archiveSection')
              : t('tables.activeSection')}
          </CardTitle>
          <CardDescription>
            {archivedView
              ? t('tables.archiveHint')
              : t('dashboard.tablesDescription')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((index) => (
                <Skeleton key={index} className="h-44 w-full rounded-lg" />
              ))}
            </div>
          ) : list.loadFailed ? (
            <div className="flex flex-col items-start gap-3 rounded-lg border p-4">
              <p className="text-sm">{t('tables.loadError')}</p>
              <Button size="sm" variant="outline" onClick={list.reload}>
                {t('common.retry')}
              </Button>
            </div>
          ) : visibleParties.length === 0 ? (
            archivedView ? (
              <div
                className="flex flex-col items-start gap-3"
                data-testid="tables-archived-empty"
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
              <div
                className="flex flex-col items-start gap-3"
                data-testid="tables-empty"
              >
                <div>
                  <p className="font-medium">{t('tables.emptyTitle')}</p>
                  <p className="text-muted-foreground text-sm">
                    {t('tables.emptyDesc')}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" asChild>
                    <Link href={newTablePath()}>{t('tables.newTable')}</Link>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setJoinOpen(true)}
                  >
                    {t('dashboard.joinTitle')}
                  </Button>
                </div>
              </div>
            )
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {visibleParties.map((party) => (
                <PartyCard
                  key={party.id}
                  party={party}
                  accent={accentedSystems.has(party.systemId)}
                  surface={archivedView ? 'muted' : 'raised'}
                  showOpenHint={!archivedView}
                  actions={
                    !archivedView && party.role === 'gm' ? (
                      <div className="flex items-center gap-1">
                        <Button
                          variant="outline"
                          size="icon-sm-touch"
                          aria-label={t('tables.inviteTitle')}
                          title={t('tables.inviteTitle')}
                          data-testid="party-invite"
                          onClick={() => setInviteParty(party)}
                        >
                          <UserPlus aria-hidden className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm-touch"
                          aria-label={t('tables.exportAction')}
                          title={t('tables.exportAction')}
                          data-testid="party-export"
                          onClick={() => setExportTarget(party)}
                        >
                          <Download aria-hidden className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm-touch"
                          aria-label={t('tables.archiveAction')}
                          title={t('tables.archiveAction')}
                          data-testid="party-archive"
                          onClick={() => setArchiveTarget(party)}
                        >
                          <Archive aria-hidden className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ) : undefined
                  }
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <JoinByCodeDialog open={joinOpen} onOpenChange={setJoinOpen} />
      {inviteParty && (
        <InviteDialog
          party={inviteParty}
          open
          onOpenChange={(open) => {
            if (!open) setInviteParty(null);
          }}
        />
      )}
      <TableExportDialog
        party={exportTarget}
        open={exportTarget !== null}
        onOpenChange={(open) => {
          if (!open) setExportTarget(null);
        }}
      />

      <AlertDialog
        open={archiveTarget !== null}
        onOpenChange={(open) => {
          if (!open) setArchiveTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('tables.archiveConfirmTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('tables.archiveConfirmDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              data-testid="party-archive-confirm"
              disabled={busyPartyId === archiveTarget?.id}
              onClick={() =>
                archiveTarget ? void archiveParty(archiveTarget) : undefined
              }
            >
              {t('tables.archiveAction')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppFrame>
  );
}
