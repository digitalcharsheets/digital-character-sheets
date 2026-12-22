'use client';

import { useEffect } from 'react';

import { X } from 'lucide-react';

import {
  SCENE_ROLES,
  type SceneTool,
} from '@/components/scene/scene-editor-types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useTranslation } from '@/context/language-context';
import {
  updateShapeGeometry,
  updateShapeRole,
  type SceneGrid,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE CANVAS OVERLAYS ─────────────────────────────────────
 * Небольшие слои поверх канваса: inline-редакторы метки и геометрии фигуры и
 * нижняя подсказка с кнопкой «Готово» для полигона/линии. Вынесены из
 * `scene-canvas`, чтобы канвас не превышал бюджет строк и не смешивал
 * указатель с разметкой полей.
 */

export const KIND_LABELS_CANVAS = {
  rect: 'scenes.toolRect',
  ellipse: 'scenes.toolEllipse',
  polygon: 'scenes.toolPolygon',
  polyline: 'scenes.toolLine',
} as const;

export const ROLE_LABELS_CANVAS = {
  floor: 'scenes.roleFloor',
  wall: 'scenes.roleWall',
  door: 'scenes.roleDoor',
  water: 'scenes.roleWater',
  hazard: 'scenes.roleHazard',
  decor: 'scenes.roleDecor',
} as const;

export interface LabelEditing {
  id: string;
  text: string;
  left: number;
  top: number;
}

export interface ShapeEditing {
  id: string;
  left: number;
  top: number;
}

/** Inline-поле текста метки: Enter/Blur сохраняют, Escape отменяет. */
export function SceneLabelEditor({
  editing,
  onTextChange,
  onCommit,
  onCancel,
}: {
  editing: LabelEditing;
  onTextChange: (text: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      data-label-editor
      className="absolute z-10 w-44 -translate-x-1/2 -translate-y-1/2"
      style={{ left: editing.left, top: editing.top }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <Input
        autoFocus
        value={editing.text}
        maxLength={80}
        aria-label={t('scenes.toolLabel')}
        className="bg-background h-8"
        onChange={(event) => onTextChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            onCommit();
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            onCancel();
          }
        }}
        onBlur={onCommit}
      />
    </div>
  );
}

/** Мини-панель rect/ellipse: X/Y/W/H или CX/CY/RX/RY и роль. */
export function SceneShapeEditor({
  editing,
  target,
  scene,
  onChange,
  onClose,
}: {
  editing: ShapeEditing;
  target: ScenePrimitive;
  scene: SceneRecord;
  onChange: (next: SceneRecord) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  if (target.kind !== 'rect' && target.kind !== 'ellipse') return null;

  const fields =
    target.kind === 'rect'
      ? ([
          ['x', target.x],
          ['y', target.y],
          ['w', target.w],
          ['h', target.h],
        ] as const)
      : ([
          ['cx', target.cx],
          ['cy', target.cy],
          ['rx', target.rx],
          ['ry', target.ry],
        ] as const);

  return (
    <div
      data-shape-editor
      data-testid="scene-shape-editor"
      className="border-border bg-background absolute z-20 w-60 rounded-lg border p-2 shadow-lg"
      style={{ left: editing.left, top: editing.top }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold select-none">
          {t(KIND_LABELS_CANVAS[target.kind])}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('common.close')}
          data-testid="scene-shape-editor-close"
          onClick={onClose}
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {fields.map(([field, value]) => (
          <label key={field} className="text-11px space-y-0.5">
            <span className="text-muted-foreground select-none">
              {t(`scenes.geometry.${field}`)}
            </span>
            <Input
              type="number"
              step={0.5}
              min={0}
              value={value}
              className="h-8"
              onChange={(event) =>
                onChange(
                  updateShapeGeometry(scene, target.id, {
                    [field]: Number(event.target.value),
                  }),
                )
              }
            />
          </label>
        ))}
      </div>
      <div className="mt-1.5 space-y-0.5">
        <span className="text-muted-foreground text-11px select-none">
          {t('scenes.roleLabel')}
        </span>
        <Select
          value={target.role}
          onValueChange={(value) => {
            if (value === target.role) return;
            onChange(
              updateShapeRole(scene, target.id, value as ScenePrimitiveRole),
            );
          }}
        >
          <SelectTrigger
            className="h-8 select-none"
            aria-label={t('scenes.roleLabel')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SCENE_ROLES.map((role) => (
              <SelectItem key={role} value={role}>
                {t(ROLE_LABELS_CANVAS[role])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <p className="text-muted-foreground text-10px mt-1 select-none">
        {t('scenes.onMapHint')}
      </p>
    </div>
  );
}

/**
 * Нижняя подсказка канваса. При активном полигоне/линии показывает явную
 * кнопку «Готово» (D11); Enter/двойной клик/замыкание продолжают работать.
 * Для выбранной ручки вершины (`vertexHint`) строка показывает её название и
 * доступные клавиши — общая подсказка живёт во второй строке тулбара.
 */
export function SceneCanvasHint({
  readOnly,
  grid,
  polygonActive,
  tool,
  minPointsReached,
  onDone,
  vertexHint,
}: {
  readOnly: boolean;
  grid: SceneGrid;
  polygonActive: boolean;
  tool: SceneTool;
  minPointsReached: boolean;
  onDone?: () => void;
  vertexHint?: string | null;
}) {
  const { t } = useTranslation();
  if (readOnly) return null;
  return (
    <div className="pointer-events-none absolute inset-x-2 bottom-2 z-10 flex items-end justify-between gap-2">
      <p
        data-testid="scene-canvas-hint"
        className="text-muted-foreground bg-card/85 text-11px max-w-[min(560px,calc(100%-7rem))] rounded px-2 py-1"
      >
        {vertexHint ??
          (polygonActive
            ? tool === 'curve'
              ? t('scenes.curveHint')
              : t('scenes.polygonHint')
            : tool === 'marquee'
              ? t('scenes.marqueeHint')
              : tool === 'knife'
                ? t('scenes.knifeHint')
                : t('scenes.canvasHint', {
                    size: grid.size,
                    unit:
                      grid.unit === 'ft'
                        ? t('scenes.unitFt')
                        : t('scenes.unitM'),
                  }))}
      </p>
      {polygonActive && onDone ? (
        <Button
          type="button"
          size="sm"
          className="pointer-events-auto shadow"
          data-testid="scene-polygon-done"
          aria-label={
            tool === 'polygon'
              ? t('scenes.finishPolygon')
              : tool === 'curve'
                ? t('scenes.polygonDone')
                : t('scenes.finishLine')
          }
          disabled={!minPointsReached}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => onDone()}
        >
          {t('scenes.polygonDone')}
        </Button>
      ) : null}
    </div>
  );
}
