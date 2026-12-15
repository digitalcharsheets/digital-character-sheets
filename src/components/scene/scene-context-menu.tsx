'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';

import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronRight,
  Copy,
  Maximize2,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';

import type { SceneSelection } from '@/components/scene/scene-editor-types';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import {
  primitiveIdsOf,
  type ScenePrimitiveRole,
  type SceneRecord,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: SCENE CONTEXT MENU ────────────────────────────────────────
 * Контекстное меню редактора сцены: ПКМ по объекту/пустому месту, `⋯` у
 * выделения, ContextMenu/Shift+F10 и долгий тап. Меню — не замена правой
 * панели: оно предлагает быстрые действия существующими операциями, а
 * «Все свойства…» переводит фокус в инспектор.
 *
 * Реализация намеренно без новой зависимости (@radix-ui/react-context-menu):
 * она остаётся внутри overlay, поэтому участвует в его фокус-ловушке, и
 * использует кнопки кита. Клавиатура: стрелки, Home/End, Enter/Space, Tab
 * внутри меню, Escape/влево — назад из подменю, Escape в корне — закрыть.
 */

export type SceneContextMenuTarget = 'empty' | 'selection';

type MenuView = 'main' | 'role' | 'opacity' | 'hp' | 'initiative';

type MenuEntry =
  | {
      kind: 'action';
      id: string;
      label: string;
      icon?: typeof Copy;
      checked?: boolean;
      role?: 'menuitem' | 'menuitemcheckbox' | 'menuitemradio';
      disabled?: boolean;
      keepOpen?: boolean;
      restoreFocus?: boolean;
      submenu?: MenuView;
      submenuValue?: string;
      onSelect: () => void;
    }
  | { kind: 'separator'; id: string };

export interface SceneContextMenuHandlers {
  onChange: (scene: SceneRecord) => void;
  onDuplicate?: () => void;
  onDeleteSelection?: () => void;
  onMoveLayer?: (direction: 'forward' | 'backward') => void;
  onApplyRole?: (role: ScenePrimitiveRole) => void;
  onOpenPanel?: (
    tab: 'properties' | 'scene' | 'initiative',
    focusSelector?: string,
  ) => void;
  onClearSelection?: () => void;
  onFitView?: () => void;
  onEditGeometry?: () => void;
  onEditLabel?: () => void;
}

export interface SceneContextMenuProps extends SceneContextMenuHandlers {
  scene: SceneRecord;
  selection: SceneSelection;
  target: SceneContextMenuTarget;
  position: { x: number; y: number };
  onClose: () => void;
}

const EDGE_MARGIN = 8;
const MENU_MAX_HEIGHT = 480;

/** Ближайший элемент, который меню не должно считать «внешним» кликом. */
const MENU_TRIGGER_SELECTOR = '[data-scene-context-menu-trigger]';

export function SceneContextMenu({
  scene,
  selection,
  target,
  position,
  onClose,
  ...handlers
}: SceneContextMenuProps) {
  const { t } = useTranslation();
  const menuRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [view, setView] = useState<MenuView>('main');
  const [coords, setCoords] = useState(position);
  const [viewLabel, setViewLabel] = useState<string | null>(null);

  const tokenIds = useMemo(() => {
    if (target !== 'selection') return [];
    return selection?.kind === 'token'
      ? [selection.id]
      : selection?.kind === 'mixed'
        ? selection.tokenIds
        : [];
  }, [selection, target]);
  const primitiveIds = useMemo(
    () => (target === 'selection' ? primitiveIdsOf(selection) : []),
    [selection, target],
  );
  const singleToken =
    tokenIds.length === 1
      ? (scene.tokens.find((token) => token.id === tokenIds[0]) ?? null)
      : null;
  const singlePrimitive =
    primitiveIds.length === 1
      ? (scene.primitives.find(
          (primitive) => primitive.id === primitiveIds[0],
        ) ?? null)
      : null;
  const focusFirst = useCallback(() => {
    const first = menuRef.current?.querySelector<HTMLButtonElement>(
      '[role^="menuitem"]:not([disabled])',
    );
    first?.focus();
  }, []);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
  }, []);

  useEffect(() => {
    focusFirst();
  }, [focusFirst, view]);

  useLayoutEffect(() => {
    const element = menuRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const next = {
      x: Math.max(
        EDGE_MARGIN,
        Math.min(position.x, window.innerWidth - rect.width - EDGE_MARGIN),
      ),
      y: Math.max(
        EDGE_MARGIN,
        Math.min(position.y, window.innerHeight - rect.height - EDGE_MARGIN),
      ),
    };
    setCoords((current) =>
      current.x === next.x && current.y === next.y ? current : next,
    );
  }, [position, view]);

  const close = useCallback(
    (restoreFocus: boolean) => {
      if (restoreFocus) {
        const previous = previousFocusRef.current;
        if (previous?.isConnected) previous.focus();
      }
      onClose();
    },
    [onClose],
  );

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const node = event.target as Node | null;
      if (node && menuRef.current?.contains(node)) return;
      if (node instanceof Element && node.closest(MENU_TRIGGER_SELECTOR)) {
        return;
      }
      close(false);
    };
    const onResize = () => close(false);
    const onScroll = (event: Event) => {
      const node = event.target as Node | null;
      if (node && menuRef.current?.contains(node)) return;
      close(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [close]);

  const runAction = (
    entry: Extract<MenuEntry, { kind: 'action' }>,
    closeAfter = true,
  ) => {
    entry.onSelect();
    if (closeAfter && !entry.keepOpen) {
      close(entry.restoreFocus !== false);
    }
  };

  const openSubmenu = (entry: Extract<MenuEntry, { kind: 'action' }>) => {
    if (!entry.submenu || entry.disabled) return;
    setViewLabel(entry.label);
    setView(entry.submenu);
  };

  const entries = useMemo<MenuEntry[]>(() => {
    if (view === 'main') {
      if (target === 'empty') {
        const items: MenuEntry[] = [];
        if (handlers.onClearSelection && selection) {
          items.push({
            kind: 'action',
            id: 'deselect',
            label: t('scenes.deselect'),
            icon: X,
            onSelect: handlers.onClearSelection,
          });
        }
        if (handlers.onFitView) {
          items.push({
            kind: 'action',
            id: 'fit',
            label: t('scenes.zoomFit'),
            icon: Maximize2,
            onSelect: handlers.onFitView,
          });
        }
        if (items.length > 0) items.push({ kind: 'separator', id: 'sep-1' });
        if (handlers.onOpenPanel) {
          items.push({
            kind: 'action',
            id: 'scene-properties',
            label: t('scenes.sceneProperties'),
            icon: Settings2,
            restoreFocus: false,
            onSelect: () => handlers.onOpenPanel?.('scene', '#scene-name'),
          });
        }
        return items;
      }

      return buildSelectionEntries();
    }

    if (view === 'role') return buildRoleEntries();
    if (view === 'opacity') return buildOpacityEntries();
    if (view === 'hp') return buildHpEntries();
    return buildInitiativeEntries();

    // ─── Меню выделения ───────────────────────────────────────────────────
    function buildSelectionEntries(): MenuEntry[] {
      const items: MenuEntry[] = [];
      if (handlers.onDuplicate) {
        items.push({
          kind: 'action',
          id: 'duplicate',
          label: t('scenes.duplicate'),
          icon: Copy,
          onSelect: handlers.onDuplicate,
        });
      }
      if (handlers.onDeleteSelection) {
        items.push({
          kind: 'action',
          id: 'delete',
          label: t('scenes.deleteSelection'),
          icon: Trash2,
          onSelect: handlers.onDeleteSelection,
        });
      }
      if (primitiveIds.length > 0 && handlers.onMoveLayer) {
        items.push({
          kind: 'action',
          id: 'layer-forward',
          label: t('scenes.layerForward'),
          icon: ArrowUp,
          onSelect: () => handlers.onMoveLayer?.('forward'),
        });
        items.push({
          kind: 'action',
          id: 'layer-backward',
          label: t('scenes.layerBackward'),
          icon: ArrowDown,
          onSelect: () => handlers.onMoveLayer?.('backward'),
        });
      }
      if (items.length > 0) items.push({ kind: 'separator', id: 'sep-1' });

      // Элементные действия добавляются в следующих пунктах плана.
      if (singleToken) {
        // видимость/showHp/HP/инициатива — этап 2
      }
      if (singlePrimitive) {
        // геометрия/роль/opacity/dash — этап 2
      }
      if (handlers.onOpenPanel) {
        items.push({
          kind: 'action',
          id: 'properties',
          label: t('scenes.openProperties'),
          icon: Settings2,
          restoreFocus: false,
          onSelect: () => {
            const focus =
              singleToken !== null
                ? '#token-label'
                : singlePrimitive !== null
                  ? '#primitive-opacity'
                  : undefined;
            handlers.onOpenPanel?.('properties', focus);
          },
        });
      }
      return items;
    }

    // ─── Подменю (заполняются этапом 2) ──────────────────────────────────
    function buildRoleEntries(): MenuEntry[] {
      return [];
    }

    function buildOpacityEntries(): MenuEntry[] {
      return [];
    }

    function buildHpEntries(): MenuEntry[] {
      return [];
    }

    function buildInitiativeEntries(): MenuEntry[] {
      return [];
    }
  }, [
    handlers,
    primitiveIds,
    selection,
    singlePrimitive,
    singleToken,
    target,
    t,
    view,
  ]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role^="menuitem"]:not([disabled])',
      ) ?? [],
    );
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (view !== 'main') {
        setView('main');
        setViewLabel(null);
        return;
      }
      close(true);
      return;
    }
    if (event.key === 'ArrowLeft' && view !== 'main') {
      event.preventDefault();
      setView('main');
      setViewLabel(null);
      return;
    }
    if (event.key === 'ArrowRight') {
      const focused = document.activeElement as HTMLElement | null;
      const id = focused?.getAttribute('data-menu-id');
      const entry = entries.find(
        (item) => item.kind === 'action' && item.id === id,
      );
      if (entry?.kind === 'action' && entry.submenu) {
        event.preventDefault();
        openSubmenu(entry);
      }
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      if (items.length === 0) return;
      const current = items.indexOf(
        document.activeElement as HTMLButtonElement,
      );
      const next = event.shiftKey
        ? current <= 0
          ? items.length - 1
          : current - 1
        : (current + 1) % items.length;
      items[next]?.focus();
      return;
    }
    if (
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      if (items.length === 0) return;
      event.preventDefault();
      const current = items.indexOf(
        document.activeElement as HTMLButtonElement,
      );
      let next = current;
      if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = items.length - 1;
      else if (event.key === 'ArrowDown')
        next = current < 0 ? 0 : (current + 1) % items.length;
      else next = current <= 0 ? items.length - 1 : current - 1;
      items[next]?.focus();
    }
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={t('scenes.actionsMenu')}
      data-scene-context-menu
      data-testid="scene-context-menu"
      className="bg-popover text-popover-foreground fixed z-[60] flex w-[248px] flex-col overflow-y-auto rounded-md border p-1 shadow-lg outline-none"
      style={{
        left: coords.x,
        top: coords.y,
        maxHeight: MENU_MAX_HEIGHT,
      }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {view !== 'main' ? (
        <>
          {viewLabel ? (
            <div className="text-muted-foreground px-2 py-1 text-[11px] font-semibold">
              {viewLabel}
            </div>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            role="menuitem"
            data-menu-id="back"
            data-testid="scene-context-menu-back"
            className="w-full justify-start gap-2 font-normal"
            onClick={() => {
              setView('main');
              setViewLabel(null);
            }}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {t('common.back')}
          </Button>
          {entries.length > 0 ? (
            <div role="separator" className="bg-border -mx-1 my-1 h-px" />
          ) : null}
        </>
      ) : null}

      {entries.map((entry) => {
        if (entry.kind === 'separator') {
          return (
            <div
              key={entry.id}
              role="separator"
              className="bg-border -mx-1 my-1 h-px"
            />
          );
        }
        const Icon = entry.icon;
        return (
          <Button
            key={entry.id}
            type="button"
            variant="ghost"
            size="sm"
            role={entry.role ?? 'menuitem'}
            aria-checked={
              entry.role === 'menuitemcheckbox' ||
              entry.role === 'menuitemradio'
                ? entry.checked === true
                : undefined
            }
            aria-haspopup={entry.submenu ? 'menu' : undefined}
            disabled={entry.disabled}
            data-menu-id={entry.id}
            data-testid={`scene-context-menu-${entry.id}`}
            className={cn(
              'w-full justify-start gap-2 font-normal',
              entry.checked && 'font-medium',
            )}
            onClick={() => {
              if (entry.submenu) openSubmenu(entry);
              else runAction(entry);
            }}
          >
            {Icon ? (
              <Icon className="text-muted-foreground h-4 w-4" aria-hidden />
            ) : null}
            <span className="min-w-0 flex-1 truncate text-left">
              {entry.label}
            </span>
            {entry.submenuValue ? (
              <span className="text-muted-foreground text-xs">
                {entry.submenuValue}
              </span>
            ) : null}
            {entry.checked ? (
              <Check className="text-primary h-4 w-4" aria-hidden />
            ) : null}
            {entry.submenu ? (
              <ChevronRight
                className="text-muted-foreground h-4 w-4"
                aria-hidden
              />
            ) : null}
          </Button>
        );
      })}
      {entries.length === 0 ? (
        <p className="text-muted-foreground px-2 py-1.5 text-xs">
          {t('scenes.noSelection')}
        </p>
      ) : null}
    </div>
  );
}
