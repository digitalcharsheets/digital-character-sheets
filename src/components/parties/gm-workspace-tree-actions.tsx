'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  Monitor,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';

import type { SceneListData } from '@/components/scene/scene-client';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import { SCENE_LIMITS } from '@/lib/scene';

import { ConfirmDialog } from './confirm-dialog';
import type { GmRunSceneNode } from './gm-run-scenes';
import { layoutErrorNotice } from './layout-client';
import { NameDialog } from './name-dialog';
import type { SceneLibraryController } from './use-scene-library';
import { useSceneLibraryDialogs } from './use-scene-library-dialogs';

export type GmRunSceneMenuAnchor = { x: number; y: number };

type MenuItem = {
  key: string;
  label?: string;
  icon?: ReactNode;
  onSelect?: () => void;
  disabled?: boolean;
  title?: string;
  separator?: boolean;
};

function SceneTreeMenu({
  anchor,
  items,
  onClose,
}: {
  anchor: GmRunSceneMenuAnchor;
  items: MenuItem[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [onClose]);

  useEffect(() => {
    const first = ref.current?.querySelector<HTMLButtonElement>(
      'button:not(:disabled)',
    );
    first?.focus();
  }, []);

  const moveFocus = (direction: 1 | -1) => {
    const buttons = Array.from(
      ref.current?.querySelectorAll<HTMLButtonElement>(
        'button:not(:disabled)',
      ) ?? [],
    );
    if (buttons.length === 0) return;
    const current = buttons.indexOf(
      document.activeElement as HTMLButtonElement,
    );
    const next =
      direction === 1
        ? (current + 1 + buttons.length) % buttons.length
        : (current - 1 + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  return (
    <div
      ref={ref}
      role="menu"
      tabIndex={-1}
      data-testid="gm-workspace-tree-menu"
      aria-label={t('scenes.treeActions')}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        } else if (event.key === 'ArrowDown') {
          event.preventDefault();
          moveFocus(1);
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          moveFocus(-1);
        }
      }}
      style={{
        left: Math.max(4, Math.min(anchor.x, window.innerWidth - 240)),
        top: Math.max(4, Math.min(anchor.y, window.innerHeight - 280)),
      }}
      className="border-border bg-popover text-popover-foreground fixed z-[60] min-w-56 rounded-md border p-1 shadow-lg"
    >
      {items.map((item) =>
        item.separator ? (
          <div
            key={item.key}
            role="separator"
            className="bg-border my-1 h-px"
          />
        ) : (
          <Button
            key={item.key}
            type="button"
            variant="ghost"
            size="sm"
            role="menuitem"
            disabled={item.disabled}
            title={item.title}
            data-testid={`gm-workspace-tree-menu-${item.key}`}
            className="w-full justify-start gap-2 px-2 text-left text-xs font-normal"
            onClick={() => {
              onClose();
              item.onSelect?.();
            }}
          >
            {item.icon ? (
              <span aria-hidden className="shrink-0">
                {item.icon}
              </span>
            ) : null}
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
          </Button>
        ),
      )}
    </div>
  );
}

/**
 * ─── LANDMARK: WORKSPACE TREE ACTIONS ─────────────────────────────────────
 * Контекстное меню дерева редактирования: главы и локации управляются теми
 * же диалогами, что в старой библиотеке; сцены открываются, смотрятся,
 * переносятся и ставятся в эфир. Контекстное меню доступно только в
 * редактировании; в ведении дерево остаётся навигацией.
 */
