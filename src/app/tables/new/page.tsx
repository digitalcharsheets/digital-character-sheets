// src/app/tables/new/page.tsx
'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import { Gamepad2, Layers, Loader2, ScrollText } from 'lucide-react';

import { CreateStepHeader } from '@/components/creation/create-step-header';
import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { PageLoader } from '@/components/loader';
import {
  GrantAccessFields,
  type GrantAccessValue,
} from '@/components/parties/grant-access-fields';
import { GrantPresetPicker } from '@/components/parties/grant-preset-picker';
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
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ChoiceTile } from '@/components/ui/choice-tile';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { useGameCatalog } from '@/hooks/use-game-catalog';
import { useBackNavigation } from '@/hooks/use-smart-back';
import { isPlainLeftClick } from '@/lib/navigation-click';
import {
  DEFAULT_PARTY_GRANT,
  PARTY_LIMITS,
  type PartyView,
} from '@/lib/parties/shared';
import { currentPathname, loginPath, tablePath } from '@/lib/routes';

/**
 * ─── LANDMARK: CREATE TABLE WIZARD (/tables/new) ───────────────────────────
 * Игра → редакция → параметры. Редакция фиксируется на втором шаге и после
 * создания не меняется: листы одного стола должны совпадать, иначе гранты и
 * ростер теряют смысл.
 *
 * Шаги живут в query: `/tables/new` → `?game=…` → `?game=…&edition=…`.
 * Ссылка на шаг переживает F5 и deep link. Переходы и Back меняют запись
 * через `replace`, поэтому мастер занимает одну запись истории, а browser Back
 * выходит из мастера туда, откуда его открыли. Шаги скрывают стрелку шапки
 * (у них свой Back); созданный экран оставляет URL деталей и снова показывает
 * стрелку к origin (или `/tables` на холодном входе). Созданный стол
 * показывает код приглашения сразу — сервер отдаёт его один раз, и второй
 * возможности увидеть тот же код не будет.
 */
type Step = 'game' | 'edition' | 'details';

