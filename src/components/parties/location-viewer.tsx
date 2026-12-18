'use client';

import { useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';

import { Map as MapIcon, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import type { PartyLocationRecord } from '@/lib/parties/shared';
import type { SceneSummaryView } from '@/lib/scene';

import { LocationMap } from './location-map';
import { useLocationPortals } from './use-location-portals';

const VIEWER_SHELL = '#15171d'; // ui-kit: allow — фон read-only просмотра, вне палитры темы

/**
 * ─── LANDMARK: LOCATION VIEWER ────────────────────────────────────────────
 * Полноэкранный read-only просмотр локации по клику на её картинку: та же
 * композитная GM-карта, что в обзоре (зум/панорама, токены и скрытые), но без
 * списков и инструментов. Статус эфира показан один раз — индикатором в
 * шапке; активная плитка отличается только кольцом и `aria-current`.
 * Переходы локации показываются только для чтения:
 * стрелки и подписи без ручек перетаскивания. Панораму можно тянуть с любого
 * места карты, включая плитку сцены; короткий клик по ней по-прежнему открывает
 * SceneViewer поверх. Esc/крестик закрывают только верхний слой, а «Открыть
 * обзор» уводит в редактор локации. Блокировка прокрутки, focus trap и возврат
 * фокуса на карточку — как у SceneViewer.
 *
 * Сцена поверх локации ведёт Esc/Tab сама: пока её портал есть в DOM, этот
 * слой не обрабатывает клавиши, иначе закрылся бы вместе с ней или перетянул
 * фокус из-под неё.
 */
export function LocationViewer({
  partyId,
  location,
  scenes,
  activeSceneId,
  onOpenScene,
  onOpenOverview,
  onClose,
}: {
  partyId: string;
  location: PartyLocationRecord;
  /** Все сцены стола: по ним собирается карта и подписи плиток. */
  scenes: readonly SceneSummaryView[];
  activeSceneId: string | null;
  onOpenScene?: (sceneId: string) => void;
  onOpenOverview: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const previousFocus = useRef<Element | null>(null);
  const onCloseRef = useRef(onClose);

  // Сцены именно этой локации и их порталы: у `SceneSummaryView` есть `rev`,
  // поэтому `useLocationPortals` перезагружает стрелки после правок в обзоре
  // или редакторе. Ошибка загрузки не мешает карте — стрелок просто не будет.
  const locationScenes = useMemo(() => {
    const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
    return location.scenes
      .map((placement) => sceneById.get(placement.sceneId))
      .filter((scene): scene is SceneSummaryView => scene !== undefined);
  }, [location.scenes, scenes]);
  const { portalsByScene } = useLocationPortals({
    partyId,
    scenes: locationScenes,
  });

  // Обработчик клавиш ставится один раз на открытие: смена колбэка родителем
  // (например, при открытии сцены поверх) не должна перезапускать эффект и
  // забирать фокус у верхнего слоя.
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    previousFocus.current = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      // Сцена поверх локации сама обрабатывает Esc и держит фокус.
      if (document.querySelector('[data-testid="scene-viewer"]')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !rootRef.current) return;
      const items = Array.from(
        rootRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
      if (items.length === 0) return;
      const current = document.activeElement;
      const index = items.indexOf(current as HTMLElement);
      if (event.shiftKey && (index <= 0 || current === rootRef.current)) {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (
        !event.shiftKey &&
        (index === -1 || index === items.length - 1)
      ) {
        event.preventDefault();
        items[0].focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      const target = previousFocus.current;
      // Карточка под просмотром могла исчезнуть (переход в обзор) — тогда
      // фокус не возвращаем; сцена поверх уже вернула его своей плитке.
      if (target instanceof HTMLElement && target.isConnected) target.focus();
    };
  }, []);

  if (typeof document === 'undefined') return null;
  const ratio = location.cols / location.rows;
  const activeScene = activeSceneId
    ? (scenes.find((scene) => scene.id === activeSceneId) ?? null)
    : null;
  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={t('scenes.locationViewerTitle', { name: location.name })}
      className="fixed inset-0 z-50 flex flex-col"
      data-testid="location-viewer"
      style={{ backgroundColor: VIEWER_SHELL }}
    >
      <header className="flex min-h-14 flex-none items-center gap-3 border-b border-white/10 px-4 py-2 text-white">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <p
              className="truncate text-sm font-semibold"
              data-testid="location-viewer-title"
            >
              {location.name}
            </p>
            {/* Статус эфира в read-only просмотре — один, в шапке; на плитке
                и в списках его нет, активную сцену выдаёт кольцо. */}
            <span
              data-testid="location-viewer-on-tv"
              className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border border-white/20 bg-white/5 px-2.5 py-0.5 text-[11px] font-medium text-white"
            >
              <span
                aria-hidden
                className={
                  activeScene
                    ? 'bg-success h-2 w-2 shrink-0 rounded-full'
                    : 'h-2 w-2 shrink-0 rounded-full border border-white/40'
                }
              />
              <span className="truncate">
                {activeScene
                  ? t('scenes.onAirNamed', { name: activeScene.name })
                  : t('scenes.notOnAir')}
              </span>
            </span>
          </div>
          {/* На узком экране подсказка переносится, а не обрезается: она
              объясняет, что клик по сцене открывает её, а Esc закрывает. */}
          <p
            className="text-[11px] leading-tight text-white/55"
            data-testid="location-viewer-meta"
          >
            {t('scenes.locationMeta', {
              scenes: location.scenes.length,
              cols: location.cols,
              rows: location.rows,
            })}{' '}
            · {t('scenes.locationViewerHint')}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenOverview}
            className="border-white/20 bg-white/5 text-white hover:bg-white/15 hover:text-white"
            data-testid="location-viewer-overview"
          >
            <MapIcon className="mr-1.5 h-4 w-4" aria-hidden />
            {t('scenes.locationViewerOverview')}
          </Button>
          <Button
            ref={closeRef}
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('scenes.locationViewerClose')}
            onClick={onClose}
            className="text-white hover:bg-white/15 hover:text-white"
            data-testid="location-viewer-close"
          >
            <X className="h-5 w-5" aria-hidden />
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 items-center justify-center p-4 md:p-6">
        {/* Карта вписана в экран по ширине и высоте: высота = ширина / ratio,
            поэтому предел ширины считается от оставшейся высоты после шапки
            и отступов (8rem = h-14 + p-6 сверху/снизу + запас). */}
        <div
          className="relative w-full"
          style={{
            maxWidth: `min(100%, calc((100vh - 8rem) * ${ratio}))`,
          }}
        >
          <LocationMap
            partyId={partyId}
            location={location}
            scenes={scenes}
            activeSceneId={activeSceneId}
            interactive
            layout={false}
            portalsByScene={portalsByScene}
            panAnywhere
            onSelect={(sceneId) => onOpenScene?.(sceneId)}
            className="border-white/15 shadow-2xl"
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}
