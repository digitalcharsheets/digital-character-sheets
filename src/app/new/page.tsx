'use client';

import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

import {
  ChevronLeft,
  Gamepad2,
  Layers,
  Loader2,
  ScrollText,
} from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ChoiceTile } from '@/components/ui/choice-tile';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { getGameDefinition } from '@/games/games';
import { listPluginManifests } from '@/games/plugin-manifests';
import { useGameModule } from '@/hooks/use-game-module';
import { characterPath } from '@/lib/routes';

/**
 * ─── LANDMARK: CREATE WIZARD ───────────────────────────────────────────────
 * Три шага: игра → редакция → форма модуля. Шаг редакции показывается всегда,
 * даже если у игры она одна: это единообразно и готово к появлению новых
 * редакций. Шаги адресуемые (`/new?game=…&edition=…`), поэтому кнопка «назад»
 * браузера работает ожидаемо.
 *
 * Список игр/редакций и их видимость приходят из `/api/games` (роль читается
 * на сервере). Если запрос не удался, показываем fallback по defaultStatus
 * реестра — страница остаётся рабочей без переопределений каталога.
 */

type WizardStep = 1 | 2 | 3;

interface CatalogEdition {
  id: string;
  nameKey: string;
  descriptionKey: string;
  status: string;
}

interface CatalogGame {
  id: string;
  nameKey: string;
  descriptionKey: string;
  editions: CatalogEdition[];
}

interface GamesResponse {
  success: boolean;
  games?: CatalogGame[];
}

/** Fallback без сервера: только опубликованные по умолчанию редакции. */
function fallbackCatalog(): CatalogGame[] {
  return listPluginManifests()
    .filter((manifest) => manifest.defaultStatus === 'published')
    .map((manifest) => {
      const gameDefinition = getGameDefinition(manifest.gameId);
      return {
        id: manifest.gameId,
        nameKey: gameDefinition?.nameKey ?? `games.${manifest.gameId}.name`,
        descriptionKey:
          gameDefinition?.descriptionKey ??
          `games.${manifest.gameId}.description`,
        editions: [
          {
            id: manifest.id,
            nameKey: `games.${manifest.id}.name`,
            descriptionKey: `games.${manifest.id}.description`,
            status: manifest.defaultStatus,
          },
        ],
      };
    });
}

function CreateStepHeader({
  title,
  description,
  backLabel,
  onBack,
  testId,
}: {
  title: string;
  description: string;
  backLabel: string;
  onBack: () => void;
  testId: string;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-headline text-xl font-semibold break-words">
          {title}
        </h2>
        <p className="text-muted-foreground text-sm">{description}</p>
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={onBack}
        className="shrink-0"
        aria-label={backLabel}
        data-testid={testId}
      >
        <ChevronLeft className="mr-2 h-4 w-4" />
        <span className="hidden sm:inline">{backLabel}</span>
      </Button>
    </div>
  );
}

