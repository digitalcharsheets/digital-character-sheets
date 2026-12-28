'use client';

import { useEffect, useMemo, useState } from 'react';

import {
  ChevronDown,
  ChevronRight,
  Eye,
  MoreHorizontal,
  Plus,
} from 'lucide-react';

import type { SceneListData } from '@/components/scene/scene-client';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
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

export type GmRunSceneNode =
  | { kind: 'chapter'; id: string }
  | { kind: 'location'; id: string }
  | { kind: 'scene'; id: string };

type GmRunSceneMenuAnchor = { x: number; y: number };

/**
 * Дерево сцен ведения. Чистая функция: её же проверяет unit-тест на
 * раскрытие пути текущей сцены и порядок глав/локаций.
 */
function buildRunSceneTree(
  list: SceneListData,
  noChapter: string,
  standaloneLabel: string,
  includeEmpty = false,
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
      if (scenes.length === 0 && !includeEmpty) continue;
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
    if (leaves.length > 0 || includeEmpty) {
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
  onOpenNodeMenu,
  onCreateChapter,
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
  /** Редактирование: контекстное меню узла дерева (клавиатура — Shift+F10). */
  onOpenNodeMenu?: (node: GmRunSceneNode, anchor: GmRunSceneMenuAnchor) => void;
  onCreateChapter?: () => void;
}) {
  const { t } = useTranslation();
  const { isTabletScreen } = useViewportFlags();
  const canManage = Boolean(onOpenNodeMenu || onCreateChapter);
  const showNodeMenus = Boolean(onOpenNodeMenu) && isTabletScreen;
  const tree = useMemo(
    () =>
      buildRunSceneTree(
        list,
        t('scenes.noChapter'),
        t('scenes.runStandaloneGroup'),
        canManage,
      ),
    [canManage, list, t],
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

  const openNodeMenu = (
    node: GmRunSceneNode,
    event: { preventDefault(): void; clientX: number; clientY: number },
  ) => {
    if (!onOpenNodeMenu) return;
    event.preventDefault();
    onOpenNodeMenu(node, { x: event.clientX, y: event.clientY });
  };
  const openNodeMenuAt = (node: GmRunSceneNode, element: HTMLElement) => {
    if (!onOpenNodeMenu) return;
    const rect = element.getBoundingClientRect();
    onOpenNodeMenu(node, { x: rect.left + 24, y: rect.bottom });
  };
  const moveTreeFocus = (event: React.KeyboardEvent<HTMLElement>) => {
    if (
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return false;
    }
    const tree = event.currentTarget.closest<HTMLElement>(
      '[data-testid="gm-run-scenes"]',
    );
    if (!tree) return false;
    const items = Array.from(
      tree.querySelectorAll<HTMLElement>(
        '[data-testid="gm-run-scene-chapter-toggle"], [data-testid="gm-run-scene-group-toggle"], [data-testid="gm-run-scene-item"]',
      ),
    ).filter((item) => item.offsetParent !== null);
    if (items.length === 0) return false;
    event.preventDefault();
    event.stopPropagation();
    const current = event.currentTarget as HTMLElement;
    const index = items.indexOf(current);
    let next = index;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'ArrowDown')
      next = Math.min(items.length - 1, index + 1);
    else next = Math.max(0, index - 1);
    if (next !== index) items[next]?.focus();
    return true;
  };

  /** Стрелки по дереву работают и у групп без своего узла (standalone). */
  const treeKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    moveTreeFocus(event);
  };

  const nodeKeyDown =
    (node: GmRunSceneNode) => (event: React.KeyboardEvent<HTMLElement>) => {
      if (moveTreeFocus(event)) return;
      if (
        event.key !== 'ContextMenu' &&
        !(event.shiftKey && event.key === 'F10')
      ) {
        return;
      }
      event.preventDefault();
      openNodeMenuAt(node, event.currentTarget);
    };

  const nodeMenuButton = (node: GmRunSceneNode) =>
    showNodeMenus ? (
      <Button
        type="button"
        variant="ghost"
        size={isTabletScreen ? 'icon-md' : 'icon-sm'}
        className="shrink-0"
        data-testid="gm-run-scene-node-menu"
        data-node-kind={node.kind}
        data-node-id={node.id}
        aria-label={t('scenes.treeActions')}
        title={t('scenes.treeActions')}
        onClick={(event) => openNodeMenuAt(node, event.currentTarget)}
      >
        <MoreHorizontal aria-hidden className="h-4 w-4" />
      </Button>
    ) : null;

  const sceneButton = (
    scene: SceneSummaryView,
    groupLabel: string,
    compact: boolean,
  ) => {
    const active = scene.id === activeSceneId;
    const current = scene.id === currentSceneId;
    const hasActions = Boolean(onViewScene || showNodeMenus);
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
        onContextMenu={(event) =>
          openNodeMenu({ kind: 'scene', id: scene.id }, event)
        }
        onKeyDown={nodeKeyDown({ kind: 'scene', id: scene.id })}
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
          !compact && !hasActions && 'w-full',
          !compact && hasActions && 'min-w-0 flex-1',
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
    if (!hasActions) return button;
    return (
      <span
        key={scene.id}
        className={cn(
          'flex min-w-0 items-center gap-1',
          compact ? 'shrink-0' : 'w-full',
        )}
      >
        {button}
        {onViewScene ? (
          <Button
            type="button"
            variant="ghost"
            size={isTabletScreen ? 'icon-md' : 'icon-sm'}
            className="shrink-0"
            data-testid="gm-run-scene-view"
            data-scene-id={scene.id}
            aria-label={t('scenes.previewSceneNamed', { name: scene.name })}
            title={t('scenes.previewSceneNamed', { name: scene.name })}
            onClick={() => onViewScene(scene.id)}
          >
            <Eye aria-hidden className="h-3.5 w-3.5" />
          </Button>
        ) : null}
        {nodeMenuButton({ kind: 'scene', id: scene.id })}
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

  const isStrip = variant === 'strip';
  const chapterButtonClass = isStrip
    ? 'focus-visible:ring-ring border-border bg-muted/60 hover:bg-muted flex min-h-9 items-center gap-1 rounded-full border px-2.5 text-xs font-semibold focus-visible:ring-2 focus-visible:outline-none'
    : 'focus-visible:ring-ring hover:bg-muted flex min-h-8 w-full items-center gap-1 rounded-md px-1.5 py-1 text-left focus-visible:ring-2 focus-visible:outline-none';
  const chapterRowClass = isStrip
    ? 'flex shrink-0 items-center gap-1.5'
    : undefined;
  const chapterChildrenClass = isStrip
    ? 'flex shrink-0 items-center gap-1.5'
    : 'mt-1 space-y-2 pl-1';
  const chapterChevronClass = isStrip
    ? 'h-3.5 w-3.5 shrink-0'
    : 'text-muted-foreground h-3.5 w-3.5 shrink-0';
  const chapterLabelClass = isStrip
    ? 'max-w-[9rem] truncate'
    : 'text-muted-foreground text-11px min-w-0 flex-1 truncate font-semibold tracking-wide uppercase';
  const leafButtonClass = isStrip
    ? 'focus-visible:ring-ring flex min-h-9 items-center gap-1 rounded-full border border-dashed px-2 text-xs focus-visible:ring-2 focus-visible:outline-none'
    : 'focus-visible:ring-ring hover:bg-muted flex min-h-8 w-full items-center gap-1 rounded-md px-1.5 py-1 text-left focus-visible:ring-2 focus-visible:outline-none';
  const leafRowClass = isStrip
    ? 'flex shrink-0 items-center gap-1.5'
    : undefined;
  const leafChildrenClass = isStrip
    ? 'flex shrink-0 items-center gap-1.5'
    : 'mt-0.5 space-y-0.5';
  const leafChevronClass = isStrip
    ? 'h-3 w-3 shrink-0'
    : 'text-muted-foreground h-3 w-3 shrink-0';
  const leafLabelClass = isStrip
    ? 'max-w-[9rem] truncate'
    : 'text-muted-foreground text-11px min-w-0 flex-1 truncate font-semibold tracking-wide uppercase';

  const leafChildren = (leaf: RunSceneLeaf) =>
    isStrip ? (
      <div id={domId('group', leaf.key)} className={leafChildrenClass}>
        {leaf.scenes.map((scene) => sceneButton(scene, leaf.label, true))}
      </div>
    ) : (
      <ul id={domId('group', leaf.key)} className={leafChildrenClass}>
        {leaf.scenes.map((scene) => (
          <li key={scene.id}>{sceneButton(scene, leaf.label, false)}</li>
        ))}
      </ul>
    );

  const chapterNodes = (
    <>
      {tree.chapters.map((chapter) => {
        const chapterOpen = expanded.has(chapter.key);
        return (
          <div
            key={chapter.key}
            data-testid="gm-run-scene-chapter"
            data-chapter-id={chapter.id}
            className={chapterRowClass}
          >
            <button
              type="button"
              data-testid="gm-run-scene-chapter-toggle"
              aria-expanded={chapterOpen}
              aria-controls={domId('chapter', chapter.key)}
              onClick={() => toggle(chapter.key)}
              onContextMenu={(event) =>
                openNodeMenu({ kind: 'chapter', id: chapter.id }, event)
              }
              onKeyDown={nodeKeyDown({ kind: 'chapter', id: chapter.id })}
              className={chapterButtonClass}
            >
              {chapterOpen ? (
                <ChevronDown aria-hidden className={chapterChevronClass} />
              ) : (
                <ChevronRight aria-hidden className={chapterChevronClass} />
              )}
              <span className={chapterLabelClass}>{chapter.label}</span>
              {activeDot(chapterOpen, chapterHasActive(chapter))}
            </button>
            {nodeMenuButton({ kind: 'chapter', id: chapter.id })}
            {chapterOpen ? (
              <div
                id={domId('chapter', chapter.key)}
                className={chapterChildrenClass}
              >
                {chapter.leaves.map((leaf) => {
                  const leafOpen = expanded.has(leaf.key);
                  return (
                    <div
                      key={leaf.key}
                      data-testid="gm-run-scene-group"
                      data-group-key={leaf.key}
                      className={leafRowClass}
                    >
                      <button
                        type="button"
                        data-testid="gm-run-scene-group-toggle"
                        aria-expanded={leafOpen}
                        aria-controls={domId('group', leaf.key)}
                        onClick={() => openLeaf(leaf)}
                        onContextMenu={
                          leaf.kind === 'location' && leaf.locationId
                            ? (event) =>
                                openNodeMenu(
                                  { kind: 'location', id: leaf.locationId! },
                                  event,
                                )
                            : undefined
                        }
                        onKeyDown={
                          leaf.kind === 'location' && leaf.locationId
                            ? nodeKeyDown({
                                kind: 'location',
                                id: leaf.locationId,
                              })
                            : treeKeyDown
                        }
                        className={leafButtonClass}
                      >
                        {leafOpen ? (
                          <ChevronDown
                            aria-hidden
                            className={leafChevronClass}
                          />
                        ) : (
                          <ChevronRight
                            aria-hidden
                            className={leafChevronClass}
                          />
                        )}
                        <span className={leafLabelClass} title={leaf.label}>
                          {leaf.label}
                        </span>
                        {activeDot(leafOpen, hasActive(leaf))}
                      </button>
                      {locationViewButton(leaf)}
                      {leaf.kind === 'location' && leaf.locationId
                        ? nodeMenuButton({
                            kind: 'location',
                            id: leaf.locationId,
                          })
                        : null}
                      {leafOpen ? leafChildren(leaf) : null}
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
          className={isStrip ? 'flex shrink-0 items-center gap-1.5' : 'pt-1'}
        >
          <button
            type="button"
            data-testid="gm-run-scene-group-toggle"
            aria-expanded={expanded.has(loose.key)}
            aria-controls={domId('group', loose.key)}
            onClick={() => toggle(loose.key)}
            className={leafButtonClass}
          >
            {expanded.has(loose.key) ? (
              <ChevronDown aria-hidden className={leafChevronClass} />
            ) : (
              <ChevronRight aria-hidden className={leafChevronClass} />
            )}
            <span className={leafLabelClass} title={loose.label}>
              {loose.label}
            </span>
            {activeDot(expanded.has(loose.key), hasActive(loose))}
          </button>
          {expanded.has(loose.key) ? leafChildren(loose) : null}
        </div>
      ) : null}
    </>
  );

  if (isStrip) {
    return (
      <div
        data-testid="gm-run-scenes"
        data-variant="strip"
        role="navigation"
        aria-label={t('scenes.runScenesList')}
        className="border-border bg-background flex flex-none items-center gap-2 overflow-x-auto border-b px-3 py-2"
      >
        {onCreateChapter ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-md"
            onClick={onCreateChapter}
            data-testid="gm-run-scene-create-chapter"
            aria-label={t('scenes.newChapterTitle')}
            title={t('scenes.newChapterTitle')}
          >
            <Plus aria-hidden className="h-4 w-4" />
          </Button>
        ) : null}
        {chapterNodes}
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
      {onCreateChapter ? (
        <div className="flex items-center justify-between gap-2 px-1.5 pb-2">
          <h2 className="text-muted-foreground text-11px font-semibold tracking-widest uppercase">
            {t('scenes.runScenesList')}
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onCreateChapter}
            data-testid="gm-run-scene-create-chapter"
            aria-label={t('scenes.newChapterTitle')}
            title={t('scenes.newChapterTitle')}
          >
            <Plus aria-hidden className="h-4 w-4" />
          </Button>
        </div>
      ) : (
        <h2 className="text-muted-foreground text-11px px-1.5 pb-2 font-semibold tracking-widest uppercase">
          {t('scenes.runScenesList')}
        </h2>
      )}
      <nav className="space-y-1">{chapterNodes}</nav>
    </aside>
  );
}
