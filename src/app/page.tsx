// src/app/page.tsx

'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { Archive, PlusCircle, Scroll } from 'lucide-react';

import { SortableCharacterCard } from '@/components/characters/sortable-character-card';
import { DemoLandingView } from '@/components/demo-landing-view';
import { DynamicFavicon } from '@/components/dynamic-favicon';
import { ImportCharacterDialog } from '@/components/import-character-dialog';
import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { PageLoader } from '@/components/loader';
import { DashboardTables } from '@/components/parties/dashboard-tables';
import { WelcomeTracks } from '@/components/parties/welcome-tracks';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useCharacterContext } from '@/context/character-context';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { resolveCharacterSystemId } from '@/games/character-system';
import { getPluginManifest } from '@/games/registry';
import type { SystemId } from '@/games/types';
import { useEditionThemeFlags } from '@/hooks/use-edition-theme';
import { usePartyList } from '@/hooks/use-party-list';
import { useUISettings } from '@/hooks/use-ui-settings';
import { useWelcomeDismissed } from '@/hooks/use-welcome-dismissed';
import { gameAccentCss } from '@/lib/game-theme';
import { cn } from '@/lib/utils';

// LANDMARK: MAIN_DASHBOARD_PAGE
export default function DashboardPage() {
  const {
    characters,
    isLoaded,
    loadError,
    retryCharacters,
    isCompactView,
    isSmallScreen,
    pendingDraft,
    createPendingDraft,
    discardPendingDraft,
    reorderCharacters,
    toast,
  } = useCharacterContext();
  const { user, isUserLoading } = useLocalAuth();
  const { t } = useTranslation();
  const [isRetrying, setIsRetrying] = useState(false);
  const [welcomeDismissed, dismissWelcome] = useWelcomeDismissed();
  const {
    parties,
    hasLoaded: partiesLoaded,
    loadFailed: partiesLoadFailed,
    reload: reloadParties,
  } = usePartyList(Boolean(user));

  // Перетаскивание карточек: тянем только за ручку (сенсоры навешаны на неё),
  // поэтому клик по карточке и выделение текста не превращаются в drag.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const orderedIds = characters.map((character) => character.id);

  // Акцент редакции: один `<style>` на страницу, только для видимых редакций,
  // у которых админ не включил «стили ядра» и игрок не отказался от
  // оформления игр в настройках. Пока флагов нет — нейтральные карточки, чтобы
  // не было вспышки чужой темы. Системы персонажей и столов копим вместе:
  // и те и другие рисуют акцент из одной переменной `--card-accent`.
  const themeFlags = useEditionThemeFlags();
  const { gameThemeEnabled } = useUISettings();
  const accentCss = useMemo(() => {
    if (!themeFlags || !gameThemeEnabled) return '';
    const seen = new Set<string>();
    let css = '';
    const add = (systemId: string | undefined) => {
      if (!systemId || seen.has(systemId) || themeFlags[systemId]) return;
      seen.add(systemId);
      css += gameAccentCss(
        systemId,
        getPluginManifest(systemId as SystemId)?.ui?.theme,
      );
    };
    for (const character of characters) {
      add(resolveCharacterSystemId(character));
    }
    for (const party of parties) {
      add(party.systemId);
    }
    return css;
  }, [characters, parties, themeFlags, gameThemeEnabled]);
  // Какие системы столов страница разрешает красить: то же условие, что у
  // `.accent` карточки персонажа. `DashboardTables` фильтрует столы сам,
  // поэтому набор строится по всем видимым столам страницы.
  const accentedSystems = useMemo(() => {
    const accented = new Set<string>();
    if (!themeFlags || !gameThemeEnabled) return accented;
    for (const party of parties) {
      if (!themeFlags[party.systemId]) accented.add(party.systemId);
    }
    return accented;
  }, [parties, themeFlags, gameThemeEnabled]);
  const nameById = new Map(
    characters.map((character) => [character.id, character.name]),
  );
  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      t('common.reorderPicked', {
        name: nameById.get(String(active.id)) ?? '',
      }),
    onDragOver: ({ over }) =>
      t('common.reorderOver', { name: nameById.get(String(over?.id)) ?? '' }),
    onDragEnd: () => t('common.reorderDropped'),
    onDragCancel: () => t('common.reorderCancelled'),
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const oldIndex = orderedIds.indexOf(String(active.id));
    const newIndex = orderedIds.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;

    void reorderCharacters(arrayMove(orderedIds, oldIndex, newIndex)).then(
      (saved) => {
        if (saved) return;
        toast({
          title: t('common.error'),
          description: t('common.reorderFailed'),
          variant: 'destructive',
        });
      },
    );
  };

  const handleRetry = async () => {
    setIsRetrying(true);
    try {
      await retryCharacters();
    } finally {
      setIsRetrying(false);
    }
  };

  if (!isLoaded || isUserLoading) {
    return <PageLoader />;
  }

  // LANDMARK: UNREGISTERED_DEMO_VIEW_REDIRECT
  if (!user) {
    return <DemoLandingView />;
  }

  // Первый вход показываем только пустому аккаунту и только когда список
  // столов уже ответил: иначе экран мигнул бы до загрузки.
  const isFirstRun =
    partiesLoaded &&
    !partiesLoadFailed &&
    parties.length === 0 &&
    characters.length === 0 &&
    !pendingDraft &&
    !welcomeDismissed;

  return (
    <>
      <DynamicFavicon />
      <AppFrame width="standard" header={{}}>
        {/* Один `<style>` акцента на всю страницу: правила `[data-card-accent]`
            общие для карточек столов и персонажей, поэтому тег живёт выше
            секций, а не внутри списка персонажей. */}
        {accentCss ? <style>{accentCss}</style> : null}
        {/* LANDMARK: PENDING_DRAFT_BANNER
              Персонаж, начерченный гостем до входа, не создаётся автоматически
              в существующем аккаунте: он ждёт здесь явного решения. Иначе после
              входа список выглядел так, будто старые листы потерялись. */}
        {pendingDraft && (
          <Alert
            className="border-primary/30 bg-primary/5 mb-6"
            data-testid="pending-draft"
          >
            <Scroll className="text-primary h-4 w-4" />
            <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="text-foreground font-medium">
                  {t('common.pendingDraftTitle')}
                </p>
                <p className="text-muted-foreground">
                  {t('common.pendingDraftDesc').replace(
                    '{name}',
                    String(pendingDraft.name ?? '') || '—',
                  )}
                </p>
              </div>
              <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
                <Button
                  size="sm"
                  onClick={createPendingDraft}
                  data-testid="pending-draft-create"
                >
                  <PlusCircle className="mr-2 h-4 w-4" />
                  {t('common.pendingDraftCreate')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={discardPendingDraft}
                  data-testid="pending-draft-discard"
                >
                  {t('common.pendingDraftDiscard')}
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}

        <PageHeader
          eyebrow={isFirstRun ? t('dashboard.welcomeEyebrow') : undefined}
          title={
            isFirstRun ? t('dashboard.welcomeTitle') : t('dashboard.title')
          }
          description={
            isFirstRun ? t('dashboard.welcomeDesc') : t('dashboard.description')
          }
          actions={
            isFirstRun ? undefined : (
              <Button
                variant="outline"
                size="sm"
                asChild
                data-testid="open-archive"
              >
                <Link href="/archive">
                  <Archive className="h-4 w-4" />
                  {t('common.archive')}
                </Link>
              </Button>
            )
          }
        />

        {isFirstRun ? (
          <WelcomeTracks onDismiss={dismissWelcome} />
        ) : (
          <div className="flex flex-col gap-6">
            <DashboardTables
              parties={parties}
              isLoading={!partiesLoaded}
              loadFailed={partiesLoadFailed}
              onRetry={reloadParties}
              accentedSystems={accentedSystems}
            />
            <Card>
              <CardHeader>
                <CardTitle>{t('common.myCharacters')}</CardTitle>
                <CardDescription>{t('common.allHeroes')}</CardDescription>
              </CardHeader>
              <CardContent>
                {loadError && characters.length === 0 ? (
                  <div
                    data-testid="characters-load-error"
                    className="flex flex-col items-start gap-3 rounded-lg border p-4"
                  >
                    <div>
                      <p className="font-medium">
                        {t('common.loadErrorTitle')}
                      </p>
                      <p className="text-muted-foreground text-sm">
                        {t('common.loadErrorDesc')}
                      </p>
                    </div>
                    <Button
                      onClick={() => void handleRetry()}
                      disabled={isRetrying}
                    >
                      {t('common.retry')}
                    </Button>
                  </div>
                ) : (
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleDragEnd}
                    accessibility={{
                      announcements,
                      screenReaderInstructions: {
                        draggable: t('common.reorderHint'),
                      },
                    }}
                  >
                    <SortableContext
                      items={orderedIds}
                      strategy={rectSortingStrategy}
                    >
                      <div
                        className={cn(
                          'grid',
                          isSmallScreen
                            ? 'grid-cols-1 gap-4'
                            : // Колонок столько, сколько помещается при минимальной
                              // ширине карточки: 18rem (288px) в обычном виде, 16rem
                              // в компактном. Компакт ещё и ужимает шаг сетки:
                              // при шаге 16px пятая колонка на 1440 не влезает
                              // (5×256 + 4×16 больше карточки списка), при 8px —
                              // влезает. Прежняя лестница `lg:3 xl:4` не давала
                              // пятой и оставляла «мёртвую» полосу 1280–1300.
                              isCompactView
                              ? '[grid-template-columns:repeat(auto-fill,minmax(16rem,1fr))] gap-2'
                              : '[grid-template-columns:repeat(auto-fill,minmax(18rem,1fr))] gap-4',
                        )}
                      >
                        {characters.map((character) => {
                          const systemId = resolveCharacterSystemId(character);
                          return (
                            <SortableCharacterCard
                              key={character.id}
                              character={character}
                              accent={Boolean(
                                themeFlags &&
                                gameThemeEnabled &&
                                systemId &&
                                !themeFlags[systemId],
                              )}
                            />
                          );
                        })}
                        {isSmallScreen ? (
                          <Button
                            variant="outline"
                            asChild
                            className="border-muted-foreground/30 text-muted-foreground hover:border-accent hover:bg-accent/10 hover:text-accent-foreground flex h-16 w-full items-center justify-center rounded-lg border-2 border-dashed bg-transparent p-0 transition-colors duration-200 sm:h-20"
                          >
                            <Link href="/new">
                              <PlusCircle className="mr-3 h-6 w-6 sm:mr-4 sm:h-8 sm:w-8" />
                              <span className="text-sm font-semibold sm:text-base">
                                {t('common.createNew')}
                              </span>
                            </Link>
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            asChild
                            className="border-muted-foreground/30 text-muted-foreground hover:border-accent hover:bg-accent/10 hover:text-accent-foreground flex h-full min-h-[180px] w-full flex-col items-center justify-center rounded-lg border-2 border-dashed bg-transparent p-0 transition-colors duration-200 sm:min-h-[200px]"
                          >
                            <Link href="/new">
                              <PlusCircle className="mb-2 h-10 w-10 sm:h-12 sm:w-12" />
                              <span className="text-sm font-semibold sm:text-base">
                                {t('common.createNew')}
                              </span>
                            </Link>
                          </Button>
                        )}
                        <ImportCharacterDialog isPhoneView={isSmallScreen} />
                      </div>
                    </SortableContext>
                  </DndContext>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </AppFrame>
    </>
  );
}