export default function ManualCharacterCreationPage() {
  const { t, tUnsafe } = useTranslation();
  const { user, isUserLoading } = useLocalAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  const editionParam = searchParams.get('edition');
  const gameParam = searchParams.get('game');

  const [games, setGames] = useState<CatalogGame[] | null>(null);

  useEffect(() => {
    let active = true;
    void fetch('/api/games', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json().catch(() => null)) as GamesResponse | null;
      })
      .then((data) => {
        if (!active) return;
        setGames(data?.success && data.games ? data.games : fallbackCatalog());
      })
      .catch(() => {
        if (active) setGames(fallbackCatalog());
      });
    return () => {
      active = false;
    };
  }, []);

  const game =
    games?.find((catalogGame) => catalogGame.id === gameParam) ??
    (editionParam
      ? games?.find((catalogGame) =>
          catalogGame.editions.some((item) => item.id === editionParam),
        )
      : undefined);
  const edition = game?.editions.find((item) => item.id === editionParam);
  const { gameModule: selectedModule } = useGameModule(edition?.id);

  const step: WizardStep = edition ? 3 : game ? 2 : 1;
  // Форма выбранной редакции грузится динамически вместе с движком.
  const Form = useMemo(
    () =>
      selectedModule
        ? lazy(selectedModule.components.loadCreateForm)
        : undefined,
    [selectedModule],
  );

  const go = (query = '') => router.push(`/new${query}`);

  const steps: { number: WizardStep; label: string; icon: typeof Gamepad2 }[] =
    [
      { number: 1, label: t('games.stepGame'), icon: Gamepad2 },
      { number: 2, label: t('games.stepEdition'), icon: Layers },
      { number: 3, label: t('games.stepCharacter'), icon: ScrollText },
    ];

  if (!games) {
    return (
      <AppFrame variant="centered" width="wide" header={{}} footer={false}>
        <Loader2 className="text-muted-foreground h-8 w-8 animate-spin" />
      </AppFrame>
    );
  }

  return (
    <AppFrame width="wide" header={{}}>
      <PageHeader
        title={t('common.createNew')}
        description={t('common.buildCharacterDesc')}
      />

      <div className="mx-auto max-w-4xl">
        {/* ─── LANDMARK: WIZARD_STEPS ─── */}
        <ol
          className="mb-6 flex flex-wrap items-center gap-2 text-sm"
          data-testid="create-wizard-steps"
        >
          {steps.map((item) => {
            const Icon = item.icon;
            const isActive = item.number === step;
            const isDone = item.number < step;
            return (
              <li key={item.number} className="flex items-center gap-2">
                <span
                  className={
                    isActive
                      ? 'bg-primary text-primary-foreground flex h-7 items-center gap-1.5 rounded-full px-3 font-medium'
                      : isDone
                        ? 'bg-primary/15 text-primary flex h-7 items-center gap-1.5 rounded-full px-3'
                        : 'bg-muted text-muted-foreground flex h-7 items-center gap-1.5 rounded-full px-3'
                  }
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </span>
              </li>
            );
          })}
        </ol>

        {step === 1 && (
          <>
            <CreateStepHeader
              title={t('games.chooseGame')}
              description={t('games.chooseGameDesc')}
              backLabel={t('common.backToDashboard')}
              onBack={() => router.push('/')}
              testId="create-back-dashboard"
            />
            <Card data-testid="create-step-game">
              <CardContent className="grid gap-3 pt-6 sm:grid-cols-2">
                {games.map((catalogGame) => (
                  <ChoiceTile
                    key={catalogGame.id}
                    title={tUnsafe(catalogGame.nameKey)}
                    description={tUnsafe(catalogGame.descriptionKey)}
                    meta={catalogGame.editions
                      .map((item) => tUnsafe(item.nameKey))
                      .join(' · ')}
                    testId={`create-game-${catalogGame.id}`}
                    onClick={() =>
                      go(`?game=${encodeURIComponent(catalogGame.id)}`)
                    }
                  />
                ))}
              </CardContent>
            </Card>
          </>
        )}

        {step === 2 && game && (
          <>
            <CreateStepHeader
              title={t('games.chooseEdition')}
              description={t('games.chooseEditionDesc')}
              backLabel={t('games.backToGames')}
              onBack={() => go()}
              testId="create-back-games"
            />
            <Card data-testid="create-step-edition">
              <CardContent className="space-y-4 pt-6">
                <div className="grid gap-3 sm:grid-cols-2">
                  {game.editions.map((item) => (
                    <ChoiceTile
                      key={item.id}
                      title={tUnsafe(item.nameKey)}
                      description={tUnsafe(item.descriptionKey)}
                      testId={`create-edition-${item.id}`}
                      onClick={() =>
                        go(
                          `?game=${encodeURIComponent(game.id)}&edition=${encodeURIComponent(item.id)}`,
                        )
                      }
                    />
                  ))}
                </div>
              </CardContent>
            </Card>
          </>
        )}

        {step === 3 && game && edition && (
          <div data-testid="create-step-form">
            <CreateStepHeader
              title={`${tUnsafe(game.nameKey)} · ${
                selectedModule
                  ? tUnsafe(selectedModule.nameKey)
                  : tUnsafe(edition.nameKey)
              }`}
              description={
                selectedModule
                  ? tUnsafe(selectedModule.descriptionKey)
                  : tUnsafe(edition.descriptionKey)
              }
              backLabel={t('games.backToEditions')}
              onBack={() => go(`?game=${encodeURIComponent(game.id)}`)}
              testId="create-back-editions"
            />
            {!isUserLoading && !user && (
              <div
                data-testid="guest-draft-banner"
                className="bg-muted/40 text-muted-foreground mb-4 rounded-md border border-dashed p-3 text-sm"
              >
                {t('common.guestDraftBanner')}
              </div>
            )}
            {Form ? (
              <Suspense
                fallback={
                  <p className="text-muted-foreground text-sm">
                    {t('common.loading')}
                  </p>
                }
              >
                <Form
                  onCreated={(characterId, completion) =>
                    // Плагин сам просит панель после создания (SDK:
                    // CreateFormCompletion); ядро не знает правил игры.
                    router.push(
                      `${characterPath(characterId)}${
                        completion?.openNotes ? '?panel=notes' : ''
                      }`,
                    )
                  }
                />
              </Suspense>
            ) : (
              <p className="text-destructive-soft-foreground text-sm">
                {t('common.error')}
              </p>
            )}
          </div>
        )}
      </div>
    </AppFrame>
  );
}
