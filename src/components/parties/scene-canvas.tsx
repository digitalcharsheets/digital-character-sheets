'use client';

import { useCallback, useRef, useState } from 'react';

import { SCENE_CELL_PX } from '@/components/parties/scene-palette';
import { SceneSvg } from '@/components/parties/scene-svg';
import { Input } from '@/components/ui/input';
import { useTranslation } from '@/context/language-context';
import {
  addPrimitive,
  addToken,
  clampScenePoint,
  makeLabel,
  makeShape,
  makeToken,
  movePrimitiveInGrid,
  moveToken,
  primitiveAtPoint,
  rectPoints,
  snapCell,
  tokenAtPoint,
  updateLabelText,
  type ShapeKind,
} from '@/lib/parties/scene-edit';
import type {
  SceneLabelPrimitive,
  ScenePoint,
  SceneRecord,
} from '@/lib/parties/scene-types';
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
 * бы мимо курсора. Текст SVG не перехватывает указатель (см. `SceneSvg`),
 * поэтому подписи не выделяются при перетаскивании.
 *
 * Двойной клик по метке открывает инлайн-поле поверх карты; Enter/blur
 * фиксируют текст, Escape отменяет.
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

type DragState =
  | { kind: 'token'; preview: SceneRecord; tokenId: string }
  | {
      kind: 'move';
      preview: SceneRecord;
      primitiveId: string;
      start: ScenePoint;
    }
  | { kind: 'draw'; preview: SceneRecord; start: ScenePoint };

interface LabelEditing {
  id: string;
  text: string;
  left: number;
  top: number;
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
  const [labelEditing, setLabelEditing] = useState<LabelEditing | null>(null);

  const pointFromEvent = useCallback(
    (event: React.PointerEvent | React.MouseEvent): ScenePoint | null => {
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

  const clientFromCell = useCallback(
    (point: ScenePoint): { left: number; top: number } => {
      const element = containerRef.current;
      if (!element) return { left: 0, top: 0 };
      const rect = element.getBoundingClientRect();
      const width = scene.grid.cols * SCENE_CELL_PX;
      const height = scene.grid.rows * SCENE_CELL_PX;
      const scale = Math.min(rect.width / width, rect.height / height);
      if (!Number.isFinite(scale) || scale <= 0) {
        return { left: 0, top: 0 };
      }
      const offsetX = (rect.width - width * scale) / 2;
      const offsetY = (rect.height - height * scale) / 2;
      return {
        left: offsetX + point.x * SCENE_CELL_PX * scale,
        top: offsetY + point.y * SCENE_CELL_PX * scale,
      };
    },
    [scene.grid.cols, scene.grid.rows],
  );

  const commitLabelEditing = useCallback(
    (value?: string) => {
      if (!labelEditing) return;
      const text = (value ?? labelEditing.text).trim();
      const current = previewScene ?? scene;
      setLabelEditing(null);
      if (text.length === 0) return;
      onChange(updateLabelText(current, labelEditing.id, text));
    },
    [labelEditing, onChange, previewScene, scene],
  );

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (readOnly) return;
    // Клик по инлайн-полю не должен выбирать/двигать карту под ним.
    if ((event.target as HTMLElement).closest('[data-label-editor]')) return;
    const point = pointFromEvent(event);
    if (!point) return;
    const snapped = clampScenePoint(point, scene.grid);

    if (tool === 'select') {
      const token = tokenAtPoint(scene, point);
      if (token) {
        onSelect({ kind: 'token', id: token.id });
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({ kind: 'token', preview: scene, tokenId: token.id });
        setPreviewScene(scene);
        return;
      }
      const primitive = primitiveAtPoint(scene, point, 0.2);
      if (primitive) {
        onSelect({ kind: 'primitive', id: primitive.id });
        if (primitive.type !== 'label') {
          event.currentTarget.setPointerCapture(event.pointerId);
          setDrag({
            kind: 'move',
            preview: scene,
            primitiveId: primitive.id,
            start: snapped,
          });
          setPreviewScene(scene);
        }
        return;
      }
      onSelect(null);
      return;
    }

    if (SHAPE_TOOLS.has(tool)) {
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ kind: 'draw', preview: scene, start: snapped });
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

    if (drag.kind === 'token') {
      // Привязка до moveToken: превью и финальная позиция совпадают.
      setPreviewScene(
        moveToken(drag.preview, drag.tokenId, {
          x: snapCell(point.x),
          y: snapCell(point.y),
        }),
      );
      return;
    }

    if (drag.kind === 'move') {
      const target = clampScenePoint(point, scene.grid);
      setPreviewScene(
        movePrimitiveInGrid(
          drag.preview,
          drag.primitiveId,
          target.x - drag.start.x,
          target.y - drag.start.y,
        ),
      );
      return;
    }

    const points = rectPoints(drag.start, point, scene.grid);
    if (!points) {
      setPreviewScene(drag.preview);
      return;
    }
    const shape = makeShape(tool as ShapeKind, points);
    setPreviewScene(addPrimitive(drag.preview, shape));
  };

  const finishDrag = () => {
    if (!drag) return;
    const next = previewScene;
    setDrag(null);
    setPreviewScene(null);
    if (next && next !== drag.preview) onChange(next);
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (readOnly) return;
    const point = pointFromEvent(event);
    if (!point) return;
    const primitive = primitiveAtPoint(scene, point, 0.2);
    if (!primitive || primitive.type !== 'label') return;
    const label: SceneLabelPrimitive = primitive;
    onSelect({ kind: 'primitive', id: label.id });
    setLabelEditing({
      id: label.id,
      text: label.text,
      ...clientFromCell({ x: label.x, y: label.y }),
    });
  };

  const rendered = previewScene ?? scene;
  const selectedPrimitiveId =
    selection?.kind === 'primitive' ? selection.id : null;

  return (
    <div
      ref={containerRef}
      data-testid="scene-canvas"
      role="application"
      aria-label={t('scenes.sceneSection')}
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
      onDoubleClick={handleDoubleClick}
    >
      <SceneSvg scene={rendered} selectedPrimitiveId={selectedPrimitiveId} />
      {labelEditing ? (
        <div
          data-label-editor
          className="absolute z-10 w-44 -translate-x-1/2 -translate-y-1/2"
          style={{ left: labelEditing.left, top: labelEditing.top }}
        >
          <Input
            autoFocus
            value={labelEditing.text}
            maxLength={80}
            className="bg-background h-8"
            onPointerDown={(event) => event.stopPropagation()}
            onChange={(event) =>
              setLabelEditing((current) =>
                current ? { ...current, text: event.target.value } : current,
              )
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitLabelEditing();
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                setLabelEditing(null);
              }
            }}
            onBlur={() => commitLabelEditing()}
          />
        </div>
      ) : null}
      {readOnly ? null : (
        <p className="text-muted-foreground bg-card/80 pointer-events-none absolute bottom-2 left-2 rounded px-2 py-1 text-[11px]">
          {t('scenes.canvasHint')}
        </p>
      )}
    </div>
  );
}