export function useGmWorkspaceTreeActions({
  partyId,
  list,
  library,
  readOnly,
  openEditor,
  openSceneViewer,
  openLocationViewer,
  showActive,
  duplicateScene,
  deleteScene,
  renameScene,
  onCreateSceneInChapter,
  onCreateSceneInLocation,
}: {
  partyId: string;
  list: SceneListData;
  library: SceneLibraryController;
  readOnly: boolean;
  openEditor: (sceneId: string) => void;
  openSceneViewer: (sceneId: string) => void;
  openLocationViewer: (locationId: string) => void;
  showActive: (sceneId: string | null) => Promise<boolean>;
  duplicateScene: (sceneId: string) => Promise<boolean>;
  deleteScene: (sceneId: string) => Promise<void>;
  renameScene: (sceneId: string, name: string) => Promise<void>;
  onCreateSceneInChapter: (chapterId: string) => void;
  onCreateSceneInLocation: (locationId: string) => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [menu, setMenu] = useState<{
    node: GmRunSceneNode;
    anchor: GmRunSceneMenuAnchor;
  } | null>(null);
  const [renameSceneId, setRenameSceneId] = useState<string | null>(null);
  const [deleteSceneId, setDeleteSceneId] = useState<string | null>(null);
  const {
    openCreateChapter,
    openCreateLocation,
    openRenameChapter,
    openDeleteChapter,
    openEditLocation,
    openDeleteLocation,
    openMoveScene,
    dialogs,
  } = useSceneLibraryDialogs({ partyId, list, library });

  const runAction = async (task: () => Promise<unknown>) => {
    try {
      await task();
    } catch (caught) {
      const notice = layoutErrorNotice(caught);
      toast({
        variant: 'destructive',
        title: t('scenes.saveError'),
        description: t(notice.key, notice.vars),
      });
    }
  };

  const chapterNotEmpty = (chapterId: string) =>
    list.locations.some((location) => location.chapterId === chapterId) ||
    list.scenes.some((scene) => scene.chapterId === chapterId);

  const itemsFor = (node: GmRunSceneNode): MenuItem[] => {
    if (node.kind === 'chapter') {
      const chapter = list.chapters.find((item) => item.id === node.id);
      const index = list.chapters.findIndex((item) => item.id === node.id);
      if (!chapter) return [];
      const notEmpty = chapterNotEmpty(chapter.id);
      return [
        {
          key: 'new-scene',
          label: t('scenes.new'),
          icon: <Plus className="h-4 w-4" />,
          disabled: list.scenes.length >= SCENE_LIMITS.scenesPerParty,
          onSelect: () => onCreateSceneInChapter(chapter.id),
        },
        {
          key: 'new-location',
          label: t('scenes.newLocation'),
          icon: <Plus className="h-4 w-4" />,
          disabled: list.locations.length >= SCENE_LIMITS.locationsPerParty,
          onSelect: () => openCreateLocation(chapter.id),
        },
        {
          key: 'rename-chapter',
          label: t('scenes.renameChapter'),
          icon: <Pencil className="h-4 w-4" />,
          onSelect: () => openRenameChapter(chapter),
        },
        {
          key: 'chapter-up',
          label: t('scenes.chapterOrderUp'),
          icon: <ArrowUp className="h-4 w-4" />,
          disabled: index <= 0,
          onSelect: () =>
            void runAction(() => library.moveChapter(chapter.id, -1)),
        },
        {
          key: 'chapter-down',
          label: t('scenes.chapterOrderDown'),
          icon: <ArrowDown className="h-4 w-4" />,
          disabled: index < 0 || index >= list.chapters.length - 1,
          onSelect: () =>
            void runAction(() => library.moveChapter(chapter.id, 1)),
        },
        { key: 'separator-delete', separator: true },
        {
          key: 'delete-chapter',
          label: t('scenes.deleteChapter'),
          icon: <Trash2 className="h-4 w-4" />,
          disabled: notEmpty,
          title: notEmpty ? t('scenes.deleteChapterNotEmpty') : undefined,
          onSelect: () => openDeleteChapter(chapter),
        },
      ];
    }

    if (node.kind === 'location') {
      const location = list.locations.find((item) => item.id === node.id);
      if (!location) return [];
      const siblings = list.locations
        .filter((item) => item.chapterId === location.chapterId)
        .sort((a, b) => a.order - b.order);
      const index = siblings.findIndex((item) => item.id === location.id);
      return [
        {
          key: 'new-scene',
          label: t('scenes.new'),
          icon: <Plus className="h-4 w-4" />,
          disabled:
            list.scenes.length >= SCENE_LIMITS.scenesPerParty ||
            location.scenes.length >= SCENE_LIMITS.scenesPerLocation,
          onSelect: () => onCreateSceneInLocation(location.id),
        },
        {
          key: 'view-location',
          label: t('scenes.previewLocationNamed', { name: location.name }),
          icon: <Eye className="h-4 w-4" />,
          onSelect: () => openLocationViewer(location.id),
        },
        {
          key: 'edit-location',
          label: t('scenes.editLocation'),
          icon: <Pencil className="h-4 w-4" />,
          onSelect: () => openEditLocation(location),
        },
        {
          key: 'location-up',
          label: t('scenes.locationOrderUp'),
          icon: <ArrowUp className="h-4 w-4" />,
          disabled: index <= 0,
          onSelect: () =>
            void runAction(() =>
              library.moveLocation(location.chapterId, location.id, -1),
            ),
        },
        {
          key: 'location-down',
          label: t('scenes.locationOrderDown'),
          icon: <ArrowDown className="h-4 w-4" />,
          disabled: index < 0 || index >= siblings.length - 1,
          onSelect: () =>
            void runAction(() =>
              library.moveLocation(location.chapterId, location.id, 1),
            ),
        },
        { key: 'separator-delete', separator: true },
        {
          key: 'delete-location',
          label: t('scenes.deleteLocation'),
          icon: <Trash2 className="h-4 w-4" />,
          onSelect: () => openDeleteLocation(location),
        },
      ];
    }

    const scene = list.scenes.find((item) => item.id === node.id);
    if (!scene) return [];
    const active = scene.id === list.activeSceneId;
    const siblings = list.scenes.filter((item) => {
      if (scene.locationId) return item.locationId === scene.locationId;
      if (scene.chapterId) {
        return item.chapterId === scene.chapterId && !item.locationId;
      }
      return !item.chapterId && !item.locationId;
    });
    const sceneIndex = siblings.findIndex((item) => item.id === scene.id);
    const moveSceneOrder = (direction: -1 | 1) => {
      const target = sceneIndex + direction;
      if (target < 0 || target >= siblings.length) return;
      const ids = siblings.map((item) => item.id);
      const [moved] = ids.splice(sceneIndex, 1);
      if (moved === undefined) return;
      ids.splice(target, 0, moved);
      void runAction(() => library.reorderSceneSubset(ids));
    };
    return [
      {
        key: 'open-scene',
        label: t('scenes.openEditor'),
        icon: <Pencil className="h-4 w-4" />,
        onSelect: () => openEditor(scene.id),
      },
      {
        key: 'view-scene',
        label: t('scenes.previewSceneNamed', { name: scene.name }),
        icon: <Eye className="h-4 w-4" />,
        onSelect: () => openSceneViewer(scene.id),
      },
      {
        key: 'rename-scene',
        label: t('scenes.renameScene'),
        icon: <Pencil className="h-4 w-4" />,
        onSelect: () => setRenameSceneId(scene.id),
      },
      {
        key: 'duplicate-scene',
        label: t('scenes.duplicateScene'),
        icon: <Copy className="h-4 w-4" />,
        onSelect: () => void duplicateScene(scene.id),
      },
      {
        key: 'scene-up',
        label: t('scenes.sceneOrderUp'),
        icon: <ArrowUp className="h-4 w-4" />,
        disabled: sceneIndex <= 0,
        onSelect: () => moveSceneOrder(-1),
      },
      {
        key: 'scene-down',
        label: t('scenes.sceneOrderDown'),
        icon: <ArrowDown className="h-4 w-4" />,
        disabled: sceneIndex < 0 || sceneIndex >= siblings.length - 1,
        onSelect: () => moveSceneOrder(1),
      },
      {
        key: 'move-scene',
        label: t('scenes.moveScene'),
        icon: <ArrowUp className="h-4 w-4 rotate-45" />,
        onSelect: () => openMoveScene(scene.id),
      },
      {
        key: 'active-scene',
        label: active ? t('scenes.hideFromAir') : t('scenes.showOnAir'),
        icon: <Monitor className="h-4 w-4" />,
        onSelect: () => void showActive(active ? null : scene.id),
      },
      { key: 'separator-scene-delete', separator: true },
      {
        key: 'delete-scene',
        label: t('scenes.deleteScene'),
        icon: <Trash2 className="h-4 w-4" />,
        onSelect: () => setDeleteSceneId(scene.id),
      },
    ];
  };

  const renameSceneTarget = renameSceneId
    ? (list.scenes.find((scene) => scene.id === renameSceneId) ?? null)
    : null;
  const deleteSceneTarget = deleteSceneId
    ? (list.scenes.find((scene) => scene.id === deleteSceneId) ?? null)
    : null;
  const menuItems = menu ? itemsFor(menu.node) : [];

  const sceneDialogs = (
    <>
      <NameDialog
        open={renameSceneTarget !== null}
        onOpenChange={(next) => {
          if (!next) setRenameSceneId(null);
        }}
        title={t('scenes.renameScene')}
        label={t('scenes.sceneName')}
        initialValue={renameSceneTarget?.name ?? ''}
        submitLabel={t('common.save')}
        maxLength={SCENE_LIMITS.nameChars}
        onSubmit={async (name) => {
          if (!renameSceneTarget) return;
          await renameScene(renameSceneTarget.id, name);
        }}
      />
      <ConfirmDialog
        open={deleteSceneTarget !== null}
        onOpenChange={(next) => {
          if (!next) setDeleteSceneId(null);
        }}
        title={t('scenes.deleteNamedTitle', {
          name: deleteSceneTarget?.name ?? '',
        })}
        description={t('scenes.deleteDesc')}
        confirmLabel={t('common.delete')}
        testId="delete-scene-dialog"
        onConfirm={async () => {
          if (!deleteSceneTarget) return;
          await deleteScene(deleteSceneTarget.id);
        }}
      />
    </>
  );

  return {
    openNodeMenu: (node: GmRunSceneNode, anchor: GmRunSceneMenuAnchor) => {
      if (readOnly) return;
      setMenu({ node, anchor });
    },
    onCreateChapter: openCreateChapter,
    menu:
      menu && menuItems.length > 0 ? (
        <SceneTreeMenu
          anchor={menu.anchor}
          items={menuItems}
          onClose={() => setMenu(null)}
        />
      ) : null,
    dialogs: (
      <>
        {dialogs}
        {sceneDialogs}
      </>
    ),
  };
}
