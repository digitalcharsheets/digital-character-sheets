'use client';

import { useState } from 'react';

import { Folder, GripVertical, Plus } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTranslation } from '@/context/language-context';
import { SCENE_LIMITS } from '@/lib/parties/scene-limits';
import type { SceneSummaryView } from '@/lib/parties/scene-types';
import { cn } from '@/lib/utils';

/**
 * Список сцен стола: выбор, активная сцена и создание новой. Порядок — по
 * времени создания (сервер отдаёт уже отсортированным), поэтому список не
 * прыгает при переименовании.
 */
export function SceneList({
  scenes,
  activeSceneId,
  selectedId,
  readOnly = false,
  creating = false,
  onSelect,
  onCreate,
  onReorder,
  onMoveScene,
}: {
  scenes: SceneSummaryView[];
  activeSceneId: string | null;
  selectedId: string | null;
  readOnly?: boolean;
  creating?: boolean;
  onSelect: (id: string) => void;
  onCreate: (name: string) => void;
  /** Новый порядок id после перетаскивания внутри папки. */
  onReorder?: (ids: string[]) => void;
  /** Перетащили в другую папку: id, папка (undefined — без папки), перед кем. */
  onMoveScene?: (
    id: string,
    folder: string | undefined,
    beforeId?: string,
  ) => void;
}) {
  const { t } = useTranslation();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const groups = scenes.reduce<
    { folder: string | undefined; scenes: SceneSummaryView[] }[]
  >((result, scene) => {
    const folder = scene.folder?.trim() || undefined;
    const group = result.find((item) => item.folder === folder);
    if (group) group.scenes.push(scene);
    else result.push({ folder, scenes: [scene] });
    return result;
  }, []);

  const moveScene = (targetId: string) => {
    if (!draggingId || draggingId === targetId) return;
    const source = scenes.find((scene) => scene.id === draggingId);
    const target = scenes.find((scene) => scene.id === targetId);
    if (!source || !target) return;
    const sourceFolder = source.folder?.trim() || undefined;
    const targetFolder = target.folder?.trim() || undefined;
    if (sourceFolder !== targetFolder) {
      onMoveScene?.(draggingId, targetFolder, targetId);
      setDraggingId(null);
      return;
    }
    if (!onReorder) return;
    const ids = scenes.map((scene) => scene.id);
    const from = ids.indexOf(draggingId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    ids.splice(from, 1);
    ids.splice(to, 0, draggingId);
    onReorder(ids);
    setDraggingId(null);
  };

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreate(trimmed);
    setName('');
    setDialogOpen(false);
  };

  return (
    <aside
      data-testid="scene-list"
      className="border-border bg-card flex min-h-0 flex-col overflow-hidden rounded-lg border"
    >
      <div className="border-border flex items-baseline justify-between gap-2 border-b px-4 py-2.5">
        <h2 className="text-sm font-semibold">{t('scenes.title')}</h2>
        <span
          className="text-muted-foreground text-sm tabular-nums"
          title={t('scenes.limitHint', {
            limit: SCENE_LIMITS.scenesPerParty,
          })}
        >
          {scenes.length} / {SCENE_LIMITS.scenesPerParty}
        </span>
      </div>
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
        {scenes.length === 0 ? (
          <div className="text-muted-foreground px-2 py-6 text-center text-sm">
            <p className="text-foreground font-medium">{t('scenes.empty')}</p>
            <p className="mt-1">{t('scenes.emptyHint')}</p>
          </div>
        ) : null}
        {groups.map((group) => (
          <div
            key={group.folder ?? '__none'}
            data-testid="scene-folder"
            data-folder={group.folder ?? ''}
            onDragOver={(event) => {
              if (!draggingId) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
            }}
            onDrop={(event) => {
              event.preventDefault();
              if (!draggingId) return;
              const source = scenes.find((scene) => scene.id === draggingId);
              if (!source) return;
              const sourceFolder = source.folder?.trim() || undefined;
              if (sourceFolder !== group.folder) {
                onMoveScene?.(draggingId, group.folder);
              } else if (onReorder) {
                const ids = scenes
                  .map((scene) => scene.id)
                  .filter((id) => id !== draggingId);
                ids.push(draggingId);
                onReorder(ids);
              }
              setDraggingId(null);
            }}
            className="space-y-1.5"
          >
            {group.folder ? (
              <p className="text-muted-foreground flex items-center gap-1 px-1 pt-1 text-[11px] font-semibold tracking-wide uppercase">
                <Folder className="h-3 w-3" aria-hidden />
                {group.folder}
              </p>
            ) : null}
            {group.scenes.map((scene) => {
              const active = scene.id === activeSceneId;
              const selected = scene.id === selectedId;
              return (
                <div
                  key={scene.id}
                  draggable={!readOnly && Boolean(onReorder || onMoveScene)}
                  onDragStart={(event) => {
                    setDraggingId(scene.id);
                    event.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(event) => {
                    if (!draggingId || draggingId === scene.id) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    moveScene(scene.id);
                  }}
                  onDragEnd={() => setDraggingId(null)}
                  className={cn(
                    'flex items-stretch gap-1 rounded-md',
                    draggingId === scene.id && 'opacity-50',
                    draggingId && draggingId !== scene.id
                      ? 'hover:ring-primary/40 hover:ring-1'
                      : null,
                  )}
                >
                  {readOnly || (!onReorder && !onMoveScene) ? null : (
                    <span
                      aria-hidden
                      data-testid="scene-drag-handle"
                      className="text-muted-foreground flex w-5 shrink-0 cursor-grab items-center justify-center"
                    >
                      <GripVertical className="h-4 w-4" />
                    </span>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    data-testid="scene-list-item"
                    aria-current={selected ? 'true' : undefined}
                    onClick={() => onSelect(scene.id)}
                    className={cn(
                      'border-border hover:bg-muted/50 h-auto min-w-0 flex-1 flex-col items-start justify-start rounded-md border px-3 py-2 text-left',
                      selected && 'border-primary bg-primary-soft/40',
                    )}
                  >
                    <span className="flex w-full items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">
                        {scene.name}
                      </span>
                      {active ? (
                        <Badge variant="success" className="shrink-0">
                          {t('scenes.onScreen')}
                        </Badge>
                      ) : null}
                    </span>
                    <span className="text-muted-foreground mt-0.5 block text-xs tabular-nums">
                      {t('display.grid', {
                        size: scene.grid.size,
                        unit:
                          scene.grid.unit === 'ft'
                            ? t('scenes.unitFt')
                            : t('scenes.unitM'),
                        cols: scene.grid.cols,
                        rows: scene.grid.rows,
                      })}
                    </span>
                  </Button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {readOnly ? null : (
        <div className="border-border border-t p-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full"
            disabled={creating || scenes.length >= SCENE_LIMITS.scenesPerParty}
            title={
              scenes.length >= SCENE_LIMITS.scenesPerParty
                ? t('scenes.limitReached', {
                    limit: SCENE_LIMITS.scenesPerParty,
                  })
                : undefined
            }
            onClick={() => setDialogOpen(true)}
          >
            <Plus className="h-4 w-4" aria-hidden />
            {t('scenes.new')}
          </Button>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('scenes.newTitle')}</DialogTitle>
            <DialogDescription>{t('scenes.newDescription')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="new-scene-name">{t('scenes.tokenLabel')}</Label>
            <Input
              id="new-scene-name"
              value={name}
              maxLength={80}
              placeholder={t('scenes.namePlaceholder')}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') submit();
              }}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              disabled={!name.trim() || creating}
              onClick={submit}
            >
              {creating ? t('scenes.creating') : t('scenes.create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
