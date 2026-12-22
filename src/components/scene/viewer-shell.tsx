'use client';

import { useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { Maximize2, Minus, Plus, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';

import { useViewerDialog } from './use-viewer-dialog';

const VIEWER_SHELL = '#15171d'; // ui-kit: allow — фон read-only просмотра, вне палитры темы

/**
 * ─── LANDMARK: VIEWER SHELL ───────────────────────────────────────────────
 * Общий каркас полноэкранных просмотров: тёмный шелл, шапка с заголовком,
 * действиями и крестиком, область карты, футер и жизненный цикл диалога
 * (`useViewerDialog`: Esc, focus trap, блокировка прокрутки, возврат фокуса).
 * Сцена, локация мастера и локация игрока отличаются только содержимым
 * шапки/футера и картой — каркас и стиль у них один (замечание владельца 12).
 *
 * Разметка и классы повторяют прежние `SceneViewer`/`LocationViewer`
 * пиксель-в-пиксель: шапка `min-h-14` с теми же отступами, тело `p-4 md:p-6`,
 * футер `h-14`. `rootData` прокидывает наблюдаемые атрибуты (`data-fit`,
 * `data-occlusion-mode`), на которые опираются тесты и сценарии.
 */
export function ViewerShell({
  testId,
  ariaLabel,
  closeTestId,
  closeLabel,
  onClose,
  skipWhenSceneViewer = false,
  title,
  actions,
  footer,
  rootData,
  children,
}: {
  testId: string;
  ariaLabel: string;
  closeTestId: string;
  closeLabel: string;
  onClose: () => void;
  skipWhenSceneViewer?: boolean;
  title: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  rootData?: Record<string, string | undefined>;
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useViewerDialog({
    rootRef,
    initialFocusRef: closeRef,
    onClose,
    skipWhenSceneViewer,
  });
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      className="fixed inset-0 z-50 flex flex-col"
      data-testid={testId}
      style={{ backgroundColor: VIEWER_SHELL }}
      {...rootData}
    >
      <header className="flex min-h-14 flex-none items-center gap-3 border-b border-white/10 px-4 py-2 text-white">
        {title}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {actions}
          <Button
            ref={closeRef}
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={closeLabel}
            onClick={onClose}
            className="text-white hover:bg-white/15 hover:text-white"
            data-testid={closeTestId}
          >
            <X className="h-5 w-5" aria-hidden />
          </Button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 items-center justify-center p-4 md:p-6">
        {children}
      </div>
      {footer ? (
        <footer className="flex h-14 flex-none items-center justify-center gap-3 border-t border-white/10 px-3 text-white">
          {footer}
        </footer>
      ) : null}
    </div>,
    document.body,
  );
}

/**
 * Общие кнопки зума просмотра: `− 100% +` и «Вписать». Один компонент на
 * сцену/локацию, чтобы подписи, размеры и поведение не разъезжались.
 */
export function ViewerZoomControls({
  zoom,
  onZoomIn,
  onZoomOut,
  onFit,
}: {
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div className="flex items-center overflow-hidden rounded-lg border border-white/15 bg-white/5">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-white hover:bg-white/15 hover:text-white"
          aria-label={t('scenes.zoomOut')}
          onClick={onZoomOut}
        >
          <Minus className="h-4 w-4" aria-hidden />
        </Button>
        <span className="min-w-14 text-center text-xs font-semibold tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-white hover:bg-white/15 hover:text-white"
          aria-label={t('scenes.zoomIn')}
          onClick={onZoomIn}
        >
          <Plus className="h-4 w-4" aria-hidden />
        </Button>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-white hover:bg-white/15 hover:text-white"
        onClick={onFit}
      >
        <Maximize2 className="mr-1.5 h-4 w-4" aria-hidden />
        {t('scenes.zoomFit')}
      </Button>
    </>
  );
}
