'use client';

import { useMemo, useRef, useState } from 'react';

import { ChevronLeft, Pencil, Plus } from 'lucide-react';

import type { SceneListData } from '@/components/scene/scene-client';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useTranslation } from '@/context/language-context';
import type {
  PartyChapterRecord,
  PartyLocationRecord,
} from '@/lib/parties/shared';
import { SCENE_LIMITS, type ScenePortal } from '@/lib/scene';
import { cn } from '@/lib/utils';

import { AddSceneDialog } from './add-scene-dialog';
import { ConfirmDialog } from './confirm-dialog';
import { DoorLinksControl } from './door-links-control';
import type { LayoutNotice } from './layout-client';
import { LayoutErrorAlert } from './layout-dialog-parts';
import { backgroundLabel, gridCellLabel } from './layout-labels';
import { LocationDialog } from './location-dialog';
import { LocationMap } from './location-map';
import {
  listLocationPortals,
  type AutoArrangeMode,
} from './location-map-geometry';
import { LocationPortalDialog } from './location-portal-dialog';
import { LocationPortalsSection } from './location-portals-section';
import { LocationSceneRow } from './location-scene-row';
import { LocationSelectedScene } from './location-selected-scene';
import { PlaceSceneDialog } from './place-scene-dialog';
import { useLocationPortals } from './use-location-portals';
import type { SceneLibraryController } from './use-scene-library';

type PortalDialogState =
  | { mode: 'create' }
  | { mode: 'edit'; sourceSceneId: string; portal: ScenePortal }
  | null;

/** Оптимистично сдвинутый портал: `seq` отделяет свежую правку от устаревшей. */
interface PendingPortalMove {
  seq: number;
  portals: ScenePortal[];
}

/**
 * ─── LANDMARK: LOCATION OVERVIEW ──────────────────────────────────────────
 * Обзор локации для мастера: единая read-only карта на фиксированном холсте
 * (48×32 / 72×48) с токенами, HP и маркером скрытых, выбранная сцена с явной
 * кнопкой «Показать» и две вкладки боковой панели — «Сцены в локации» и
 * «Переходы» (D95). Клик по плитке только
 * выбирает сцену; в эфир её включает кнопка «Показать» (в строке и в панели
 * выбранной сцены), а активная сцена отмечена на карте кольцом и
 * `aria-current`; статус стола показан один раз — в шапке секции «Сцены в
 * локации».
 *
 * В режиме расстановки плитки перетаскиваются с магнитом к краям соседей и
 * холста, наложение подсвечивается красным и не сохраняется; доступны
 * авто-раскладка «Сеткой» / «В ряд» / «В колонку» (если сцены не влезают,
 * показывается сообщение, раскладка не меняется), стрелки и поля X/Y.
 *
 * Переходы GM-only: стрелки и подписи на карте, список «Переходы» с
 * добавлением/правкой/удалением; сохранение — PATCH сцены с новым массивом
 * `portals`, поэтому на ТВ и игрокам они не попадают.
 *
 * Ширина: на десктопе и планшете карта и боковая панель стоят рядом, на
 * телефоне — колонкой и только для чтения.
 */
