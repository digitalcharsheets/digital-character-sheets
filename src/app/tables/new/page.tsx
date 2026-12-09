// src/app/tables/new/page.tsx
'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import {
  ChevronLeft,
  Gamepad2,
  Layers,
  Loader2,
  ScrollText,
} from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { PageLoader } from '@/components/loader';
import {
  InvitePanel,
  requestInviteCode,
  toInviteInfo,
  type InviteInfo,
} from '@/components/parties/invite-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ChoiceTile } from '@/components/ui/choice-tile';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import {
  useGameCatalog,
  type CatalogEdition,
  type CatalogGame,
} from '@/hooks/use-game-catalog';
import { PARTY_LIMITS } from '@/lib/parties/limits';
import type { PartyView } from '@/lib/parties/types';
import { currentPathname, loginPath, tablePath } from '@/lib/routes';

/**
 * ─── LANDMARK: CREATE TABLE WIZARD (/tables/new) ───────────────────────────
 * Игра → редакция → параметры. Редакция фиксируется на втором шаге и после
 * создания не меняется: листы одного стола должны совпадать, иначе гранты и
 * ростер теряют смысл.
 *
 * Шаги живут в состоянии страницы, а не в query: это короткий линейный
 * сценарий без ссылок извне; кнопка «назад» возвращает на предыдущий шаг.
 * Созданный стол показывает код приглашения сразу — сервер отдаёт его один
 * раз, и второй возможности увидеть тот же код не будет.
 */
type Step = 'game' | 'edition' | 'details';

