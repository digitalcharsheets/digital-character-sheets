'use client';

import { ArrowDown, ArrowUp } from 'lucide-react';

import type { SceneRosterEntry } from '@/components/scene/scene-roster';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTranslation } from '@/context/language-context';
import {
  clampSceneToGrid,
  countPrimitivePoints,
  SCENE_LIMITS,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneShapePrimitive,
  type SceneTokenKind,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE INSPECTOR ────────────────────────────────────────────
 * Правая панель редактора: свойства сцены и выбранного объекта. Сетка
 * проверяется клэмпом (`clampSceneToGrid`), чтобы уменьшение не оставило
 * токены и фигуры за краем; сервер повторит проверку и ответит 400, если
 * клиент всё же пришлёт невалидную сцену.
 *
 * Для фигур роль поверхности и геометрия редактируются раздельно: у
 * прямоугольника/эллипса — числовые поля, у полигона/линии — вершины (пока
 * только счётчик; drag вершин — этап инструментов). Слои — порядком в массиве.
 */

export function rosterOptions(
  entries: SceneRosterEntry[],
  kind: SceneTokenKind,
): SceneRosterEntry[] {
  return entries.filter(
    (entry) =>
      entry.available &&
      entry.kind === (kind === 'pc' ? 'pc' : 'npc') &&
      entry.characterName,
  );
}

export function fieldsetKey(memberId: string, characterId: string): string {
  return `${memberId}:${characterId}`;
}

/**
 * Листы PC, уже занятые другим PC-токеном этой сцены. Текущий токен не
 * считается занятым: его собственная привязка остаётся допустимой.
 */
export function occupiedPcSheetIds(
  scene: SceneRecord,
  tokenId: string,
): Set<string> {
  return new Set(
    scene.tokens
      .filter(
        (token) =>
          token.kind === 'pc' &&
          token.id !== tokenId &&
          token.characterId !== undefined,
      )
      .map((token) => token.characterId as string),
  );
}

/**
 * Варианты привязки токена к листу: у PC листы, уже занятые другим
 * PC-токеном сцены, скрыты; NPC и враги не ограничены.
 */
export function linkableRosterOptions(
  roster: SceneRosterEntry[],
  kind: SceneTokenKind,
  scene: SceneRecord,
  tokenId: string,
): SceneRosterEntry[] {
  const options = rosterOptions(roster, kind);
  if (kind !== 'pc') return options;
  const occupied = occupiedPcSheetIds(scene, tokenId);
  return options.filter((entry) => !occupied.has(entry.characterId));
}

export const ROLE_LABELS: Record<
  ScenePrimitiveRole,
  | 'scenes.roleFloor'
  | 'scenes.roleWall'
  | 'scenes.roleDoor'
  | 'scenes.roleWater'
  | 'scenes.roleHazard'
  | 'scenes.roleDecor'
> = {
  floor: 'scenes.roleFloor',
  wall: 'scenes.roleWall',
  door: 'scenes.roleDoor',
  water: 'scenes.roleWater',
  hazard: 'scenes.roleHazard',
  decor: 'scenes.roleDecor',
};

export function OpacityField({
  id,
  value,
  disabled,
  onChange,
}: {
  id: string;
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{t('scenes.opacity')}</Label>
      <Input
        id={id}
        type="number"
        min={SCENE_LIMITS.opacityMin}
        max={SCENE_LIMITS.opacityMax}
        step={0.05}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

export function GeometryGrid({
  items,
  disabled,
  onChange,
}: {
  items: Array<{ key: string; label: string; value: number }>;
  disabled: boolean;
  onChange: (key: string, value: number) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {items.map((item) => (
        <div key={item.key} className="space-y-1">
          <Label htmlFor={`geometry-${item.key}`}>{item.label}</Label>
          <Input
            id={`geometry-${item.key}`}
            type="number"
            step={0.5}
            value={item.value}
            disabled={disabled}
            onChange={(event) => onChange(item.key, Number(event.target.value))}
          />
        </div>
      ))}
    </div>
  );
}

export const KIND_LABELS = {
  rect: 'scenes.toolRect',
  ellipse: 'scenes.toolEllipse',
  polygon: 'scenes.toolPolygon',
  polyline: 'scenes.toolLine',
  arc: 'scenes.kindArc',
  path: 'scenes.toolCurve',
  label: 'scenes.toolLabel',
} as const;

type StrokeWidthPrimitive = Extract<
  SceneShapePrimitive,
  { kind: 'arc' } | { kind: 'path' } | { kind: 'polyline' }
>;

/**
 * Показывать ли поле толщины обводки: у полилинии — всегда; у `arc` — только
 * у открытой дуги (закрытой толщина запрещена моделью); у v7 `path` — когда
 * обводка видима: есть открытый контур или роль рисует контур только
 * обводкой (стена/дверь). Заливка ширину игнорирует, и поле ей не нужно.
 */
export function editableStrokeWidth(
  primitive: ScenePrimitive,
): primitive is StrokeWidthPrimitive {
  if (primitive.kind === 'polyline') return true;
  if (primitive.kind === 'arc') return !primitive.closed;
  if (primitive.kind === 'path') {
    return (
      primitive.role === 'wall' ||
      primitive.role === 'door' ||
      primitive.contours.some((contour) => !contour.closed)
    );
  }
  return false;
}

/** Счётчик вершин для инспектора: `null` — у фигуры его не показываем. */
export function shapePointCount(primitive: ScenePrimitive): number | null {
  if (primitive.kind === 'polygon' || primitive.kind === 'polyline') {
    return primitive.points.length;
  }
  if (primitive.kind === 'path') return countPrimitivePoints(primitive);
  return null;
}

/** Стрелки порядка слоёв выбранных фигур: одни на группу и на одну фигуру. */
export function LayerMoveButtons({
  readOnly,
  onForward,
  onBackward,
}: {
  readOnly: boolean;
  onForward: () => void;
  onBackward: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={readOnly}
        onClick={onForward}
      >
        <ArrowUp className="h-3.5 w-3.5" aria-hidden />
        {t('scenes.layerForward')}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={readOnly}
        onClick={onBackward}
      >
        <ArrowDown className="h-3.5 w-3.5" aria-hidden />
        {t('scenes.layerBackward')}
      </Button>
    </>
  );
}
