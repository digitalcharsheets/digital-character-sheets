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
  isClosedPrimitive,
  resolveWallMode,
  SCENE_CELL_PX,
  SCENE_LIMITS,
  surfaceStyle,
  updateWallMode,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneShapePrimitive,
  type SceneTokenKind,
  type SceneWallMode,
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

type StrokeWidthPrimitive = SceneShapePrimitive;

/**
 * Показывать ли поле толщины: ровно там, где `width` реально меняет
 * отрисовку, — у фигуры есть видимая обводка. Источник правды один:
 * `surfaceStyle` из ядра, который рисует и flat, и диораму.
 *
 *  - `polyline` и открытая `arc` — линия, обводка есть всегда;
 *  - замкнутые `rect`/`ellipse`/`polygon`/`arc`/`path` — обводка только у
 *    `wall`/`door`, у пунктира (роль `hazard`/`door` или `dash: true`) и у
 *    `path` с открытым контуром; чистая заливка `width` игнорирует;
 *  - метка толщины не хранит.
 *
 * Прятать неактивное поле надёжнее, чем показывать «мёртвый» контрол: при
 * смене роли на стену/дверь или включении пунктира поле появляется, а
 * сохранённое значение остаётся в модели.
 */
export function editableStrokeWidth(
  primitive: ScenePrimitive,
): primitive is StrokeWidthPrimitive {
  if (primitive.kind === 'label') return false;
  if (resolveWallMode(primitive) === 'area') return false;
  return surfaceStyle(primitive).strokeWidth !== undefined;
}

/**
 * Значение поля толщины в клетках: у явного `width` — он сам, у двери без
 * `width` — роль-дефолт 0.2, у остальных — 0.24. Берём из того же
 * `surfaceStyle`, что и рендер, чтобы инспектор не показывал 0.24 там, где
 * дверь фактически рисуется 0.2.
 */
export function visibleStrokeWidth(primitive: StrokeWidthPrimitive): number {
  const strokeWidth = surfaceStyle(primitive).strokeWidth;
  return strokeWidth === undefined ? 0.24 : strokeWidth / SCENE_CELL_PX;
}

/**
 * Поле толщины обводки/стены (0.1…2, шаг 0.05). Одно для polyline, дуг,
 * `path` и замкнутых фигур v11: инспектор показывает его только при
 * `editableStrokeWidth`, а значение уходит в `updatePolylineWidth`.
 */
export function StrokeWidthField({
  id = 'primitive-stroke',
  value,
  disabled,
  onChange,
}: {
  id?: string;
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{t('scenes.strokeWidth')}</Label>
      <Input
        id={id}
        type="number"
        min={SCENE_LIMITS.strokeWidthMin}
        max={SCENE_LIMITS.strokeWidthMax}
        step={0.05}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

/** Счётчик вершин для инспектора: `null` — у фигуры его не показываем. */
const WALL_MODE_LABELS: Record<
  SceneWallMode,
  'scenes.wallModeLine' | 'scenes.wallModeArea'
> = {
  line: 'scenes.wallModeLine',
  area: 'scenes.wallModeArea',
};

/**
 * Сегментированный выбор режима замкнутой стены. `mode === null` — в
 * выделении есть стены обоих режимов: ни одна кнопка не нажата, показана
 * подсказка mixed-state.
 */
export function WallModeField({
  mode,
  readOnly,
  onChange,
}: {
  mode: SceneWallMode | null;
  readOnly: boolean;
  onChange: (mode: SceneWallMode) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1" data-testid="scene-wall-mode">
      <Label>{t('scenes.wallMode')}</Label>
      <div
        role="group"
        aria-label={t('scenes.wallMode')}
        className="flex flex-wrap gap-1"
      >
        {(['line', 'area'] as const).map((item) => (
          <Button
            key={item}
            type="button"
            size="sm"
            variant={mode === item ? 'default' : 'outline'}
            aria-pressed={mode === item}
            disabled={readOnly}
            data-testid={`scene-wall-mode-${item}`}
            onClick={() => onChange(item)}
          >
            {t(WALL_MODE_LABELS[item])}
          </Button>
        ))}
      </div>
      {mode === null ? (
        <p
          className="text-muted-foreground text-xs"
          data-testid="scene-wall-mode-mixed"
        >
          {t('scenes.wallModeMixed')}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Блок режима для текущего выделения: сам находит замкнутые стены, считает
 * mixed-state и применяет смену через core-op. Пустое выделение/стены без
 * замкнутых фигур не рисует ничего.
 */
export function SceneWallModeField({
  scene,
  primitives,
  readOnly,
  onChange,
}: {
  scene: SceneRecord;
  primitives: readonly ScenePrimitive[];
  readOnly: boolean;
  onChange: (scene: SceneRecord) => void;
}) {
  const targets = primitives.filter(
    (primitive) =>
      primitive.kind !== 'label' &&
      primitive.role === 'wall' &&
      isClosedPrimitive(primitive),
  );
  if (targets.length === 0) return null;
  const modes = new Set(
    targets.map((primitive) => resolveWallMode(primitive) ?? 'area'),
  );
  const mode = modes.size === 1 ? ([...modes][0] as SceneWallMode) : null;
  return (
    <WallModeField
      mode={mode}
      readOnly={readOnly}
      onChange={(next) =>
        onChange(
          updateWallMode(
            scene,
            targets.map((primitive) => primitive.id),
            next,
          ),
        )
      }
    />
  );
}

/** Есть ли в выделении замкнутая line-стена (Boolean её не использует). */
export function selectionHasLineWall(
  primitives: readonly ScenePrimitive[],
): boolean {
  return primitives.some(
    (primitive) =>
      primitive.kind !== 'label' &&
      primitive.role === 'wall' &&
      isClosedPrimitive(primitive) &&
      resolveWallMode(primitive) === 'line',
  );
}

/** Ключ подсказки Boolean: отдельная причина, если выбрана line-стена. */
export function selectionBooleanHint(
  primitives: readonly ScenePrimitive[],
): 'scenes.booleanLineWallHint' | 'scenes.booleanHint' {
  return selectionHasLineWall(primitives)
    ? 'scenes.booleanLineWallHint'
    : 'scenes.booleanHint';
}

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
