'use client';

import { useMemo } from 'react';

import type { SceneListData } from '@/components/scene/scene-client';
import { useTranslation } from '@/context/language-context';
import type { SceneSummaryView } from '@/lib/scene';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: GM RUN SCENES ──────────────────────────────────────────────
 * Список сцен стола для контекста и ручного перехода: глава → локация → сцена
 * (одиночные сцены — под главой, сцены без главы — в конце). Активная сцена
 * помечена текстом «На экране», текущая — подсветкой и `aria-current`.
 *
 * Два вида одной разметки: боковая колонка на десктопе и горизонтальная
 * полоса над картой на планшете, где место дороже. На телефоне список не
 * показывается: экран там только для чтения.
 */
interface RunSceneGroup {
  key: string;
  label: string;
  scenes: SceneSummaryView[];
}

function groupScenes(list: SceneListData, noChapter: string): RunSceneGroup[] {
  const groups: RunSceneGroup[] = [];
  const assigned = new Set<string>();
  const chapters = [...list.chapters].sort((a, b) => a.order - b.order);
  for (const chapter of chapters) {
    const locations = list.locations
      .filter((location) => location.chapterId === chapter.id)
      .sort((a, b) => a.order - b.order);
    for (const location of locations) {
      const scenes = list.scenes.filter(
        (scene) => scene.locationId === location.id,
      );
      if (scenes.length === 0) continue;
      for (const scene of scenes) assigned.add(scene.id);
      groups.push({
        key: `loc:${location.id}`,
        label: location.name,
        scenes,
      });
    }
    const standalone = list.scenes.filter(
      (scene) => scene.chapterId === chapter.id && !scene.locationId,
    );
    if (standalone.length > 0) {
      for (const scene of standalone) assigned.add(scene.id);
      groups.push({
        key: `ch:${chapter.id}`,
        label: chapter.name,
        scenes: standalone,
      });
    }
  }
  // Сцены без главы (и осиротевшие после чужих правок) не теряются.
  const loose = list.scenes.filter((scene) => !assigned.has(scene.id));
  if (loose.length > 0) {
    groups.push({ key: 'loose', label: noChapter, scenes: loose });
  }
  return groups;
}

export function GmRunScenes({
  list,
  currentSceneId,
  activeSceneId,
  variant,
  onOpen,
}: {
  list: SceneListData;
  currentSceneId: string | null;
  activeSceneId: string | null;
  variant: 'sidebar' | 'strip';
  onOpen: (sceneId: string) => void;
}) {
  const { t } = useTranslation();
  const groups = useMemo(
    () => groupScenes(list, t('scenes.noChapter')),
    [list, t],
  );
  const labelFor = (scene: SceneSummaryView, group: RunSceneGroup) =>
    `${scene.name} — ${group.label}`;

  if (variant === 'strip') {
    return (
      <div
        data-testid="gm-run-scenes"
        data-variant="strip"
        role="navigation"
        aria-label={t('scenes.runScenesList')}
        className="border-border bg-background flex flex-none items-center gap-3 overflow-x-auto border-b px-3 py-2"
      >
        {groups.map((group) => (
          <div
            key={group.key}
            className="flex shrink-0 items-center gap-1.5"
            data-testid="gm-run-scene-group"
          >
            <span className="text-muted-foreground max-w-[9rem] truncate text-[11px] font-semibold tracking-wide uppercase">
              {group.label}
            </span>
            {group.scenes.map((scene) => {
              const active = scene.id === activeSceneId;
              const current = scene.id === currentSceneId;
              return (
                <button
                  key={scene.id}
                  type="button"
                  data-testid="gm-run-scene-item"
                  data-scene-id={scene.id}
                  data-active={active ? 'true' : 'false'}
                  aria-current={current ? 'true' : undefined}
                  title={labelFor(scene, group)}
                  onClick={() => onOpen(scene.id)}
                  className={cn(
                    'focus-visible:ring-ring flex min-h-9 max-w-[13rem] items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none',
                    current
                      ? 'border-primary bg-primary-soft text-primary-soft-foreground font-semibold'
                      : 'border-border bg-card hover:bg-muted',
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'h-2 w-2 shrink-0 rounded-full',
                      active ? 'bg-success' : 'bg-muted-foreground/40',
                    )}
                  />
                  <span className="min-w-0 truncate">{scene.name}</span>
                  {active ? (
                    <span className="bg-success-soft text-success-soft-foreground shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold">
                      {t('scenes.onScreen')}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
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
      <h2 className="text-muted-foreground px-1.5 pb-2 text-[11px] font-semibold tracking-widest uppercase">
        {t('scenes.runScenesList')}
      </h2>
      <nav className="space-y-3">
        {groups.map((group) => (
          <div key={group.key} data-testid="gm-run-scene-group">
            <p
              className="text-muted-foreground truncate px-1.5 pb-1 text-[11px] font-semibold tracking-wide uppercase"
              title={group.label}
            >
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {group.scenes.map((scene) => {
                const active = scene.id === activeSceneId;
                const current = scene.id === currentSceneId;
                return (
                  <li key={scene.id}>
                    <button
                      type="button"
                      data-testid="gm-run-scene-item"
                      data-scene-id={scene.id}
                      data-active={active ? 'true' : 'false'}
                      aria-current={current ? 'true' : undefined}
                      onClick={() => onOpen(scene.id)}
                      className={cn(
                        'focus-visible:ring-ring flex min-h-9 w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none',
                        current
                          ? 'bg-primary-soft text-primary-soft-foreground font-semibold'
                          : 'hover:bg-muted',
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          'h-2 w-2 shrink-0 rounded-full',
                          active ? 'bg-success' : 'bg-muted-foreground/40',
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {scene.name}
                      </span>
                      {active ? (
                        <span className="text-success-soft-foreground bg-success-soft shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold">
                          {t('scenes.onScreen')}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}