export function LocationOverview({
  partyId,
  list,
  location,
  chapter,
  readOnly,
  library,
  onBack,
  onOpenEditor,
  onShowActive,
  onCreateScene,
}: {
  partyId: string;
  list: SceneListData;
  location: PartyLocationRecord;
  chapter: PartyChapterRecord | null;
  readOnly: boolean;
  library: SceneLibraryController;
  onBack: () => void;
  onOpenEditor: (sceneId: string) => void;
  onShowActive: (sceneId: string) => void;
  /** Открыть диалог создания сцены; контекст — эта локация. */
  onCreateScene: () => void;
}) {
  const { t } = useTranslation();
  const [layout, setLayout] = useState(false);
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [notice, setNotice] = useState<LayoutNotice | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [moveSceneId, setMoveSceneId] = useState<string | null>(null);
  const [portalDialog, setPortalDialog] = useState<PortalDialogState>(null);
  const [pendingPortals, setPendingPortals] = useState<
    ReadonlyMap<string, PendingPortalMove>
  >(new Map());
  const pendingPortalsRef =
    useRef<ReadonlyMap<string, PendingPortalMove>>(pendingPortals);
  const portalMoveSeqRef = useRef(0);

  const canEdit = !readOnly;
  const { cols, rows } = location;
  const sceneById = useMemo(
    () => new Map(list.scenes.map((scene) => [scene.id, scene])),
    [list.scenes],
  );
  const placementById = useMemo(
    () => new Map(location.scenes.map((item) => [item.sceneId, item])),
    [location.scenes],
  );
  // Сцены локации в порядке расстановки: так же идут список, цели переходов
  // и загрузка GM-записей для стрелок.
  const locationScenes = useMemo(
    () =>
      location.scenes
        .map((placement) => sceneById.get(placement.sceneId))
        .filter(
          (scene): scene is NonNullable<typeof scene> => scene !== undefined,
        ),
    [location.scenes, sceneById],
  );
  const activeScene = list.scenes.find(
    (scene) => scene.id === list.activeSceneId,
  );
  const atLimit = location.scenes.length >= SCENE_LIMITS.scenesPerLocation;
  const chapterName = chapter?.name ?? '';
  const moveScene = moveSceneId ? (sceneById.get(moveSceneId) ?? null) : null;
  const selectedScene = selectedSceneId
    ? placementById.has(selectedSceneId)
      ? (sceneById.get(selectedSceneId) ?? null)
      : null
    : null;
  const selectedPlacement = selectedScene
    ? placementById.get(selectedScene.id)
    : undefined;

  const {
    portalsByScene,
    loading: portalsLoading,
    failed: portalsFailed,
    setScenePortals,
    reload: reloadPortals,
  } = useLocationPortals({ partyId, scenes: locationScenes });
  // Перетаскивание портала сохраняется PATCH-ем сцены: пока ответ в пути,
  // карта и список показывают ожидаемую точку, а при ошибке слой снимается и
  // всё возвращается к `portalsByScene` с сервера.
  const effectivePortalsByScene = useMemo(() => {
    if (pendingPortals.size === 0) return portalsByScene;
    const merged = new Map(portalsByScene);
    for (const [sceneId, entry] of pendingPortals) {
      merged.set(sceneId, entry.portals);
    }
    return merged;
  }, [pendingPortals, portalsByScene]);
  const portalEntries = useMemo(
    () =>
      listLocationPortals({
        placements: location.scenes,
        scenes: locationScenes,
        portalsByScene: effectivePortalsByScene,
      }),
    [location.scenes, locationScenes, effectivePortalsByScene],
  );

  const errorContext = useMemo(
    () => ({
      canvas: { cols: location.cols, rows: location.rows },
      locationName: location.name,
    }),
    [location.cols, location.name, location.rows],
  );

  const placeAt = async (
    sceneId: string,
    x: number,
    y: number,
  ): Promise<void> => {
    setNotice(null);
    try {
      await library.placeSceneAt(sceneId, location.id, x, y);
    } catch (error) {
      setNotice(library.reportError(error, errorContext));
      throw error;
    }
  };

  const nudgeScene = (sceneId: string, dx: number, dy: number) => {
    const placement = placementById.get(sceneId);
    if (!placement) return;
    const x = placement.x + dx;
    const y = placement.y + dy;
    if (x < 0 || y < 0) return;
    void placeAt(sceneId, x, y).catch(() => undefined);
  };

  const showScene = (sceneId: string) => {
    setNotice(null);
    onShowActive(sceneId);
  };

  const toggleLayout = () => {
    setLayout((current) => !current);
    setSelectedSceneId(null);
    setNotice(null);
    setPortalDialog(null);
  };

  const arrange = async (mode: AutoArrangeMode) => {
    setNotice(null);
    try {
      const failure = await library.autoArrangeLocation(location.id, mode);
      if (failure) setNotice(failure);
    } catch (error) {
      setNotice(library.reportError(error, errorContext));
    }
  };

  const savePortal = async (sourceSceneId: string, portal: ScenePortal) => {
    const current = effectivePortalsByScene.get(sourceSceneId) ?? [];
    const exists = current.some((item) => item.id === portal.id);
    const next = exists
      ? current.map((item) => (item.id === portal.id ? portal : item))
      : [...current, portal];
    const saved = await library.saveScenePortals(sourceSceneId, next);
    setScenePortals(sourceSceneId, saved.portals ?? []);
    setSelectedSceneId(sourceSceneId);
  };

  const deletePortal = async (sourceSceneId: string, portalId: string) => {
    setNotice(null);
    try {
      const current = effectivePortalsByScene.get(sourceSceneId) ?? [];
      const next = current.filter((item) => item.id !== portalId);
      const saved = await library.saveScenePortals(sourceSceneId, next);
      setScenePortals(sourceSceneId, saved.portals ?? []);
    } catch (error) {
      setNotice(library.reportError(error, errorContext));
    }
  };

  const setPendingPortalMove = (
    sourceSceneId: string,
    entry: PendingPortalMove | null,
  ) => {
    const next = new Map(pendingPortalsRef.current);
    if (entry) next.set(sourceSceneId, entry);
    else next.delete(sourceSceneId);
    pendingPortalsRef.current = next;
    setPendingPortals(next);
  };

  /**
   * Перенос маркера перехода: координаты приходят локальными для исходной
   * сцены и уже зажаты/округлены картой. Серия быстрых сдвигов (стрелки)
   * складывается поверх последней ожидающей позиции, а не поверх устаревшей
   * `portalsByScene`: PATCH-и сцены идут последовательной очередью.
   */
  const movePortal = async (
    sourceSceneId: string,
    portalId: string,
    x: number,
    y: number,
  ) => {
    setNotice(null);
    const seq = portalMoveSeqRef.current + 1;
    portalMoveSeqRef.current = seq;
    const pending = pendingPortalsRef.current.get(sourceSceneId);
    const current = pending?.portals ?? portalsByScene.get(sourceSceneId) ?? [];
    if (!current.some((item) => item.id === portalId)) return;
    const next = current.map((item) =>
      item.id === portalId ? { ...item, x, y } : item,
    );
    setPendingPortalMove(sourceSceneId, { seq, portals: next });
    setSelectedSceneId(sourceSceneId);
    try {
      const saved = await library.saveScenePortals(sourceSceneId, next);
      setScenePortals(sourceSceneId, saved.portals ?? []);
      if (pendingPortalsRef.current.get(sourceSceneId)?.seq === seq) {
        setPendingPortalMove(sourceSceneId, null);
        setNotice(null);
      }
    } catch (error) {
      if (pendingPortalsRef.current.get(sourceSceneId)?.seq === seq) {
        // Слоя ожидания больше нет: карта возвращается к `portalsByScene`.
        setPendingPortalMove(sourceSceneId, null);
      }
      setNotice(library.reportError(error, errorContext));
    }
  };

  const inputScenes = locationScenes.map((scene) => ({
    id: scene.id,
    name: scene.name,
    grid: scene.grid,
  }));
  const defaultPortalSource =
    selectedSceneId && placementById.has(selectedSceneId)
      ? selectedSceneId
      : (locationScenes[0]?.id ?? null);

  return (
    <div data-testid="location-overview" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-2"
            onClick={onBack}
            data-testid="location-back"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
            {t('scenes.backToScenes')}
          </Button>
          <h2
            className="truncate text-lg font-semibold"
            data-testid="location-title"
          >
            {location.name}
          </h2>
          <p className="text-muted-foreground text-xs">
            {chapterName ? `${chapterName} · ` : ''}
            {t('scenes.locationMeta', {
              scenes: location.scenes.length,
              cols,
              rows,
            })}{' '}
            · {gridCellLabel(location.grid, t)} ·{' '}
            {backgroundLabel(location.background, t)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEdit ? (
            <>
              <Button
                type="button"
                size="sm"
                variant={layout ? 'default' : 'outline'}
                aria-pressed={layout}
                onClick={toggleLayout}
                data-testid="location-edit-layout"
              >
                {layout ? t('scenes.finishLayout') : t('scenes.editLayout')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setEditOpen(true)}
                data-testid="location-edit"
              >
                <Pencil className="h-4 w-4" aria-hidden />
                {t('scenes.editLocation')}
              </Button>
              <DoorLinksControl
                partyId={partyId}
                location={location}
                scenes={locationScenes}
                library={library}
                onPortalsSaved={setScenePortals}
                onError={setNotice}
                onClearError={() => setNotice(null)}
              />
            </>
          ) : null}
          <Button
            type="button"
            size="sm"
            // В расстановке главная кнопка — «Закончить расстановку»; «Готово»
            // остаётся выходом без заливки, чтобы в полосе была одна primary.
            variant={layout ? 'outline' : 'default'}
            onClick={onBack}
            data-testid="location-done"
          >
            {t('scenes.closeEditor')}
          </Button>
        </div>
      </div>

      <LayoutErrorAlert
        notice={notice}
        onDismiss={() => setNotice(null)}
        testId="layout-error"
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="min-w-0 space-y-2">
          <div className="border-border bg-muted/30 relative rounded-lg border p-2 sm:p-3">
            <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                {layout ? (
                  <p
                    className="text-muted-foreground text-xs"
                    data-testid="location-layout-hint"
                  >
                    {t('scenes.layoutHint')}
                  </p>
                ) : canEdit ? (
                  <p
                    className="text-muted-foreground text-xs"
                    data-testid="location-map-hint"
                  >
                    {t('scenes.mapShowHint')}
                  </p>
                ) : null}
              </div>
              {layout && canEdit ? (
                <div
                  className="flex flex-wrap items-center gap-1.5"
                  role="group"
                  aria-label={t('scenes.autoLayoutGroup')}
                >
                  {(
                    [
                      ['grid', 'scenes.autoLayoutGrid'],
                      ['row', 'scenes.autoLayoutRow'],
                      ['column', 'scenes.autoLayoutColumn'],
                    ] as const
                  ).map(([mode, key]) => (
                    <Button
                      key={mode}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void arrange(mode)}
                      data-testid={`location-auto-${mode}`}
                    >
                      {t(key)}
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>
            <div
              className="mx-auto w-full"
              style={{ maxWidth: `${(62 * (cols / rows)).toFixed(2)}vh` }}
            >
              <LocationMap
                partyId={partyId}
                location={location}
                scenes={list.scenes}
                activeSceneId={list.activeSceneId}
                interactive={canEdit}
                layout={layout}
                selectedSceneId={selectedSceneId}
                portalsByScene={effectivePortalsByScene}
                onPortalMove={canEdit ? movePortal : undefined}
                onSelect={setSelectedSceneId}
                onMove={(sceneId, x, y) => {
                  void placeAt(sceneId, x, y).catch(() => undefined);
                }}
                onNudge={nudgeScene}
                onBlocked={(_sceneId, x, y, blockerSceneId) => {
                  setNotice({
                    key: 'scenes.positionOverlap',
                    vars: {
                      x,
                      y,
                      name: sceneById.get(blockerSceneId)?.name ?? '',
                    },
                  });
                }}
              />
            </div>
            {canEdit ? (
              <p
                className="text-muted-foreground text-11px mt-2 text-center"
                data-testid="location-map-zoom-hint"
              >
                {t('scenes.mapZoomHint')}
              </p>
            ) : null}
          </div>
        </section>

        <aside className="min-w-0 space-y-3">
          <div className="space-y-2" data-testid="location-selection">
            {selectedScene && selectedPlacement ? (
              <LocationSelectedScene
                scene={selectedScene}
                x={selectedPlacement.x}
                y={selectedPlacement.y}
                active={selectedScene.id === list.activeSceneId}
                canEdit={canEdit}
                onShow={() => showScene(selectedScene.id)}
                onEdit={() => onOpenEditor(selectedScene.id)}
              />
            ) : (
              <p
                className="text-muted-foreground text-xs"
                data-testid="location-selection-hint"
              >
                {t('scenes.locationNoSelection')}
              </p>
            )}
          </div>

          {/* Сцены и переходы — две вкладки одной боковой панели: иначе
              длинные списки бессмысленно растягивают обзор вниз. Активна
              вкладка «Сцены в локации»; выбранная сцена и статус эфира
              остаются над вкладками и видны с любой из них. */}
          <Tabs defaultValue="scenes" className="space-y-2">
            <TabsList
              className="grid w-full grid-cols-2"
              aria-label={t('scenes.locationPanelTabs')}
            >
              <TabsTrigger
                value="scenes"
                className="text-xs"
                data-testid="location-tab-scenes"
              >
                {t('scenes.locationScenes')}
              </TabsTrigger>
              <TabsTrigger
                value="portals"
                className="text-xs"
                data-testid="location-tab-portals"
              >
                {t('scenes.portalsTitle')}
              </TabsTrigger>
            </TabsList>

            <TabsContent
              value="scenes"
              className="space-y-2"
              data-testid="location-panel-scenes"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <p className="text-muted-foreground text-xs">
                    {t('scenes.locationMeta', {
                      scenes: location.scenes.length,
                      cols,
                      rows,
                    })}
                  </p>
                  {/* Единственный статус эфира в обзоре: плитка, строка и
                      панель выбранной сцены отмечают активную только
                      кольцом/фоном. */}
                  <span
                    data-testid="overview-on-tv"
                    className="border-border bg-card inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'h-2 w-2 shrink-0 rounded-full',
                        activeScene
                          ? 'bg-success'
                          : 'border-muted-foreground/60 border',
                      )}
                    />
                    <span className="truncate">
                      {activeScene
                        ? t('scenes.onAirNamed', { name: activeScene.name })
                        : t('scenes.notOnAir')}
                    </span>
                  </span>
                </div>
                {canEdit ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={atLimit}
                      title={
                        atLimit
                          ? t('scenes.locationScenesLimit', {
                              limit: SCENE_LIMITS.scenesPerLocation,
                            })
                          : undefined
                      }
                      onClick={() => setAddOpen(true)}
                      data-testid="location-add-scene"
                    >
                      {t('scenes.addScene')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={atLimit}
                      title={
                        atLimit
                          ? t('scenes.locationScenesLimit', {
                              limit: SCENE_LIMITS.scenesPerLocation,
                            })
                          : undefined
                      }
                      onClick={onCreateScene}
                      data-testid="location-new-scene"
                    >
                      <Plus className="h-4 w-4" aria-hidden />
                      {t('scenes.new')}
                    </Button>
                  </div>
                ) : null}
              </div>
              {atLimit && canEdit ? (
                <p
                  className="text-warning text-xs"
                  data-testid="location-limit"
                >
                  {t('scenes.locationScenesLimit', {
                    limit: SCENE_LIMITS.scenesPerLocation,
                  })}
                </p>
              ) : null}
              {locationScenes.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  {t('scenes.locationEmpty')} {t('scenes.locationEmptyHint')}
                </p>
              ) : (
                <div className="space-y-1.5" data-testid="location-scene-list">
                  {locationScenes.map((scene) => {
                    const placement = placementById.get(scene.id);
                    if (!placement) return null;
                    return (
                      <LocationSceneRow
                        key={scene.id}
                        partyId={partyId}
                        scene={scene}
                        x={placement.x}
                        y={placement.y}
                        active={scene.id === list.activeSceneId}
                        selected={scene.id === selectedSceneId}
                        layout={layout}
                        canEdit={canEdit}
                        onSelect={() => setSelectedSceneId(scene.id)}
                        onShow={() => showScene(scene.id)}
                        onEdit={() => onOpenEditor(scene.id)}
                        onMove={() => setMoveSceneId(scene.id)}
                        onPlace={placeAt}
                        onNotice={(next) => setNotice(next)}
                      />
                    );
                  })}
                </div>
              )}
            </TabsContent>

            <TabsContent
              value="portals"
              className="mt-2"
              data-testid="location-panel-portals"
            >
              <LocationPortalsSection
                entries={portalEntries}
                loading={portalsLoading}
                failed={portalsFailed}
                noTargets={locationScenes.length < 2}
                canEdit={canEdit}
                selectedSceneId={selectedSceneId}
                onSelectSource={setSelectedSceneId}
                onAdd={() => setPortalDialog({ mode: 'create' })}
                onEdit={(entry) =>
                  setPortalDialog({
                    mode: 'edit',
                    sourceSceneId: entry.sourceSceneId,
                    portal: entry.portal,
                  })
                }
                onDelete={(sourceSceneId, portalId) =>
                  void deletePortal(sourceSceneId, portalId)
                }
                onRetry={reloadPortals}
              />
            </TabsContent>
          </Tabs>

          <div className="border-border bg-card rounded-lg border p-3">
            <p className="text-sm font-semibold">
              {t('scenes.tableScreenNoteTitle')}
            </p>
            <p className="text-muted-foreground mt-1 text-xs">
              {t('scenes.tableScreenNote')}
            </p>
          </div>
        </aside>
      </div>

      <AddSceneDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        location={location}
        chapterName={chapterName}
        scenes={list.scenes}
        locations={list.locations}
        onAddStandalone={async (sceneId) => {
          await library.addSceneToLocation(sceneId, location.id);
        }}
        onMoveFromLocation={async (sceneId) => {
          await library.moveSceneBetweenLocations(sceneId, location.id);
        }}
        onMatchLocation={async (sceneId) => {
          await library.matchSceneToLocation(sceneId, location.id);
        }}
      />

      <LocationDialog
        key={location.id}
        open={editOpen}
        onOpenChange={setEditOpen}
        mode="edit"
        chapterId={location.chapterId}
        chapterName={chapterName}
        location={location}
        scenesCount={location.scenes.length}
        scenes={list.scenes}
        onCreate={async () => undefined}
        onUpdate={async (id, patch) => {
          await library.updateLocation(id, patch);
        }}
        onDelete={() => {
          setEditOpen(false);
          setDeleteOpen(true);
        }}
      />

      <LocationPortalDialog
        key={
          portalDialog?.mode === 'edit'
            ? `edit:${portalDialog.portal.id}`
            : 'create'
        }
        open={portalDialog !== null}
        onOpenChange={(next) => {
          if (!next) setPortalDialog(null);
        }}
        mode={portalDialog?.mode ?? 'create'}
        scenes={inputScenes}
        portalsByScene={effectivePortalsByScene}
        defaultSourceSceneId={defaultPortalSource}
        editing={
          portalDialog?.mode === 'edit'
            ? {
                sourceSceneId: portalDialog.sourceSceneId,
                portal: portalDialog.portal,
              }
            : null
        }
        onSave={savePortal}
      />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t('scenes.deleteLocationTitle', { name: location.name })}
        description={
          location.scenes.length > 0
            ? t('scenes.deleteLocationDesc', {
                count: location.scenes.length,
                chapter: chapterName,
              })
            : t('scenes.deleteLocationEmptyDesc')
        }
        confirmLabel={t('common.delete')}
        testId="delete-location-dialog"
        onConfirm={async () => {
          await library.deleteLocation(location.id);
        }}
      />

      <PlaceSceneDialog
        open={moveScene !== null}
        onOpenChange={(next) => {
          if (!next) setMoveSceneId(null);
        }}
        scene={moveScene}
        chapters={list.chapters}
        locations={list.locations}
        scenes={list.scenes}
        onPlace={async (target) => {
          if (!moveScene) return;
          if (target.kind === 'location') {
            await library.moveSceneBetweenLocations(
              moveScene.id,
              target.locationId,
            );
            return;
          }
          await library.placeScene(moveScene.id, target);
        }}
      />
    </div>
  );
}
