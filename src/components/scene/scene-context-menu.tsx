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

import { ArrowLeft, Check, ChevronRight } from 'lucide-react';

import {
  buildSceneMenuEntries,
  type MenuEntry,
  type MenuView,
  type SceneContextMenuHandlers,
  type SceneContextMenuTarget,
} from '@/components/scene/scene-context-menu-model';
import type { SceneSelection } from '@/components/scene/scene-editor-types';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import type { SceneRecord } from '@/lib/scene';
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

export type {
  SceneContextMenuHandlers,
  SceneContextMenuTarget,
} from '@/components/scene/scene-context-menu-model';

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

  const singleToken =
    target === 'selection' && selection?.kind === 'token'
      ? (scene.tokens.find((token) => token.id === selection.id) ?? null)
      : null;
  const viewTitle =
    view === 'role'
      ? t('scenes.roleLabel')
      : view === 'opacity'
        ? t('scenes.opacity')
        : view === 'hp'
          ? singleToken?.manualVitals
            ? `${t('scenes.vitalsLabel')} · ${singleToken.manualVitals.current}/${singleToken.manualVitals.max}`
            : t('scenes.vitalsLabel')
          : view === 'initiative'
            ? t('scenes.initiative')
            : view === 'arc'
              ? t('scenes.arcFlags')
              : null;
  const openSubmenu = (entry: Extract<MenuEntry, { kind: 'action' }>) => {
    if (!entry.submenu || entry.disabled) return;
    setView(entry.submenu);
  };

  const entries = useMemo(
    () =>
      buildSceneMenuEntries({
        view,
        target,
        scene,
        selection,
        handlers,
        t,
      }),
    [handlers, scene, selection, t, target, view],
  );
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

  // Меню, открытое долгим тапом, может потерять фокус после touchend
  // (браузер фокусирует канвас). Escape и навигация должны работать и тогда,
  // когда фокус вне меню; иначе глобальные горячие клавиши редактора молча
  // игнорируют нажатие из-за guard'а открытого меню.
  useEffect(() => {
    const onWindowKeyDown = (event: KeyboardEvent) => {
      const element = menuRef.current;
      if (!element || event.defaultPrevented) return;
      const target = event.target as Node | null;
      if (target && element.contains(target)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (view !== 'main') {
          setView('main');
          return;
        }
        close(true);
        return;
      }
      if (
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp' ||
        event.key === 'Home' ||
        event.key === 'End' ||
        event.key === 'Tab'
      ) {
        const items = element.querySelectorAll<HTMLButtonElement>(
          '[role^="menuitem"]:not([disabled])',
        );
        if (items.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        items[0]?.focus();
      }
    };
    window.addEventListener('keydown', onWindowKeyDown, true);
    return () => window.removeEventListener('keydown', onWindowKeyDown, true);
  }, [close, view]);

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
        return;
      }
      close(true);
      return;
    }
    if (event.key === 'ArrowLeft' && view !== 'main') {
      event.preventDefault();
      setView('main');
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
          {viewTitle ? (
            <div className="text-muted-foreground text-11px px-2 py-1 font-semibold">
              {viewTitle}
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
            onClick={() => setView('main')}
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
              <Check
                className="text-primary-soft-foreground h-4 w-4"
                aria-hidden
              />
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