export default function NewTablePage() {
  const { t, tUnsafe } = useTranslation();
  const { user, isUserLoading } = useLocalAuth();
  const router = useRouter();
  const { navigateBackTo } = useBackNavigation();

  const games = useGameCatalog();
  const searchParams = useSearchParams();
  const gameId = searchParams.get('game');
  const editionId = searchParams.get('edition');
  const game = gameId
    ? (games?.find((catalogGame) => catalogGame.id === gameId) ?? null)
    : null;
  const edition =
    game && editionId
      ? (game.editions.find((item) => item.id === editionId) ?? null)
      : null;
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [defaultGrant, setDefaultGrant] = useState<GrantAccessValue>(() => ({
    mode: DEFAULT_PARTY_GRANT.mode,
    permissions: { ...DEFAULT_PARTY_GRANT.permissions },
  }));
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

  // Неизвестные id в deep link не оставляем в адресе: откатываемся на
  // ближайший канонический шаг, чтобы F5 и «Назад» не повторяли ошибку.
  useEffect(() => {
    if (!games) return;
    if (gameId && !game) {
      router.replace('/tables/new');
      return;
    }
    if (editionId && !edition) {
      router.replace(
        game
          ? `/tables/new?game=${encodeURIComponent(game.id)}`
          : '/tables/new',
      );
    }
  }, [games, gameId, editionId, game, edition, router]);

  const step: Step = edition ? 'details' : game ? 'edition' : 'game';
  const gameUrl = (id: string) => `/tables/new?game=${encodeURIComponent(id)}`;
  const editionUrl = (catalogGameId: string, id: string) =>
    `/tables/new?game=${encodeURIComponent(catalogGameId)}&edition=${encodeURIComponent(id)}`;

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
          settings: { defaultGrant },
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
    const createdGame = games.find((catalogGame) =>
      catalogGame.editions.some((item) => item.id === created.party.systemId),
    );
    const createdEdition = createdGame?.editions.find(
      (item) => item.id === created.party.systemId,
    );
    const createdDescription = created.party.description.trim();
    const createdSubtitle =
      createdDescription ||
      [createdGame?.nameKey, createdEdition?.nameKey]
        .filter((key): key is string => Boolean(key))
        .map((key) => tUnsafe(key))
        .join(' · ');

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
              {createdSubtitle && (
                <CardDescription>{createdSubtitle}</CardDescription>
              )}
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
                <Link
                  href={tablePath(created.party.id)}
                  onClick={(event) => {
                    // Созданный экран — подтверждение, а не место, куда стоит
                    // возвращаться: его состояние локальное, и Back на него
                    // открыл бы пустой шаг мастера. Поэтому «Открыть стол»
                    // заменяет запись, а Back со стола ведёт к origin/родителю.
                    if (!isPlainLeftClick(event)) return;
                    event.preventDefault();
                    router.replace(tablePath(created.party.id));
                  }}
                >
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
    // У шагов свой Back в заголовке; стрелка шапки скрыта, чтобы не было двух
    // кнопок «назад» с разными целями. На созданном экране (выше) стрелка есть.
    <AppFrame width="wide" header={{ back: false }}>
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
                        ? 'bg-primary/15 text-primary-soft-foreground flex h-7 items-center gap-1.5 rounded-full px-3'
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
          <>
            <CreateStepHeader
              title={t('tables.stepGameTitle')}
              description={t('tables.stepGameDesc')}
              backLabel={t('tables.backToTables')}
              onBack={() => navigateBackTo('/tables')}
              testId="tables-back-tables"
            />
            <Card data-testid="tables-step-game">
              <CardContent className="grid gap-3 pt-6 sm:grid-cols-2">
                {games.map((catalogGame) => (
                  <ChoiceTile
                    key={catalogGame.id}
                    title={tUnsafe(catalogGame.nameKey)}
                    description={tUnsafe(catalogGame.descriptionKey)}
                    meta={catalogGame.editions
                      .map((item) => tUnsafe(item.nameKey))
                      .join(' · ')}
                    testId={`tables-game-${catalogGame.id}`}
                    onClick={() => router.replace(gameUrl(catalogGame.id))}
                  />
                ))}
              </CardContent>
            </Card>
          </>
        )}

        {step === 'edition' && game && (
          <>
            <CreateStepHeader
              title={t('tables.stepEditionTitle')}
              description={t('tables.stepEditionDesc')}
              backLabel={t('tables.back')}
              onBack={() => router.replace('/tables/new')}
              testId="tables-back-games"
            />
            <Card data-testid="tables-step-edition">
              <CardContent className="grid gap-3 pt-6 sm:grid-cols-2">
                {game.editions.map((item) => (
                  <ChoiceTile
                    key={item.id}
                    title={tUnsafe(item.nameKey)}
                    description={tUnsafe(item.descriptionKey)}
                    testId={`tables-edition-${item.id}`}
                    onClick={() => router.replace(editionUrl(game.id, item.id))}
                  />
                ))}
              </CardContent>
            </Card>
          </>
        )}

        {step === 'details' && game && edition && (
          <>
            <CreateStepHeader
              title={t('tables.stepDetailsTitle')}
              description={t('tables.stepDetailsDesc')}
              backLabel={t('tables.back')}
              onBack={() => router.replace(gameUrl(game.id))}
              testId="tables-back-editions"
            />
            <Card data-testid="tables-step-details">
              <form onSubmit={(event) => void handleSubmit(event)}>
                <CardContent className="space-y-4 pt-6">
                  <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
                    <span>
                      {tUnsafe(game.nameKey)} · {tUnsafe(edition.nameKey)}
                    </span>
                    <span className="bg-secondary text-secondary-foreground rounded-full px-2 py-0.5 text-xs">
                      {t('tables.editionLocked')}
                    </span>
                  </div>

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

                  <div className="space-y-2" data-testid="table-default-access">
                    <Label>{t('tables.defaultAccessLabel')}</Label>
                    <p className="text-muted-foreground text-xs">
                      {t('tables.defaultAccessHint')}
                    </p>
                    <GrantPresetPicker
                      value={defaultGrant}
                      onChange={setDefaultGrant}
                      testIdPrefix="table-default"
                    />
                    <GrantAccessFields
                      testIdPrefix="table-default"
                      suffix="new"
                      value={defaultGrant}
                      onChange={setDefaultGrant}
                    />
                  </div>

                  {createFailed && (
                    <Alert variant="destructive">
                      <AlertDescription>
                        {t('tables.createFailed')}
                      </AlertDescription>
                    </Alert>
                  )}
                </CardContent>

                <CardFooter className="flex flex-wrap justify-end gap-2">
                  <Button type="button" variant="outline" asChild>
                    <Link
                      href="/tables"
                      onClick={(event) => {
                        if (!isPlainLeftClick(event)) return;
                        event.preventDefault();
                        navigateBackTo('/tables');
                      }}
                    >
                      {t('common.cancel')}
                    </Link>
                  </Button>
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
                </CardFooter>
              </form>
            </Card>
          </>
        )}
      </div>
    </AppFrame>
  );
}
