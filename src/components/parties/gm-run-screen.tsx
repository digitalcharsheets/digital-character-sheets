'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { AlertTriangle, Maximize, ZoomIn, ZoomOut } from 'lucide-react';

import { PageLoader } from '@/components/loader';
import { SceneCanvas } from '@/components/scene/scene-canvas';
import type { SceneListData } from '@/components/scene/scene-client';
import { SceneMemberColorsProvider } from '@/components/scene/scene-member-colors';
import {
  runTokenHp,
  sceneMemberVitalsFromRoster,
} from '@/components/scene/scene-member-vitals';
import { useOcclusionMode } from '@/components/scene/use-occlusion-mode';
import type { PartyDetailResponse } from '@/components/tables/data/use-table-data';
import { useTableResource } from '@/components/tables/data/use-table-resource';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { UnavailableState } from '@/components/unavailable-state';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { useToast } from '@/hooks/use-toast';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
import {
  currentPathname,
  loginPath,
  tablePath,
  tablesPath,
} from '@/lib/routes';
import {
  tokenGroupMembers,
  type SceneRecord,
  type SceneTokenKind,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

import { GmRunAddPcDialog } from './gm-run-add-pc-dialog';
import { GmRunHeader } from './gm-run-header';
import { tableScenesPath } from './gm-run-routes';
import { GmRunScenes } from './gm-run-scenes';
import { GmRunTokenPanel } from './gm-run-token-panel';
import { tokenDotColor } from './gm-run-tokens';
import { SceneConflictDialog } from './scene-conflict-dialog';
import { useGmRun } from './use-gm-run';
import { useTvViewOverride, type TvViewSetting } from './use-tv-view';

/** Запоминаем выбор панели на планшете между заходами в ведение. */
const RUN_PANEL_STORAGE_KEY = 'dcs-gm-run-panel';

/**
 * ─── LANDMARK: GM WORKSPACE RUN SCREEN (/tables/[id]/gm) ──────────────────
 * Экран ведения игры в мастерской `/tables/[id]/gm`. Доступен только мастеру стола: игроку и
 * постороннему показывается понятный отказ, архивному столу — отказ с
 * возвратом. Здесь же проверяются сессия и членство (через API); сам экран
 * собирается из шапки, списка сцен, карты (`SceneCanvas` с `runMode`) и
 * панели токенов/инициативы.
 *
 * Раскладка: планшет — основной (полоса сцен сверху, карта и панель 340 px),
 * десктоп — три колонки (сцены слева), телефон — только чтение (карта без
 * взаимодействия и список токенов без кнопок). Все три темы — на токенах.
 */

const KIND_LABEL: Record<
  SceneTokenKind,
  'scenes.kindPc' | 'scenes.kindNpc' | 'scenes.kindEnemy'
> = {
  pc: 'scenes.kindPc',
  npc: 'scenes.kindNpc',
  enemy: 'scenes.kindEnemy',
};

/** «Локация · Глава» для шапки; у одиночной сцены — только глава. */
function sceneContext(
  list: SceneListData | null,
  scene: SceneRecord | null,
): string {
  if (!list || !scene) return '';
  const location = scene.locationId
    ? list.locations.find((item) => item.id === scene.locationId)
    : undefined;
  const chapterId = location?.chapterId ?? scene.chapterId;
  const chapter = chapterId
    ? list.chapters.find((item) => item.id === chapterId)
    : undefined;
  return [location?.name, chapter?.name].filter(Boolean).join(' · ');
}

/**
 * Вход на маршрут: сессия, карточка стола и роль. Данные карточки уже
 * проверены сервером (членство — 404, чужой стол — 403), поэтому клиент лишь
 * показывает понятное состояние, а не угадывает доступ.
 */
export function GmRunScreen({
  tableId,
  initialSceneId = null,
}: {
  tableId: string;
  /** Сцена из `?scene=`: открыть её без автоматического эфира. */
  initialSceneId?: string | null;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const { user, isUserLoading } = useLocalAuth();
  const userId = user?.uid ?? null;

  useEffect(() => {
    if (!isUserLoading && !userId) {
      router.replace(loginPath(currentPathname()));
    }
  }, [isUserLoading, router, userId]);

  const detail = useTableResource<PartyDetailResponse>(
    `/api/parties/${encodeURIComponent(tableId)}`,
    Boolean(userId) && Boolean(tableId),
    0,
  );

  const loading =
    isUserLoading ||
    !userId ||
    (!detail.data &&
      detail.status !== 'not_found' &&
      detail.status !== 'failed' &&
      detail.status !== 'forbidden');

  if (loading) return <PageLoader variant="tables" />;

  if (detail.notFound) {
    return (
      <UnavailableState
        testId="gm-run-not-found"
        layout="shell"
        title={t('tables.notFoundTitle')}
        description={t('tables.notFoundDesc')}
        backHref={tablesPath()}
        backLabel={t('tables.backToTables')}
      />
    );
  }

  if (detail.status === 'forbidden' || detail.data?.party.role !== 'gm') {
    return (
      <UnavailableState
        testId="gm-run-forbidden"
        layout="shell"
        title={t('scenes.runForbiddenTitle')}
        description={t('scenes.runForbiddenDesc')}
        backHref={tablePath(tableId)}
        backLabel={t('scenes.runBackToTable')}
      />
    );
  }

  if (detail.status === 'failed' || !detail.data) {
    return (
      <UnavailableState
        testId="gm-run-load-error"
        layout="shell"
        title={t('common.loadErrorTitle')}
        description={t('tables.loadError')}
        actionLabel={t('common.retry')}
        onAction={detail.reload}
        backHref={tablePath(tableId)}
        backLabel={t('scenes.runBackToTable')}
      />
    );
  }

  if (detail.data.party.archivedAt) {
    return (
      <UnavailableState
        testId="gm-run-archived"
        layout="shell"
        title={t('scenes.runArchivedTitle')}
        description={t('scenes.runArchivedDesc')}
        backHref={tablePath(tableId)}
        backLabel={t('scenes.runBackToTable')}
      />
    );
  }

  return (
    <GmRunWorkspace
      partyId={detail.data.party.id}
      initialSceneId={initialSceneId}
    />
  );
}

/** Карточка состояния внутри экрана: пусто, ошибка, отказ без сцены. */
function RunNotice({
  testId,
  icon,
  title,
  description,
  children,
}: {
  testId: string;
  icon?: boolean;
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      data-testid={testId}
      className="border-border bg-background mx-auto flex w-full max-w-md flex-col items-center gap-2 rounded-lg border p-5 text-center"
    >
      {icon ? (
        <AlertTriangle
          aria-hidden
          className="text-warning-soft-foreground h-6 w-6"
        />
      ) : null}
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="text-muted-foreground text-sm">{description}</p>
      {children ? (
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          {children}
        </div>
      ) : null}
    </div>
  );
}

function GmRunWorkspace({
  partyId,
  initialSceneId,
}: {
  partyId: string;
  initialSceneId: string | null;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { isSmallScreen, isTabletScreen } = useViewportFlags();
  // Телефон — только просмотр: без drag, правок, добавления и
  // переключения сцен. Планшет и десктоп — полный экран ведения.
  const readOnly = isSmallScreen;
  const run = useGmRun({ partyId, readOnly, initialSceneId });
  // Живые HP связанных листов для карты, списка и панели: ростер уже
  // загружен контроллером, отдельных запросов на рендер нет.
  const memberVitals = useMemo(
    () => sceneMemberVitalsFromRoster(run.roster),
    [run.roster],
  );
  const tv = useTvViewOverride(partyId, !readOnly);
  // Режим перекрытий — настройка устройства мастера, а не стола: ТВ читает
  // свой localStorage и остаётся на собственном выборе.
  const { mode: occlusionMode, toggle: toggleOcclusion } = useOcclusionMode();
  const [addOpen, setAddOpen] = useState(false);
  // Панель токенов на планшете по умолчанию свёрнута: карта важнее. На
  // десктопе она всегда открыта, на телефоне панели нет вовсе. Выбор на
  // планшете запоминается, чтобы не сворачивать её каждый раз заново.
  const [panelOpen, setPanelOpen] = useState(false);
  useEffect(() => {
    try {
      setPanelOpen(
        window.localStorage.getItem(RUN_PANEL_STORAGE_KEY) === 'open',
      );
    } catch {
      // Хранилище недоступно — остаётся свёрнутая по умолчанию панель.
    }
  }, []);
  const togglePanel = useCallback(() => {
    setPanelOpen((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(
          RUN_PANEL_STORAGE_KEY,
          next ? 'open' : 'closed',
        );
      } catch {
        // Хранилище недоступно — состояние живёт до перезагрузки.
      }
      return next;
    });
  }, []);
  const panelVisible = !isTabletScreen || panelOpen;
  const { scene, list } = run;
  const context = sceneContext(list, scene);
  const mapFill = !readOnly;

  const handleTvViewChange = (value: TvViewSetting) => {
    const next = value === 'auto' ? null : value;
    void tv.pushTvView(next).then((ok) => {
      toast(
        ok
          ? { title: t('scenes.runTvViewSaved') }
          : {
              variant: 'destructive',
              title: t('scenes.runTvViewFailed'),
            },
      );
    });
  };

  const handlePickPc = (entry: Parameters<typeof run.addPlayerToken>[0]) => {
    const outcome = run.addPlayerToken(entry);
    if (outcome === 'added') {
      toast({ title: t('scenes.runAddPlayerAdded') });
    } else if (outcome === 'existing') {
      toast({ title: t('scenes.runAddPlayerExisting') });
    } else if (outcome === 'limit') {
      toast({
        variant: 'destructive',
        title: t('scenes.runAddPlayerLimit'),
      });
    }
  };

  const body = (() => {
    if (run.listError && !list) {
      return (
        <RunNotice
          testId="gm-run-list-error"
          icon
          title={t('scenes.loadError')}
          description={t('scenes.runSceneError')}
        >
          <Button onClick={() => void run.retryList()}>
            {t('scenes.retry')}
          </Button>
          <Button variant="outline" onClick={() => void run.goBack()}>
            {t('scenes.runBackToTable')}
          </Button>
        </RunNotice>
      );
    }
    if (!list) {
      return (
        <div className="flex h-full flex-col gap-2 p-3">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="min-h-0 flex-1" />
        </div>
      );
    }
    if (list.scenes.length === 0) {
      return (
        <RunNotice
          testId="gm-run-empty"
          title={t('scenes.runEmptyTitle')}
          description={t('scenes.runEmptyDesc')}
        >
          <Button asChild>
            <Link href={tableScenesPath(partyId)}>
              {t('scenes.runGoToScenes')}
            </Link>
          </Button>
          <Button variant="outline" onClick={() => void run.goBack()}>
            {t('scenes.runBackToTable')}
          </Button>
        </RunNotice>
      );
    }
    if (run.sceneError) {
      return (
        <RunNotice
          testId="gm-run-scene-error"
          icon
          title={t('scenes.runSceneError')}
          description={t('scenes.runSceneMissing')}
        >
          <Button onClick={run.retryScene}>{t('scenes.retry')}</Button>
          <Button variant="outline" onClick={() => void run.goBack()}>
            {t('scenes.runBackToTable')}
          </Button>
        </RunNotice>
      );
    }
    return null;
  })();

  const content = (
    <div
      data-testid="gm-run"
      data-layout={
        readOnly ? 'readonly' : isTabletScreen ? 'tablet' : 'desktop'
      }
      data-occlusion-mode={occlusionMode}
      className="bg-muted/30 flex h-dvh flex-col overflow-hidden"
    >
      <GmRunHeader
        partyId={partyId}
        scene={scene}
        context={context}
        readOnly={readOnly}
        saving={run.saving}
        dirty={run.dirty}
        saveStatus={run.saveStatus}
        canUndo={run.canUndo}
        canRedo={run.canRedo}
        onUndo={run.undoEdit}
        onRedo={run.redoEdit}
        onSaveNow={() => void run.saveNow()}
        onEditScene={() => void run.goToEditor()}
        onBack={() => void run.goBack()}
        tvView={tv.tvView ?? 'auto'}
        tvViewBusy={tv.tvViewBusy}
        onTvViewChange={handleTvViewChange}
        occlusionMode={occlusionMode}
        onToggleOcclusion={toggleOcclusion}
        panelOpen={isTabletScreen ? panelOpen : undefined}
        onTogglePanel={isTabletScreen && !readOnly ? togglePanel : undefined}
        activeSceneId={run.activeSceneId}
        onToggleActive={() => void run.toggleCurrentActive()}
      />

      {body ? (
        <main
          data-testid="gm-run-main"
          className="flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-y-auto p-4"
        >
          {body}
        </main>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {isTabletScreen && !readOnly && list ? (
            <GmRunScenes
              list={list}
              variant="strip"
              currentSceneId={run.currentSceneId}
              activeSceneId={run.activeSceneId}
              onOpen={(id) => void run.openScene(id)}
            />
          ) : null}
          <div className="flex min-h-0 flex-1">
            {!isTabletScreen && !readOnly && list ? (
              <GmRunScenes
                list={list}
                variant="sidebar"
                currentSceneId={run.currentSceneId}
                activeSceneId={run.activeSceneId}
                onOpen={(id) => void run.openScene(id)}
              />
            ) : null}

            <main
              data-testid="gm-run-main"
              className={cn(
                'flex min-h-0 min-w-0 flex-1 flex-col gap-2 p-2 md:p-3',
                readOnly ? 'overflow-y-auto' : 'overflow-hidden',
              )}
            >
              {readOnly ? (
                <div
                  role="note"
                  data-testid="gm-run-mobile-readonly"
                  className="border-info/30 bg-info-soft text-info-soft-foreground rounded-md border px-3 py-2 text-xs"
                >
                  {t('scenes.runMobileReadOnly')}
                </div>
              ) : null}

              {scene || run.sceneLoading || run.currentSceneId ? (
                <div
                  data-testid="gm-run-map"
                  className={cn(
                    'border-border bg-card relative min-h-0 min-w-0 overflow-hidden rounded-lg border p-2',
                    mapFill ? 'flex-1' : 'h-[46dvh] min-h-[240px] flex-none',
                  )}
                >
                  {scene ? (
                    <>
                      <SceneCanvas
                        runMode
                        readOnly={readOnly}
                        scene={scene}
                        selection={run.selection}
                        view={run.view}
                        onChange={run.mutate}
                        onSelect={run.setSelection}
                        onViewChange={run.applyView}
                        memberColors={run.memberColors}
                        portalTargetNames={run.portalTargetNames}
                        occlusionMode={occlusionMode}
                        onPortalActivate={(portal) =>
                          void run.transitionPortal(portal)
                        }
                      />
                      {!readOnly ? (
                        <div
                          data-testid="gm-run-zoom"
                          className="absolute top-2 right-2 z-20 flex items-center gap-1 rounded-md"
                        >
                          <Button
                            type="button"
                            variant="secondary"
                            size="icon-md"
                            className="bg-background/90 shadow-sm"
                            onClick={() => run.zoomBy(1.25)}
                            aria-label={t('scenes.zoomIn')}
                            title={t('scenes.zoomIn')}
                            data-testid="gm-run-zoom-in"
                          >
                            <ZoomIn aria-hidden className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="icon-md"
                            className="bg-background/90 shadow-sm"
                            onClick={() => run.zoomBy(1 / 1.25)}
                            aria-label={t('scenes.zoomOut')}
                            title={t('scenes.zoomOut')}
                            data-testid="gm-run-zoom-out"
                          >
                            <ZoomOut aria-hidden className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="icon-md"
                            className="bg-background/90 shadow-sm"
                            onClick={run.resetView}
                            aria-label={t('scenes.zoomFit')}
                            title={t('scenes.zoomFit')}
                            data-testid="gm-run-zoom-fit"
                          >
                            <Maximize aria-hidden className="h-4 w-4" />
                          </Button>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <div className="flex h-full items-center justify-center">
                      <Skeleton className="h-full w-full" />
                    </div>
                  )}
                </div>
              ) : null}

              {!readOnly ? (
                <p
                  data-testid="gm-run-canvas-hint"
                  className="text-muted-foreground text-11px hidden px-1 sm:block"
                >
                  {/* На планшете нет Space/средней кнопки/колеса и модификаторов:
                      подсказка называет тап и перетаскивание пустого места. */}
                  {t(
                    isTabletScreen
                      ? 'scenes.runCanvasHintTablet'
                      : 'scenes.runCanvasHint',
                  )}
                </p>
              ) : null}

              {readOnly && scene ? (
                <section
                  data-testid="gm-run-readonly-tokens"
                  className="border-border bg-background rounded-lg border p-3"
                >
                  <h2 className="text-sm font-semibold">
                    {t('scenes.runTokensTitle')}
                  </h2>
                  {scene.tokens.length === 0 ? (
                    <p className="text-muted-foreground mt-1 text-xs">
                      {t('scenes.runNoTokens')}
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-1.5">
                      {scene.tokens.map((token) => {
                        const hp = runTokenHp(token, memberVitals);
                        return (
                          <li
                            key={token.id}
                            className="flex min-w-0 items-center gap-2 text-xs"
                          >
                            <span
                              aria-hidden
                              className="h-4 w-4 shrink-0 rounded-full"
                              style={{
                                backgroundColor: tokenDotColor(
                                  token,
                                  run.memberColors,
                                ),
                              }}
                            />
                            <span className="min-w-0 flex-1 truncate">
                              {token.label}
                            </span>
                            <span className="text-muted-foreground text-11px shrink-0">
                              {t(KIND_LABEL[token.kind])}
                            </span>
                            {token.groupId ? (
                              <Badge
                                variant="secondary"
                                className="text-10px shrink-0 px-1.5 py-0"
                                data-testid="gm-run-readonly-group"
                              >
                                {t('scenes.tokenGroupLabel', {
                                  count: tokenGroupMembers(scene, token.groupId)
                                    .length,
                                })}
                              </Badge>
                            ) : null}
                            {!token.visible ? (
                              <Badge
                                variant="secondary"
                                className="text-10px shrink-0 px-1.5 py-0"
                              >
                                {t('scenes.hiddenToken')}
                              </Badge>
                            ) : null}
                            {hp ? (
                              <span
                                data-testid="gm-run-readonly-hp"
                                className="text-11px shrink-0 tabular-nums"
                              >
                                {hp.current}/{hp.max}
                              </span>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              ) : null}
            </main>

            {!readOnly && scene ? (
              <GmRunTokenPanel
                partyId={partyId}
                scene={scene}
                selection={run.selection}
                memberColors={run.memberColors}
                readOnly={readOnly}
                active={run.isActive}
                onSelectToken={run.selectToken}
                onSceneChange={run.mutate}
                onAddPlayer={() => setAddOpen(true)}
                panelOpen={panelVisible}
              />
            ) : null}
          </div>
        </div>
      )}

      <GmRunAddPcDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        roster={run.roster}
        scene={scene}
        onPick={handlePickPc}
      />

      <SceneConflictDialog
        remote={run.conflictRemote}
        open={run.conflictRemote !== null}
        onReload={run.reloadFromConflict}
        onKeepMine={run.keepMineFromConflict}
        onCancel={run.cancelConflict}
      />
    </div>
  );

  // Карта, строка списка и панель токена берут HP связанных листов из
  // контекста; без провайдера они показывают ручные виталии.
  return (
    <SceneMemberColorsProvider
      memberColors={run.memberColors}
      memberVitals={memberVitals}
    >
      {content}
    </SceneMemberColorsProvider>
  );
}
