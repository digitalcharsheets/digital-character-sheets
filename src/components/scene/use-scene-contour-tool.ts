'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import type { SceneTool } from '@/components/scene/scene-editor-types';
import {
  addPrimitive,
  makePath,
  makePolygon,
  makePolyline,
  SCENE_LIMITS,
  type ScenePoint,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneSelection,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE CONTOUR TOOL ─────────────────────────────────────────
 * Инструменты из опорных точек: полигон, линия и кривая. Полигон/линия
 * замыкаются кликом по первой точке (у полигона), Enter, двойной клик или
 * «Готово»; кривая — теми же способами, а её замкнутость задаёт переключатель
 * второй строки тулбара. Вынесено из `scene-canvas`, чтобы канвас не превышал
 * бюджет строк, а клавиатура контура (Enter/Escape/Backspace) жила рядом с
 * точками.
 */

export type ContourTool = 'polygon' | 'line' | 'curve';

export function isContourTool(tool: SceneTool): tool is ContourTool {
  return tool === 'polygon' || tool === 'line' || tool === 'curve';
}

/** Минимум точек для контура: замкнутой кривой и полигону нужно три. */
export function contourMinPoints(tool: ContourTool, closed: boolean): number {
  return tool === 'polygon' || (tool === 'curve' && closed) ? 3 : 2;
}

export interface SceneContourTool {
  points: ScenePoint[];
  hoverPoint: ScenePoint | null;
  /** Контур начат: есть хотя бы одна точка (для `data-polygon-active`). */
  active: boolean;
  minPointsReached: boolean;
  /** Превью фигуры с точкой под курсором; `null` — контур не активен. */
  preview: ScenePrimitive | null;
  addPoint: (snapped: ScenePoint) => void;
  setHoverPoint: (point: ScenePoint | null) => void;
  finish: () => void;
  reset: () => void;
}

export function useSceneContourTool({
  tool,
  scene,
  role,
  curveClosed,
  onChange,
  onSelect,
}: {
  tool: SceneTool;
  scene: SceneRecord;
  role: ScenePrimitiveRole;
  /** Замкнутость новой кривой из второй строки тулбара. */
  curveClosed: boolean;
  onChange: (scene: SceneRecord) => void;
  onSelect: (selection: SceneSelection) => void;
}): SceneContourTool {
  const [points, setPoints] = useState<ScenePoint[]>([]);
  const [hoverPoint, setHoverPoint] = useState<ScenePoint | null>(null);
  const activeTool = isContourTool(tool);

  // Смена инструмента прерывает начатый контур: иначе точки полигона
  // превращались бы в линию или кривую при завершении.
  useEffect(() => {
    setPoints([]);
    setHoverPoint(null);
  }, [tool]);

  const reset = useCallback(() => {
    setPoints([]);
    setHoverPoint(null);
  }, []);

  const finish = useCallback(() => {
    if (!isContourTool(tool)) return;
    const minPoints = contourMinPoints(tool, curveClosed);
    const limited = points.slice(0, SCENE_LIMITS.pointsPerPrimitive);
    // Сервер принимает полигон от трёх точек, линию и открытую кривую от
    // двух; клиент не должен создавать заведомо несохраняемую фигуру.
    if (limited.length < minPoints) return;
    if (scene.primitives.length >= SCENE_LIMITS.primitivesPerScene) return;
    const primitive =
      tool === 'polygon'
        ? makePolygon(limited, role)
        : tool === 'line'
          ? makePolyline(limited, role)
          : makePath(scene.grid, limited, { role, closed: curveClosed });
    setPoints([]);
    setHoverPoint(null);
    onSelect({ kind: 'primitive', ids: [primitive.id] });
    onChange(addPrimitive(scene, primitive));
  }, [curveClosed, onChange, onSelect, points, role, scene, tool]);

  const addPoint = useCallback(
    (snapped: ScenePoint) => {
      if (!isContourTool(tool)) return;
      // Полигон и замкнутая кривая завершаются кликом по первой точке. Для
      // открытой кривой и линии такой жест просто добавляет точку.
      const closesOnFirst =
        tool === 'polygon' || (tool === 'curve' && curveClosed);
      const first = points[0];
      if (
        closesOnFirst &&
        points.length >= 3 &&
        first &&
        Math.hypot(snapped.x - first.x, snapped.y - first.y) <= 0.5
      ) {
        finish();
        return;
      }
      setPoints((current) => {
        if (current.length >= SCENE_LIMITS.pointsPerPrimitive) return current;
        const last = current[current.length - 1];
        if (last && last.x === snapped.x && last.y === snapped.y)
          return current;
        return [...current, snapped];
      });
      setHoverPoint(snapped);
    },
    [curveClosed, finish, points, tool],
  );

  // Enter/Backspace/Escape не должны забирать точки, пока фокус в поле
  // инспектора; Escape контура гасим до глобального выхода из редактора.
  const active = activeTool && points.length > 0;
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.closest('input, textarea, select, [contenteditable="true"]') ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        finish();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        reset();
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        setPoints((current) => current.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [active, finish, reset]);

  const preview = useMemo(() => {
    if (!activeTool || points.length === 0) return null;
    const all = hoverPoint ? [...points, hoverPoint] : points;
    if (tool === 'polygon') return makePolygon(all, role);
    if (tool === 'line') return makePolyline(all, role);
    return makePath(scene.grid, all, { role, closed: curveClosed });
  }, [activeTool, curveClosed, hoverPoint, points, role, scene.grid, tool]);

  return {
    points,
    hoverPoint,
    active,
    minPointsReached:
      activeTool && points.length >= contourMinPoints(tool, curveClosed),
    preview,
    addPoint,
    setHoverPoint,
    finish,
    reset,
  };
}
