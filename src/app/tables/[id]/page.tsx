// src/app/tables/[id]/page.tsx
'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';

import { ArrowLeft, Crown, UserPlus, UserRound } from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { PageLoader } from '@/components/loader';
import { formatPartySessionDate } from '@/components/parties/format';
import { InviteDialog } from '@/components/parties/invite-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { UnavailableState } from '@/components/unavailable-state';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { getGameDefinition } from '@/games/games';
import { getGameModule } from '@/games/registry';
import type { SystemId } from '@/games/types';
import type { PartyDetailView } from '@/lib/parties/views';
import { currentPathname, loginPath, tablesPath } from '@/lib/routes';

/**
 * ─── LANDMARK: TABLE PAGE (/tables/[id]) ──────────────────────────────────
 * Карточка стола для мастера и игрока. Этап 2 даёт общий обзор и приглашение;
 * ростер, заметки, журнал и read-only лист добавляет этап 3 на этом же
 * маршруте.
 *
 * Не-участник получает `404` от API и экран «стол не найден»: существование
 * чужого стола не подтверждается.
 */
export default function TablePage() {
  const { t, tUnsafe, tPlural, language } = useTranslation();
  const { user, isUserLoading } = useLocalAuth();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const tableId = params?.id ?? '';

  const [detail, setDetail] = useState<PartyDetailView | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const [inviteOpen, setInviteOpen] = useState(false);
  const joined = searchParams.get('welcome') === '1';

  useEffect(() => {
    if (!isUserLoading && !user) {
      router.replace(loginPath(currentPathname()));
    }
  }, [isUserLoading, user, router]);

  useEffect(() => {
    if (!user || !tableId) return;
    let active = true;
    void fetch(`/api/parties/${encodeURIComponent(tableId)}`, {
      cache: 'no-store',
    })
      .then(async (response) => {
        if (response.status === 404) {
          if (active) setNotFound(true);
          return null;
        }
        if (!response.ok) throw new Error(`party_${response.status}`);
        return (await response.json()) as PartyDetailView & {
          success: boolean;
        };
      })
      .then((body) => {
        if (active && body) setDetail(body);
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      });
    return () => {
      active = false;
    };
  }, [user, tableId, retryToken]);

  // Загрузка выводится из состояния: пока нет ни карточки, ни ошибки, ни
  // «не найдено», запрос ещё идёт. Отдельный флаг в эффекте давал лишний
  // каскадный рендер.
  const isLoading = !detail && !notFound && !loadFailed;

  if (isUserLoading || !user || isLoading) {
    return <PageLoader />;
  }

  if (notFound) {
    return (
      <UnavailableState
        testId="table-not-found"
        title={t('tables.notFoundTitle')}
        description={t('tables.notFoundDesc')}
        backHref={tablesPath()}
        backLabel={t('tables.backToTables')}
      />
    );
  }

  if (loadFailed || !detail) {
    return (
      <UnavailableState
        testId="table-load-error"
        title={t('common.loadErrorTitle')}
        description={t('tables.loadError')}
        actionLabel={t('common.retry')}
        onAction={() => {
          setLoadFailed(false);
          setRetryToken((token) => token + 1);
        }}
        backHref={tablesPath()}
        backLabel={t('tables.backToTables')}
      />
    );
  }

  const { party } = detail;
  const isGm = party.role === 'gm';
  const RoleIcon = isGm ? Crown : UserRound;
  const gameModule = getGameModule(party.systemId as SystemId);
  const gameDefinition = gameModule
    ? getGameDefinition(gameModule.gameId)
    : undefined;
  const editionLabel = gameModule ? tUnsafe(gameModule.nameKey) : undefined;
  const gameLabel = gameDefinition
    ? tUnsafe(gameDefinition.nameKey)
    : undefined;
  const sessionLabel = party.lastSessionAt
    ? formatPartySessionDate(party.lastSessionAt, language)
    : t('parties.noSessions');

  return (
    <AppFrame width="standard" header={{}}>
      <div className="mb-4">
        <Button variant="ghost" size="sm" asChild>
          <Link href={tablesPath()} data-testid="table-back">
            <ArrowLeft aria-hidden className="mr-2 h-4 w-4" />
            {t('tables.backToTables')}
          </Link>
        </Button>
      </div>

      {joined && (
        <Alert variant="success" className="mb-4" data-testid="table-welcome">
          <AlertDescription>{t('tables.joinSuccess')}</AlertDescription>
        </Alert>
      )}

      <PageHeader
        eyebrow={[gameLabel, editionLabel].filter(Boolean).join(' · ')}
        title={party.name}
        description={party.description || undefined}
        meta={
          <>
            <Badge variant={isGm ? 'default' : 'secondary'} className="gap-1">
              <RoleIcon aria-hidden className="h-3 w-3" />
              {isGm ? t('parties.roleGm') : t('parties.rolePlayer')}
            </Badge>
            {party.archivedAt && (
              <Badge variant="secondary">{t('parties.archived')}</Badge>
            )}
          </>
        }
        actions={
          isGm && !party.archivedAt ? (
            <Button
              onClick={() => setInviteOpen(true)}
              data-testid="table-invite"
            >
              <UserPlus aria-hidden className="mr-2 h-4 w-4" />
              {t('tables.inviteTitle')}
            </Button>
          ) : undefined
        }
      />

      <Card data-testid="table-overview">
        <CardHeader>
          <CardTitle>{t('tables.activeSection')}</CardTitle>
          <CardDescription>{t('dashboard.tablesDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <p className="text-muted-foreground text-sm">
            {tPlural('parties.memberCount', party.memberCount)} ·{' '}
            {tPlural('parties.characterCount', party.grantCount)}
          </p>
          <p className="text-muted-foreground text-sm">
            {t('parties.lastSession')}: {sessionLabel}
          </p>
        </CardContent>
      </Card>

      {isGm && (
        <InviteDialog
          party={party}
          open={inviteOpen}
          onOpenChange={setInviteOpen}
        />
      )}
    </AppFrame>
  );
}
