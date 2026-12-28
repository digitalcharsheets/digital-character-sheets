'use client';

import { useEffect, useMemo, useState } from 'react';

import { ChevronDown, ChevronRight, Eye } from 'lucide-react';

import type { SceneListData } from '@/components/scene/scene-client';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import type { SceneSummaryView } from '@/lib/scene';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: GM RUN SCENES ──────────────────────────────────────────────
 * Список сцен стола для контекста и ручного перехода: глава → локация /
 * одиночные сцены главы → сцена, сцены без главы — в конце. Активная сцена
 * помечена зелёной точкой, текущая — подсветкой и `aria-current`; текстового
 * бейджа «В эфире» в списке нет — статус показан один раз в шапке ведения.
 *
 * Группы сворачиваются: по умолчанию раскрыт только путь текущей сцены
 * (текущая глава и её локация/одиночная группа), остальные свёрнуты, чтобы
 * не занимать место в ведении. У свёрнутой группы с активной сценой внутри
 * остаётся зелёная точка. При смене текущей сцены путь раскрывается снова;
 * ручное сворачивание живёт до смены сцены/перезагрузки.
 *
 * Два вида одной разметки: боковая колонка на десктопе и горизонтальная
 * полоса над картой на планшете, где место дороже. На телефоне список не
 * показывается: экран там только для чтения.
 */
interface RunSceneLeaf {
  key: string;
  label: string;
  kind: 'location' | 'standalone' | 'loose';
  chapterId: string | null;
  locationId?: string;
  scenes: SceneSummaryView[];
}

interface RunSceneChapter {
  key: string;
  id: string;
  label: string;
  leaves: RunSceneLeaf[];
}

interface RunSceneTree {
  chapters: RunSceneChapter[];
  loose: RunSceneLeaf | null;
}

/**
 * Дерево сцен ведения. Чистая функция: её же проверяет unit-тест на
 * раскрытие пути текущей сцены и порядок глав/локаций.
 */
function buildRunSceneTree(
  list: SceneListData,
  noChapter: string,
  standaloneLabel: string,
): RunSceneTree {
  const chapters: RunSceneChapter[] = [];
  const assigned = new Set<string>();
  const sortedChapters = [...list.chapters].sort((a, b) => a.order - b.order);
  for (const chapter of sortedChapters) {
    const leaves: RunSceneLeaf[] = [];
    const locations = list.locations
      .filter((location) => location.chapterId === chapter.id)
      .sort((a, b) => a.order - b.order);
    for (const location of locations) {
      const scenes = list.scenes.filter(
        (scene) => scene.locationId === location.id,
      );
      if (scenes.length === 0) continue;
      for (const scene of scenes) assigned.add(scene.id);
      leaves.push({
        key: `loc:${location.id}`,
        label: location.name,
        kind: 'location',
        chapterId: chapter.id,
        locationId: location.id,
        scenes,
      });
    }
    const standalone = list.scenes.filter(
      (scene) => scene.chapterId === chapter.id && !scene.locationId,
    );
    if (standalone.length > 0) {
      for (const scene of standalone) assigned.add(scene.id);
      leaves.push({
        key: `ch:${chapter.id}`,
        label: standaloneLabel,
        kind: 'standalone',
        chapterId: chapter.id,
        scenes: standalone,
      });
    }
    if (leaves.length > 0) {
      chapters.push({
        key: `chapter:${chapter.id}`,
        id: chapter.id,
        label: chapter.name,
        leaves,
      });
    }
  }
  // Сцены без главы (и осиротевшие после чужих правок) не теряются.
  const looseScenes = list.scenes.filter((scene) => !assigned.has(scene.id));
  const loose: RunSceneLeaf | null =
    looseScenes.length > 0
      ? {
          key: 'loose',
          label: noChapter,
          kind: 'loose',
          chapterId: null,
          scenes: looseScenes,
        }
      : null;
  return { chapters, loose };
}

/** Ключи раскрытия (глава + группа) для сцены; пусто, если сцены нет в списке. */
function runScenePathKeys(
  tree: RunSceneTree,
  sceneId: string | null,
): string[] {
  if (!sceneId) return [];
  for (const chapter of tree.chapters) {
    for (const leaf of chapter.leaves) {
      if (leaf.scenes.some((scene) => scene.id === sceneId)) {
        return [chapter.key, leaf.key];
      }
    }
  }
  if (tree.loose?.scenes.some((scene) => scene.id === sceneId)) {
    return [tree.loose.key];
  }
  return [];
}