export default function NewTablePage() {
  const { t, tUnsafe } = useTranslation();
  const { user, isUserLoading } = useLocalAuth();
  const router = useRouter();

  const games = useGameCatalog();
  const [game, setGame] = useState<CatalogGame | null>(null);
  const [edition, setEdition] = useState<CatalogEdition | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [createFailed, setCreateFailed] = useState(false);
  const [nameMissing, setNameMissing] = useState(false);
  const [created, setCreated] = useState<{
    party: PartyView;
    invite: InviteInfo | null;
  } | null>(null);
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState(false);

  useEffect(() => {
    if (!isUserLoading && !user) {
      router.replace(loginPath(currentPathname()));
    }
  }, [isUserLoading, user, router]);

  const step: Step = edition ? 'details' : game ? 'edition' : 'game';

  if (isUserLoading || !user || !games) {
    return <PageLoader variant="tables" />;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!edition) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setNameMissing(true);
      return;
    }
    setSubmitting(true);
    setCreateFailed(false);
    try {
      const response = await fetch('/api/parties', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: trimmed,
          systemId: edition.id,
          ...(description.trim() ? { description: description.trim() } : {}),
        }),
      });
      if (!response.ok) throw new Error(`create_${response.status}`);
      const body = (await response.json()) as {
        party: PartyView;
        invite: {
          code: string;
          expiresAt: string;
          maxUses: number;
        } | null;
      };
      const fresh = body.invite
        ? toInviteInfo({ ...body.invite, uses: 0 })
        : null;
      setCreated({ party: body.party, invite: fresh });
      setInvite(fresh);
    } catch {
      setCreateFailed(true);
    } finally {
      setSubmitting(false);
    }
  };

  const issueInvite = async () => {
    if (!created) return;
    setInviteBusy(true);
    setInviteError(false);
    try {
      setInvite(await requestInviteCode(created.party.id));
    } catch {
      setInviteError(true);
    } finally {
      setInviteBusy(false);
    }
  };

  const steps: { id: Step; label: string; icon: typeof Gamepad2 }[] = [
    { id: 'game', label: t('tables.stepGameTitle'), icon: Gamepad2 },
    { id: 'edition', label: t('tables.stepEditionTitle'), icon: Layers },
    { id: 'details', label: t('tables.stepDetailsTitle'), icon: ScrollText },
  ];

  if (created) {
    return (
      <AppFrame width="wide" header={{}}>
        <PageHeader
          title={t('tables.createdTitle')}
          description={t('tables.createdDesc')}
        />
        <div className="mx-auto max-w-3xl">
          <Card data-testid="table-created">
            <CardHeader>
              <CardTitle>{created.party.name}</CardTitle>
              <CardDescription>
                {tUnsafe(
                  games
                    .flatMap((catalogGame) => catalogGame.editions)
                    .find((item) => item.id === created.party.systemId)
                    ?.nameKey ?? 'tables.newTitle',
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <InvitePanel
                party={created.party}
                invite={invite}
                status={undefined}
                busy={inviteBusy}
                error={inviteError}
                onIssue={() => void issueInvite()}
              />
              <Button asChild data-testid="table-created-open">
                <Link href={tablePath(created.party.id)}>
                  {t('tables.openCreated')}
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </AppFrame>
    );
  }

  return (
    <AppFrame width="wide" header={{}}>
      <PageHeader
        title={t('tables.newTitle')}
        description={t('tables.newDescription')}
      />

      <div className="mx-auto max-w-4xl">
        <ol
          className="mb-6 flex flex-wrap items-center gap-2 text-sm"
          data-testid="tables-wizard-steps"
        >
          {steps.map((item, index) => {
            const Icon = item.icon;
            const currentIndex = steps.findIndex((entry) => entry.id === step);
            const isActive = item.id === step;
            const isDone = index < currentIndex;
            return (
              <li key={item.id} className="flex items-center gap-2">
                <span
                  className={
                    isActive
                      ? 'bg-primary text-primary-foreground flex h-7 items-center gap-1.5 rounded-full px-3 font-medium'
                      : isDone
                        ? 'bg-primary/15 text-primary flex h-7 items-center gap-1.5 rounded-full px-3'
                        : 'bg-muted text-muted-foreground flex h-7 items-center gap-1.5 rounded-full px-3'
                  }
                >
                  <Icon aria-hidden className="h-3.5 w-3.5" />
                  {item.label}
                </span>
              </li>
            );
          })}
        </ol>

        {step === 'game' && (
          <Card data-testid="tables-step-game">
            <CardHeader>
              <CardTitle>{t('tables.stepGameTitle')}</CardTitle>
              <CardDescription>{t('tables.stepGameDesc')}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              {games.map((catalogGame) => (
                <ChoiceTile
                  key={catalogGame.id}
                  title={tUnsafe(catalogGame.nameKey)}
                  description={tUnsafe(catalogGame.descriptionKey)}
                  meta={catalogGame.editions
                    .map((item) => tUnsafe(item.nameKey))
                    .join(' · ')}
                  testId={`tables-game-${catalogGame.id}`}
                  onClick={() => setGame(catalogGame)}
                />
              ))}
            </CardContent>
          </Card>
        )}

        {step === 'edition' && game && (
          <Card data-testid="tables-step-edition">
            <CardHeader>
              <CardTitle>{t('tables.stepEditionTitle')}</CardTitle>
              <CardDescription>{t('tables.stepEditionDesc')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setGame(null)}
                data-testid="tables-back-games"
              >
                <ChevronLeft aria-hidden className="mr-2 h-4 w-4" />
                {t('tables.back')}
              </Button>
              <div className="grid gap-3 sm:grid-cols-2">
                {game.editions.map((item) => (
                  <ChoiceTile
                    key={item.id}
                    title={tUnsafe(item.nameKey)}
                    description={tUnsafe(item.descriptionKey)}
                    testId={`tables-edition-${item.id}`}
                    onClick={() => setEdition(item)}
                  />
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {step === 'details' && game && edition && (
          <Card data-testid="tables-step-details">
            <CardHeader>
              <CardTitle>{t('tables.stepDetailsTitle')}</CardTitle>
              <CardDescription>{t('tables.stepDetailsDesc')}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-muted-foreground mb-4 flex flex-wrap items-center gap-2 text-sm">
                <span>
                  {tUnsafe(game.nameKey)} · {tUnsafe(edition.nameKey)}
                </span>
                <span className="bg-secondary text-secondary-foreground rounded-full px-2 py-0.5 text-xs">
                  {t('tables.editionLocked')}
                </span>
              </div>
              <form onSubmit={(event) => void handleSubmit(event)}>
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="table-name">{t('tables.nameLabel')}</Label>
                    <Input
                      id="table-name"
                      data-testid="table-name-input"
                      value={name}
                      onChange={(event) => {
                        setName(event.target.value);
                        setNameMissing(false);
                      }}
                      maxLength={PARTY_LIMITS.nameChars}
                      placeholder={t('tables.namePlaceholder')}
                      aria-invalid={nameMissing || undefined}
                      aria-describedby={
                        nameMissing ? 'table-name-error' : undefined
                      }
                    />
                    {nameMissing && (
                      <p
                        id="table-name-error"
                        className="text-destructive-soft-foreground text-sm"
                      >
                        {t('tables.nameRequired')}
                      </p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="table-description">
                      {t('tables.descriptionLabel')}
                    </Label>
                    <Textarea
                      id="table-description"
                      data-testid="table-description-input"
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                      maxLength={PARTY_LIMITS.descriptionChars}
                      rows={3}
                      placeholder={t('tables.descriptionPlaceholder')}
                    />
                  </div>

                  {createFailed && (
                    <Alert variant="destructive">
                      <AlertDescription>
                        {t('tables.createFailed')}
                      </AlertDescription>
                    </Alert>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="submit"
                      disabled={submitting}
                      data-testid="table-create-submit"
                    >
                      {submitting && (
                        <Loader2
                          aria-hidden
                          className="mr-2 h-4 w-4 animate-spin"
                        />
                      )}
                      {submitting ? t('tables.creating') : t('tables.create')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setEdition(null)}
                    >
                      <ChevronLeft aria-hidden className="mr-2 h-4 w-4" />
                      {t('tables.back')}
                    </Button>
                    <Button variant="ghost" asChild>
                      <Link href="/tables">{t('common.cancel')}</Link>
                    </Button>
                  </div>
                </div>
              </form>
            </CardContent>
          </Card>
        )}
      </div>
    </AppFrame>
  );
}
