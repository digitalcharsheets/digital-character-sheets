'use client';

import { useCallback, useRef, useState } from 'react';

import { SCENE_CELL_PX } from '@/components/parties/scene-palette';
import { SceneSvg } from '@/components/parties/scene-svg';
import { useTranslation } from '@/context/language-context';
import {
  addPrimitive,
  addToken,
  clampScenePoint,
  makeLabel,
  makeShape,
  makeToken,
  moveToken,
  rectPoints,
  snapCell,
  tokenAtPoint,
  type ShapeKind,
} from '@/lib/parties/scene-edit';
import type { ScenePoint, SceneRecord } from '@/lib/parties/scene-types';
import { cn } from '@/lib/utils';

import type { SceneSelection, SceneTool } from './scene-editor-types';

/**
 * ─── LANDMARK: SCENE CANVAS ───────────────────────────────────────────────
 * Канвас редактора: та же векторная карта, что на экране игроков, плюс
 * указатель. Превью протяжки и перетаскивания живёт локально, а `onChange`
 * вызывается один раз по завершении жеста — иначе undo-стек получал бы по
 * кадру на каждое движение мыши.
 *
 * Координаты считаются с учётом `preserveAspectRatio: meet`: карта
 * вписывается в контейнер с полями, и без поправки на letterbox токен прыгал
 * бы мимо курсора.
 */

const SHAPE_TOOLS = new Set<SceneTool>([
  'floor',
  'wall',
  'door',
  'water',
  'hazard',
]);

interface SceneCanvasProps {
  scene: SceneRecord;
  tool: SceneTool;
  selection: SceneSelection;
  readOnly?: boolean;
  onChange: (scene: SceneRecord) => void;
  onSelect: (selection: SceneSelection) => void;
}

interface DragState {
  /** Сцена на момент начала жеста: с ней сравнивается результат. */
  preview: SceneRecord;
  /** Начало протяжки для инструментов-фигур. */
  start: ScenePoint;
}

export function SceneCanvas({
  scene,
  tool,
  selection,
  readOnly = false,
  onChange,
  onSelect,
}: SceneCanvasProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [previewScene, setPreviewScene] = useState<SceneRecord | null>(null);

  const pointFromEvent = useCallback(
    (event: React.PointerEvent): ScenePoint | null => {
      const element = containerRef.current;
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      const width = scene.grid.cols * SCENE_CELL_PX;
      const height = scene.grid.rows * SCENE_CELL_PX;
      const scale = Math.min(rect.width / width, rect.height / height);
      if (!Number.isFinite(scale) || scale <= 0) return null;
      const offsetX = (rect.width - width * scale) / 2;
      const offsetY = (rect.height - height * scale) / 2;
      return {
        x: (event.clientX - rect.left - offsetX) / scale / SCENE_CELL_PX,
        y: (event.clientY - rect.top - offsetY) / scale / SCENE_CELL_PX,
      };
    },
    [scene.grid.cols, scene.grid.rows],
  );

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (readOnly) return;
    const point = pointFromEvent(event);
    if (!point) return;
    const snapped = clampScenePoint(point, scene.grid);

    if (tool === 'select') {
      const token = tokenAtPoint(scene, point);
      if (token) {
        onSelect({ kind: 'token', id: token.id });
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({ preview: scene, start: { x: token.x, y: token.y } });
        setPreviewScene(scene);
      } else {
        onSelect(null);
      }
      return;
    }

    if (SHAPE_TOOLS.has(tool)) {
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ preview: scene, start: snapped });
      setPreviewScene(scene);
      return;
    }

    if (tool === 'label') {
      const primitive = makeLabel(scene.grid, snapped, t('scenes.toolLabel'));
      const next = addPrimitive(scene, primitive);
      onSelect({ kind: 'primitive', id: primitive.id });
      onChange(next);
      return;
    }

    if (tool === 'token') {
      const token = makeToken(scene.grid, snapped, {
        kind: 'enemy',
        label: t('scenes.toolToken'),
      });
      const next = addToken(scene, token);
      onSelect({ kind: 'token', id: token.id });
      onChange(next);
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const point = pointFromEvent(event);
    if (!point) return;

    if (tool === 'select') {
      const tokenId = selection?.kind === 'token' ? selection.id : null;
      if (!tokenId) return;
      // Привязка до moveToken: превью и финальная позиция совпадают.
      setPreviewScene(
        moveToken(drag.preview, tokenId, {
          x: snapCell(point.x),
          y: snapCell(point.y),
        }),
      );
      return;
    }

    if (SHAPE_TOOLS.has(tool)) {
      const points = rectPoints(drag.start, point, scene.grid);
      if (!points) {
        setPreviewScene(drag.preview);
        return;
      }
      const shape = makeShape(tool as ShapeKind, points);
      setPreviewScene(addPrimitive(drag.preview, shape));
    }
  };

  const finishDrag = () => {
    if (!drag) return;
    const next = previewScene;
    setDrag(null);
    setPreviewScene(null);
    if (next && next !== drag.preview) onChange(next);
  };

  const rendered = previewScene ?? scene;

  return (
    <div
      ref={containerRef}
      data-testid="scene-canvas"
      className={cn(
        'relative touch-none overflow-hidden rounded-lg',
        readOnly && 'pointer-events-none',
      )}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onPointerLeave={(event) => {
        if (event.buttons === 0) finishDrag();
      }}
    >
      <SceneSvg scene={rendered} />
      {readOnly ? null : (
        <p className="text-muted-foreground bg-card/80 pointer-events-none absolute bottom-2 left-2 rounded px-2 py-1 text-[11px]">
          {t('scenes.canvasHint')}
        </p>
      )}
    </div>
  );
}
