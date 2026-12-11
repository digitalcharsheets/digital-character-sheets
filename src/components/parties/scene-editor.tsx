'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
import { removePrimitive, removeToken } from '@/lib/parties/scene-edit';
import type { SceneRecord, SceneSummaryView } from '@/lib/parties/scene-types';
import type { RosterEntryView } from '@/lib/parties/types';

import { SceneCanvas } from './scene-canvas';
import type { SceneSelection, SceneTool } from './scene-editor-types';
import { SceneInspector } from './scene-inspector';
import { SceneList } from './scene-list';
import { SceneToolbar } from './scene-toolbar';

/**
 * ─── LANDMARK: SCENE EDITOR ───────────────────────────────────────────────
 * Вкладка «Сцены» стола мастера: список локаций, канвас и инспектор.
 * Редактор держит черновик сцены, стек undo/redo и автосохранение по
 * паузе (1,2 с); сохранение — `PATCH` с `If-Match: <rev>`, поэтому
 * параллельное окно получает `409` и предложение перезагрузить, а не
 * молча затирает чужую правку.
 *
 * Мобильная версия только читает (D7): инструменты и инспектор скрыты,
 * остаются список и карта. Архивный стол — тоже только чтение.
 */

const AUTOSAVE_DELAY_MS = 1200;

interface SceneListData {
  scenes: SceneSummaryView[];
  activeSceneId: string | null;
  scenesRev: number;
}

