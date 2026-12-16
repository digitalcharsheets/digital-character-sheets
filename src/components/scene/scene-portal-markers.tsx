'use client';

import { DoorOpen } from 'lucide-react';

import { useTranslation } from '@/context/language-context';
import type { ScenePortal } from '@/lib/scene';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: SCENE PORTAL MARKERS ───────────────────────────────────────
 * Переходы поверх карты: отдельный объект, не токен и не примитив. Рисуются
 * в редакторе (только как ориентир, `pointer-events-none`) и в GM-RUN, где
 * маркер — кнопка ручного перехода. В `SceneViewer`, на ТВ и у игроков
 * порталов нет: display/player payload их не содержит, а просмотрщик получает
 * канвас в `readOnly`.
 *
 * Маркер живёт в том же трансформируемом слое, что и карта, поэтому
 * масштабируется и панорамируется вместе с ней; координата — точка в клетках.
 */
export function ScenePortalMarkers({
  portals,
  targetNames,
  positionOf,
  interactive = false,
  onActivate,
}: {
  portals: ScenePortal[] | undefined;
  /** id сцены → название: подпись маркера, если у перехода нет своей. */
  targetNames: Readonly<Record<string, string>>;
  /**
   * Точка в координатах контейнера карты (с учётом вписывания, зума и
   * панорамы): маркеры живут поверх карты, а не внутри SVG-слоя, поэтому
   * подпись не обрезается о край и не плывёт при масштабе.
   */
  positionOf: (portal: ScenePortal) => { left: number; top: number };
  /** run-режим: маркер становится кнопкой перехода. */
  interactive?: boolean;
  onActivate?: (portal: ScenePortal) => void;
}) {
  const { t } = useTranslation();
  if (!portals || portals.length === 0) return null;

  return (
    <>
      {portals.map((portal) => {
        const targetName = targetNames[portal.targetSceneId];
        const label =
          portal.label?.trim() || targetName || t('scenes.portalUnnamed');
        const aria = t('scenes.portalGoTo', { name: label });
        const position = positionOf(portal);
        const content = (
          <>
            <DoorOpen className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="max-w-[10rem] truncate">{label}</span>
          </>
        );

        if (interactive) {
          return (
            <button
              key={portal.id}
              type="button"
              data-testid="scene-portal-marker"
              data-portal-id={portal.id}
              data-target-scene-id={portal.targetSceneId}
              aria-label={aria}
              title={aria}
              style={position}
              className={cn(
                'border-primary bg-primary-soft text-primary-soft-foreground focus-visible:ring-ring pointer-events-auto absolute flex min-h-8 -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold shadow transition-colors hover:brightness-105 focus-visible:ring-2 focus-visible:outline-none',
                'md:min-h-9',
              )}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                onActivate?.(portal);
              }}
            >
              {content}
            </button>
          );
        }

        return (
          <div
            key={portal.id}
            data-testid="scene-portal-marker"
            data-portal-id={portal.id}
            data-target-scene-id={portal.targetSceneId}
            style={position}
            className="border-primary bg-primary-soft text-primary-soft-foreground pointer-events-none absolute z-10 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold shadow"
          >
            {content}
          </div>
        );
      })}
    </>
  );
}