/** Стабильный DOM-id для aria-controls: ключи вида `loc:sc_1` → `loc-sc_1`. */
function domId(prefix: string, key: string): string {
  return `gm-run-${prefix}-${key.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

export function GmRunScenes({
  list,
  currentSceneId,
  activeSceneId,
  variant,
  onOpen,
  onOpenLocation,
  onViewScene,
  onViewLocation,
}: {
  list: SceneListData;
  currentSceneId: string | null;
  activeSceneId: string | null;
  variant: 'sidebar' | 'strip';
  onOpen: (sceneId: string) => void;
  /** Редактирование: клик по группе-локации открывает её обзор. */
  onOpenLocation?: (locationId: string) => void;
  /** Редактирование: read-only просмотр сцены/локации из дерева. */
  onViewScene?: (sceneId: string) => void;
  onViewLocation?: (locationId: string) => void;
}) {
  const { t } = useTranslation();
  const tree = useMemo(
    () =>
      buildRunSceneTree(
        list,
        t('scenes.noChapter'),
        t('scenes.runStandaloneGroup'),
      ),
    [list, t],
  );
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(runScenePathKeys(tree, currentSceneId)),
  );
  // Смена текущей сцены раскрывает её путь; ручное сворачивание других
  // групп при этом сохраняется.
  const pathSignature = runScenePathKeys(tree, currentSceneId).join('|');
  useEffect(() => {
    const path = pathSignature ? pathSignature.split('|') : [];
    if (path.length === 0) return;
    setExpanded((previous) =>
      path.every((key) => previous.has(key))
        ? previous
        : new Set([...previous, ...path]),
    );
  }, [pathSignature]);

  const toggle = (key: string) =>
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const openLeaf = (leaf: RunSceneLeaf) => {
    toggle(leaf.key);
    if (leaf.kind === 'location' && leaf.locationId) {
      onOpenLocation?.(leaf.locationId);
    }
  };
  const loose = tree.loose;
  const hasActive = (leaf: RunSceneLeaf) =>
    leaf.scenes.some((scene) => scene.id === activeSceneId);
  const chapterHasActive = (chapter: RunSceneChapter) =>
    chapter.leaves.some(hasActive);

  const sceneButton = (
    scene: SceneSummaryView,
    groupLabel: string,
    compact: boolean,
  ) => {
    const active = scene.id === activeSceneId;
    const current = scene.id === currentSceneId;
    const button = (
      <button
        key={onViewScene ? undefined : scene.id}
        type="button"
        data-testid="gm-run-scene-item"
        data-scene-id={scene.id}
        data-active={active ? 'true' : 'false'}
        aria-current={current ? 'true' : undefined}
        title={`${scene.name} — ${groupLabel}`}
        onClick={() => onOpen(scene.id)}
        className={cn(
          compact
            ? 'focus-visible:ring-ring flex min-h-9 max-w-[13rem] items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none'
            : 'focus-visible:ring-ring flex min-h-9 items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none',
          compact
            ? current
              ? 'border-primary bg-primary-soft text-primary-soft-foreground font-semibold'
              : 'border-border bg-card hover:bg-muted'
            : current
              ? 'bg-primary-soft text-primary-soft-foreground font-semibold'
              : 'hover:bg-muted',
          !compact && !onViewScene && 'w-full',
          !compact && onViewScene && 'min-w-0 flex-1',
        )}
      >
        <span
          aria-hidden
          className={cn(
            'h-2 w-2 shrink-0 rounded-full',
            active ? 'bg-success' : 'bg-muted-foreground/40',
          )}
        />
        <span
          className={cn(
            compact ? 'min-w-0 truncate' : 'min-w-0 flex-1 truncate',
          )}
        >
          {scene.name}
        </span>
      </button>
    );
    if (!onViewScene) return button;
    return (
      <span
        key={scene.id}
        className={cn(
          'flex min-w-0 items-center gap-1',
          compact ? 'shrink-0' : 'w-full',
        )}
      >
        {button}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="shrink-0"
          data-testid="gm-run-scene-view"
          data-scene-id={scene.id}
          aria-label={t('scenes.previewSceneNamed', { name: scene.name })}
          title={t('scenes.previewSceneNamed', { name: scene.name })}
          onClick={() => onViewScene(scene.id)}
        >
          <Eye aria-hidden className="h-3.5 w-3.5" />
        </Button>
      </span>
    );
  };

  const locationViewButton = (leaf: RunSceneLeaf) =>
    leaf.kind === 'location' && leaf.locationId && onViewLocation ? (
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="shrink-0"
        data-testid="gm-run-scene-group-view"
        data-location-id={leaf.locationId}
        aria-label={t('scenes.previewLocationNamed', { name: leaf.label })}
        title={t('scenes.previewLocationNamed', { name: leaf.label })}
        onClick={() => onViewLocation(leaf.locationId!)}
      >
        <Eye aria-hidden className="h-3.5 w-3.5" />
      </Button>
    ) : null;

  const activeDot = (open: boolean, inside: boolean) =>
    !open && inside ? (
      <span
        aria-hidden
        data-testid="gm-run-scene-active-dot"
        className="bg-success ml-auto h-2 w-2 shrink-0 rounded-full"
      />
    ) : null;

  if (variant === 'strip') {
    return (
      <div
        data-testid="gm-run-scenes"
        data-variant="strip"
        role="navigation"
        aria-label={t('scenes.runScenesList')}
        className="border-border bg-background flex flex-none items-center gap-2 overflow-x-auto border-b px-3 py-2"
      >
        {tree.chapters.map((chapter) => {
          const chapterOpen = expanded.has(chapter.key);
          return (
            <div
              key={chapter.key}
              data-testid="gm-run-scene-chapter"
              data-chapter-id={chapter.id}
              className="flex shrink-0 items-center gap-1.5"
            >
              <button
                type="button"
                data-testid="gm-run-scene-chapter-toggle"
                aria-expanded={chapterOpen}
                aria-controls={domId('chapter', chapter.key)}
                onClick={() => toggle(chapter.key)}
                className={cn(
                  'focus-visible:ring-ring flex min-h-9 items-center gap-1 rounded-full border px-2.5 text-xs font-semibold focus-visible:ring-2 focus-visible:outline-none',
                  'border-border bg-muted/60 hover:bg-muted',
                )}
              >
                {chapterOpen ? (
                  <ChevronDown aria-hidden className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="max-w-[9rem] truncate">{chapter.label}</span>
                {activeDot(chapterOpen, chapterHasActive(chapter))}
              </button>
              {chapterOpen ? (
                <div
                  id={domId('chapter', chapter.key)}
                  className="flex shrink-0 items-center gap-1.5"
                >
                  {chapter.leaves.map((leaf) => {
                    const leafOpen = expanded.has(leaf.key);
                    return (
                      <div
                        key={leaf.key}
                        data-testid="gm-run-scene-group"
                        data-group-key={leaf.key}
                        className="flex shrink-0 items-center gap-1.5"
                      >
                        <button
                          type="button"
                          data-testid="gm-run-scene-group-toggle"
                          aria-expanded={leafOpen}
                          aria-controls={domId('group', leaf.key)}
                          onClick={() => openLeaf(leaf)}
                          className="focus-visible:ring-ring flex min-h-9 items-center gap-1 rounded-full border border-dashed px-2 text-xs focus-visible:ring-2 focus-visible:outline-none"
                        >
                          {leafOpen ? (
                            <ChevronDown
                              aria-hidden
                              className="h-3 w-3 shrink-0"
                            />
                          ) : (
                            <ChevronRight
                              aria-hidden
                              className="h-3 w-3 shrink-0"
                            />
                          )}
                          <span className="max-w-[9rem] truncate">
                            {leaf.label}
                          </span>
                          {activeDot(leafOpen, hasActive(leaf))}
                        </button>
                        {locationViewButton(leaf)}
                        {leafOpen ? (
                          <div
                            id={domId('group', leaf.key)}
                            className="flex shrink-0 items-center gap-1.5"
                          >
                            {leaf.scenes.map((scene) =>
                              sceneButton(scene, leaf.label, true),
                            )}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
        {loose ? (
          <div
            data-testid="gm-run-scene-group"
            data-group-key={loose.key}
            className="flex shrink-0 items-center gap-1.5"
          >
            <button
              type="button"
              data-testid="gm-run-scene-group-toggle"
              aria-expanded={expanded.has(loose.key)}
              aria-controls={domId('group', loose.key)}
              onClick={() => toggle(loose.key)}
              className="focus-visible:ring-ring flex min-h-9 items-center gap-1 rounded-full border border-dashed px-2 text-xs focus-visible:ring-2 focus-visible:outline-none"
            >
              {expanded.has(loose.key) ? (
                <ChevronDown aria-hidden className="h-3 w-3 shrink-0" />
              ) : (
                <ChevronRight aria-hidden className="h-3 w-3 shrink-0" />
              )}
              <span className="max-w-[9rem] truncate">{loose.label}</span>
              {activeDot(expanded.has(loose.key), hasActive(loose))}
            </button>
            {expanded.has(loose.key) ? (
              <div
                id={domId('group', loose.key)}
                className="flex shrink-0 items-center gap-1.5"
              >
                {loose.scenes.map((scene) =>
                  sceneButton(scene, loose.label, true),
                )}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <aside
      data-testid="gm-run-scenes"
      data-variant="sidebar"
      aria-label={t('scenes.runScenesList')}
      className="border-border bg-background flex w-56 flex-none flex-col overflow-y-auto border-r p-2"
    >
      <h2 className="text-muted-foreground text-11px px-1.5 pb-2 font-semibold tracking-widest uppercase">
        {t('scenes.runScenesList')}
      </h2>
      <nav className="space-y-1">
        {tree.chapters.map((chapter) => {
          const chapterOpen = expanded.has(chapter.key);
          return (
            <div
              key={chapter.key}
              data-testid="gm-run-scene-chapter"
              data-chapter-id={chapter.id}
            >
              <button
                type="button"
                data-testid="gm-run-scene-chapter-toggle"
                aria-expanded={chapterOpen}
                aria-controls={domId('chapter', chapter.key)}
                onClick={() => toggle(chapter.key)}
                className="focus-visible:ring-ring hover:bg-muted flex min-h-8 w-full items-center gap-1 rounded-md px-1.5 py-1 text-left focus-visible:ring-2 focus-visible:outline-none"
              >
                {chapterOpen ? (
                  <ChevronDown
                    aria-hidden
                    className="text-muted-foreground h-3.5 w-3.5 shrink-0"
                  />
                ) : (
                  <ChevronRight
                    aria-hidden
                    className="text-muted-foreground h-3.5 w-3.5 shrink-0"
                  />
                )}
                <span className="text-muted-foreground text-11px min-w-0 flex-1 truncate font-semibold tracking-wide uppercase">
                  {chapter.label}
                </span>
                {activeDot(chapterOpen, chapterHasActive(chapter))}
              </button>
              {chapterOpen ? (
                <div
                  id={domId('chapter', chapter.key)}
                  className="mt-1 space-y-2 pl-1"
                >
                  {chapter.leaves.map((leaf) => {
                    const leafOpen = expanded.has(leaf.key);
                    return (
                      <div
                        key={leaf.key}
                        data-testid="gm-run-scene-group"
                        data-group-key={leaf.key}
                      >
                        <button
                          type="button"
                          data-testid="gm-run-scene-group-toggle"
                          aria-expanded={leafOpen}
                          aria-controls={domId('group', leaf.key)}
                          onClick={() => openLeaf(leaf)}
                          className="focus-visible:ring-ring hover:bg-muted flex min-h-8 w-full items-center gap-1 rounded-md px-1.5 py-1 text-left focus-visible:ring-2 focus-visible:outline-none"
                        >
                          {leafOpen ? (
                            <ChevronDown
                              aria-hidden
                              className="text-muted-foreground h-3 w-3 shrink-0"
                            />
                          ) : (
                            <ChevronRight
                              aria-hidden
                              className="text-muted-foreground h-3 w-3 shrink-0"
                            />
                          )}
                          <span
                            className="text-muted-foreground text-11px min-w-0 flex-1 truncate font-semibold tracking-wide uppercase"
                            title={leaf.label}
                          >
                            {leaf.label}
                          </span>
                          {activeDot(leafOpen, hasActive(leaf))}
                        </button>
                        {locationViewButton(leaf)}
                        {leafOpen ? (
                          <ul
                            id={domId('group', leaf.key)}
                            className="mt-0.5 space-y-0.5"
                          >
                            {leaf.scenes.map((scene) => (
                              <li key={scene.id}>
                                {sceneButton(scene, leaf.label, false)}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
        {loose ? (
          <div
            data-testid="gm-run-scene-group"
            data-group-key={loose.key}
            className="pt-1"
          >
            <button
              type="button"
              data-testid="gm-run-scene-group-toggle"
              aria-expanded={expanded.has(loose.key)}
              aria-controls={domId('group', loose.key)}
              onClick={() => toggle(loose.key)}
              className="focus-visible:ring-ring hover:bg-muted flex min-h-8 w-full items-center gap-1 rounded-md px-1.5 py-1 text-left focus-visible:ring-2 focus-visible:outline-none"
            >
              {expanded.has(loose.key) ? (
                <ChevronDown
                  aria-hidden
                  className="text-muted-foreground h-3 w-3 shrink-0"
                />
              ) : (
                <ChevronRight
                  aria-hidden
                  className="text-muted-foreground h-3 w-3 shrink-0"
                />
              )}
              <span
                className="text-muted-foreground text-11px min-w-0 flex-1 truncate font-semibold tracking-wide uppercase"
                title={loose.label}
              >
                {loose.label}
              </span>
              {activeDot(expanded.has(loose.key), hasActive(loose))}
            </button>
            {expanded.has(loose.key) ? (
              <ul id={domId('group', loose.key)} className="mt-0.5 space-y-0.5">
                {loose.scenes.map((scene) => (
                  <li key={scene.id}>
                    {sceneButton(scene, loose.label, false)}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </nav>
    </aside>
  );
}