export function SceneEditor({
  partyId,
  archived,
}: {
  partyId: string;
  archived: boolean;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { isSmallScreen } = useViewportFlags();
  // На телефоне редактор только читает (D7): инструменты и инспектор скрыты.
  const readOnly = archived || isSmallScreen;

  const [list, setList] = useState<SceneListData | null>(null);
  const [listError, setListError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [scene, setScene] = useState<SceneRecord | null>(null);
  const [sceneLoading, setSceneLoading] = useState(false);
  const [tool, setTool] = useState<SceneTool>('select');
  const [selection, setSelection] = useState<SceneSelection>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [creating, setCreating] = useState(false);
  const [roster, setRoster] = useState<RosterEntryView[]>([]);
  const [undo, setUndo] = useState<SceneRecord[]>([]);
  const [redo, setRedo] = useState<SceneRecord[]>([]);
  const savingRef = useRef(false);

  const applyList = useCallback((next: SceneListData) => {
    setList(next);
    setSelectedId((current) => {
      if (current && next.scenes.some((item) => item.id === current)) {
        return current;
      }
      return next.scenes[0]?.id ?? null;
    });
  }, []);

  const loadList = useCallback(async () => {
    try {
      const response = await fetch(`/api/parties/${partyId}/scenes`, {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`scenes list ${response.status}`);
      const body = (await response.json()) as SceneListData;
      applyList({
        scenes: body.scenes,
        activeSceneId: body.activeSceneId,
        scenesRev: body.scenesRev,
      });
      setListError(false);
    } catch {
      setListError(true);
    }
  }, [applyList, partyId]);

  useEffect(() => {
    const kickoff = window.setTimeout(() => void loadList(), 0);
    return () => window.clearTimeout(kickoff);
  }, [loadList]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`/api/parties/${partyId}/characters`, {
          cache: 'no-store',
        });
        if (!response.ok) return;
        const body = (await response.json()) as {
          characters?: RosterEntryView[];
        };
        if (!cancelled && body.characters) setRoster(body.characters);
      } catch {
        // Ростер — подсказка для привязки токенов: без него редактор работает.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [partyId]);

  const loadScene = useCallback(
    async (sceneId: string) => {
      setSceneLoading(true);
      try {
        const response = await fetch(
          `/api/parties/${partyId}/scenes/${sceneId}`,
          { cache: 'no-store' },
        );
        if (response.status === 404) {
          await loadList();
          setScene(null);
          return;
        }
        if (!response.ok) throw new Error(`scene ${response.status}`);
        const body = (await response.json()) as { scene?: SceneRecord };
        if (!body.scene) throw new Error('scene is empty');
        setScene(body.scene);
        setDirty(false);
        setConflict(false);
        setUndo([]);
        setRedo([]);
        setSelection(null);
      } catch {
        toast({ variant: 'destructive', title: t('scenes.loadError') });
      } finally {
        setSceneLoading(false);
      }
    },
    [loadList, partyId, t, toast],
  );

  useEffect(() => {
    const kickoff = window.setTimeout(() => {
      if (!selectedId) {
        setScene(null);
        return;
      }
      void loadScene(selectedId);
    }, 0);
    return () => window.clearTimeout(kickoff);
  }, [loadScene, selectedId]);

  const save = useCallback(
    async (draft: SceneRecord) => {
      if (savingRef.current) return;
      savingRef.current = true;
      setSaving(true);
      try {
        const response = await fetch(
          `/api/parties/${partyId}/scenes/${draft.id}`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              'If-Match': `"${draft.rev}"`,
            },
            body: JSON.stringify({
              name: draft.name,
              grid: draft.grid,
              background: draft.background,
              primitives: draft.primitives,
              tokens: draft.tokens,
            }),
          },
        );
        if (response.status === 409) {
          setConflict(true);
          return;
        }
        if (!response.ok) throw new Error(`save ${response.status}`);
        const body = (await response.json()) as { scene?: SceneRecord };
        if (!body.scene) throw new Error('saved scene is empty');
        const saved = body.scene;
        setScene((current) =>
          current && current.id === saved.id
            ? { ...current, rev: saved.rev, updatedAt: saved.updatedAt }
            : current,
        );
        setDirty(false);
        setList((current) =>
          current
            ? {
                ...current,
                scenes: current.scenes.map((item) =>
                  item.id === saved.id
                    ? {
                        ...item,
                        name: saved.name,
                        grid: saved.grid,
                        background: saved.background,
                        rev: saved.rev,
                        updatedAt: saved.updatedAt,
                        primitiveCount: saved.primitives.length,
                        tokenCount: saved.tokens.length,
                        visibleTokenCount: saved.tokens.filter(
                          (token) => token.visible,
                        ).length,
                      }
                    : item,
                ),
              }
            : current,
        );
      } catch {
        toast({ variant: 'destructive', title: t('scenes.saveError') });
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    },
    [partyId, t, toast],
  );

  useEffect(() => {
    if (!dirty || readOnly || conflict) return;
    const timer = window.setTimeout(() => {
      if (scene) void save(scene);
    }, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [dirty, readOnly, conflict, save, scene]);

  const mutate = useCallback(
    (next: SceneRecord) => {
      if (readOnly) return;
      setScene((current) => {
        if (!current) return current;
        setUndo((stack) => [...stack.slice(-99), current]);
        setRedo([]);
        setDirty(true);
        return next;
      });
    },
    [readOnly],
  );

  const undoEdit = useCallback(() => {
    setUndo((stack) => {
      const previous = stack[stack.length - 1];
      if (!previous) return stack;
      setScene((current) => {
        if (current) setRedo((redoStack) => [...redoStack, current]);
        setDirty(true);
        return previous;
      });
      return stack.slice(0, -1);
    });
  }, []);

  const redoEdit = useCallback(() => {
    setRedo((stack) => {
      const next = stack[stack.length - 1];
      if (!next) return stack;
      setScene((current) => {
        if (current) setUndo((undoStack) => [...undoStack.slice(-99), current]);
        setDirty(true);
        return next;
      });
      return stack.slice(0, -1);
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (readOnly) return;
      const target = event.target as HTMLElement | null;
      const editing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (editing) return;
      const modifier = event.metaKey || event.ctrlKey;
      if (modifier && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) redoEdit();
        else undoEdit();
        return;
      }
      if (event.key === 'Escape') {
        setSelection(null);
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (!selection || !scene) return;
        event.preventDefault();
        mutate(
          selection.kind === 'token'
            ? removeToken(scene, selection.id)
            : removePrimitive(scene, selection.id),
        );
        setSelection(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mutate, readOnly, redoEdit, scene, selection, undoEdit]);

  const createScene = async (name: string) => {
    setCreating(true);
    try {
      const response = await fetch(`/api/parties/${partyId}/scenes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!response.ok) throw new Error(`create scene ${response.status}`);
      const body = (await response.json()) as { scene?: SceneRecord };
      await loadList();
      if (body.scene) setSelectedId(body.scene.id);
    } catch {
      toast({ variant: 'destructive', title: t('scenes.saveError') });
    } finally {
      setCreating(false);
    }
  };

  const deleteScene = async () => {
    if (!scene) return;
    try {
      const response = await fetch(
        `/api/parties/${partyId}/scenes/${scene.id}`,
        { method: 'DELETE' },
      );
      if (!response.ok) throw new Error(`delete scene ${response.status}`);
      setSelectedId(null);
      await loadList();
    } catch {
      toast({ variant: 'destructive', title: t('scenes.saveError') });
    }
  };

  const showActive = async () => {
    if (!scene) return;
    try {
      const response = await fetch(`/api/parties/${partyId}/active-scene`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sceneId: scene.id }),
      });
      if (!response.ok) throw new Error(`active scene ${response.status}`);
      setList((current) =>
        current ? { ...current, activeSceneId: scene.id } : current,
      );
    } catch {
      toast({ variant: 'destructive', title: t('scenes.saveError') });
    }
  };

  const deleteSelection = () => {
    if (!scene || !selection) return;
    mutate(
      selection.kind === 'token'
        ? removeToken(scene, selection.id)
        : removePrimitive(scene, selection.id),
    );
    setSelection(null);
  };

  const active = scene ? list?.activeSceneId === scene.id : false;

  if (list === null && !listError) {
    return (
      <div className="space-y-3" data-testid="scene-editor-loading">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  if (listError) {
    return (
      <Alert variant="destructive">
        <AlertDescription className="flex items-center gap-3">
          {t('scenes.loadError')}
          <Button size="sm" variant="outline" onClick={() => void loadList()}>
            {t('scenes.retry')}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div data-testid="scene-editor" className="space-y-3">
      {readOnly ? (
        <Alert>
          <AlertDescription>
            {archived ? t('scenes.archived') : t('scenes.mobileReadOnly')}
          </AlertDescription>
        </Alert>
      ) : null}
      {conflict ? (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center gap-3">
            {t('scenes.conflict')}
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setDirty(false);
                if (scene) void loadScene(scene.id);
              }}
            >
              {t('scenes.reload')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-3 min-[1100px]:grid-cols-[220px_minmax(0,1fr)_300px] md:grid-cols-2">
        <SceneList
          scenes={list?.scenes ?? []}
          activeSceneId={list?.activeSceneId ?? null}
          selectedId={selectedId}
          readOnly={readOnly}
          creating={creating}
          onSelect={setSelectedId}
          onCreate={(name) => void createScene(name)}
        />

        <section className="flex min-w-0 flex-col gap-2 min-[1100px]:col-start-2">
          {readOnly ? null : (
            <SceneToolbar
              tool={tool}
              onToolChange={setTool}
              canUndo={undo.length > 0}
              canRedo={redo.length > 0}
              onUndo={undoEdit}
              onRedo={redoEdit}
            />
          )}
          <div className="border-border bg-card relative rounded-lg border p-2">
            {sceneLoading || !scene ? (
              <div className="flex aspect-[3/2] items-center justify-center">
                <Skeleton className="h-full w-full" />
              </div>
            ) : (
              <div
                className="w-full"
                style={{
                  aspectRatio: `${scene.grid.cols} / ${scene.grid.rows}`,
                }}
              >
                <SceneCanvas
                  scene={scene}
                  tool={tool}
                  selection={selection}
                  readOnly={readOnly}
                  onChange={mutate}
                  onSelect={setSelection}
                />
              </div>
            )}
          </div>
          <div className="text-muted-foreground flex items-center justify-between px-1 text-xs">
            <span>
              {readOnly
                ? null
                : conflict
                  ? t('scenes.conflict')
                  : saving
                    ? t('scenes.saving')
                    : dirty
                      ? t('scenes.saving')
                      : t('scenes.saved')}
            </span>
            <span className="tabular-nums">
              {scene
                ? `${scene.grid.cols}×${scene.grid.rows} · ${scene.primitives.length} / ${scene.tokens.length}`
                : null}
            </span>
          </div>
        </section>

        {scene && !isSmallScreen ? (
          <div className="min-h-0 min-[1100px]:col-span-1 min-[1100px]:col-start-3 md:col-span-2">
            <SceneInspector
              partyId={partyId}
              scene={scene}
              selection={selection}
              readOnly={readOnly}
              active={active}
              roster={roster}
              onSceneChange={mutate}
              onDeleteSelection={deleteSelection}
              onShowActive={() => void showActive()}
              onDeleteScene={() => void deleteScene()}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
