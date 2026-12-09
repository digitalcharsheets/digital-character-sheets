// src/app/tables/page.tsx
'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Link2, PlusCircle, UserPlus } from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { PageLoader } from '@/components/loader';
import { InviteDialog } from '@/components/parties/invite-dialog';
import { JoinByCodeDialog } from '@/components/parties/join-by-code-dialog';
import { PartyCard } from '@/components/parties/party-card';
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
import { usePartyList } from '@/hooks/use-party-list';
import type { PartyView } from '@/lib/parties/types';
import { currentPathname, loginPath, newTablePath } from '@/lib/routes';

/**
 * ─── LANDMARK: TABLES PAGE (/tables) ───────────────────────────────────────
 * Полный список столов: активные и архивные, с действиями мастера. Архивные
 * столы показываются только для чтения — восстановление делает P3; карточка
 * здесь не открывает редактор и не предлагает приглашение.
 *
 * Роль — своя на каждом столе, поэтому мастер видит приглашение не на всех
 * карточках: у стола, где он игрок, такого действия нет.
 */
export default function TablesPage() {
  const { t } = useTranslation();
  const { user, isUserLoading } = useLocalAuth();
  const router = useRouter();
  const active = usePartyList(Boolean(user));
  const archived = usePartyList(Boolean(user), true);
  const [joinOpen, setJoinOpen] = useState(false);
  const [inviteParty, setInviteParty] = useState<PartyView | null>(null);

  useEffect(() => {
    if (!isUserLoading && !user) {
      router.replace(loginPath(currentPathname()));
    }
  }, [isUserLoading, user, router]);

  if (isUserLoading || !user) {
    return <PageLoader />;
  }

  const activeLoading = !active.hasLoaded;
  const hasArchived = archived.parties.length > 0;

  return (
    <AppFrame width="standard" header={{}}>
      <PageHeader
        title={t('tables.title')}
        description={t('tables.description')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setJoinOpen(true)}
            >
              <Link2 aria-hidden className="mr-2 h-4 w-4" />
              {t('dashboard.joinTitle')}
            </Button>
            <Button size="sm" asChild>
              <Link href={newTablePath()} data-testid="tables-new">
                <PlusCircle aria-hidden className="mr-2 h-4 w-4" />
                {t('tables.newTable')}
              </Link>
            </Button>
          </div>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>{t('tables.activeSection')}</CardTitle>
          <CardDescription>{t('dashboard.tablesDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          {activeLoading ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((index) => (
                <Skeleton key={index} className="h-44 w-full rounded-lg" />
              ))}
            </div>
          ) : active.loadFailed ? (
            <div className="flex flex-col items-start gap-3 rounded-lg border p-4">
              <p className="text-sm">{t('tables.loadError')}</p>
              <Button size="sm" variant="outline" onClick={active.reload}>
                {t('common.retry')}
              </Button>
            </div>
          ) : active.parties.length === 0 ? (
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
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {active.parties.map((party) => (
                <PartyCard
                  key={party.id}
                  party={party}
                  actions={
                    party.role === 'gm' ? (
                      <Button
                        variant="outline"
                        size="icon-sm"
                        aria-label={t('tables.inviteTitle')}
                        title={t('tables.inviteTitle')}
                        data-testid="party-invite"
                        onClick={() => setInviteParty(party)}
                      >
                        <UserPlus aria-hidden className="h-3.5 w-3.5" />
                      </Button>
                    ) : undefined
                  }
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {hasArchived && (
        <Card className="mt-6" data-testid="tables-archive">
          <CardHeader>
            <CardTitle>{t('tables.archiveSection')}</CardTitle>
            <CardDescription>{t('tables.archiveHint')}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {archived.parties.map((party) => (
                <PartyCard key={party.id} party={party} />
              ))}
            </div>
          </CardContent>
        </Card>
      )}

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
    </AppFrame>
  );
}
