'use client';

import { useState } from 'react';

import { Copy, Group, Trash2, Ungroup } from 'lucide-react';

import {
  SCENE_ROLES,
  type SceneSelection,
} from '@/components/scene/scene-editor-types';
import {
  groupSelectionFlags,
  isMixedSelection,
  selectedGroupId,
} from '@/components/scene/scene-group-selection';
import type { SceneRosterEntry } from '@/components/scene/scene-roster';
import {
  expandSelectionToSelectedTokenGroups,
  selectedTokenGroup,
} from '@/components/scene/scene-token-group-selection';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useTranslation } from '@/context/language-context';
import {
  isClosedPrimitive,
  primitiveIdsOf,
  reorderPrimitive,
  SCENE_LIMITS,
  selectionCount,
  tokenIdsOf,
  updateLabelSize,
  updateLabelText,
  updatePolylineWidth,
  updateShapeDash,
  updateShapeDashSpacing,
  updateShapeGeometry,
  updateShapeLabel,
  updateShapeOpacity,
  updateShapeRole,
  type ScenePrimitiveRole,
  type SceneRecord,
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

import {
  BooleanPreview,
  isEmptyBooleanResult,
  useBooleanPreviewResults,
} from './boolean-preview';
import {
  editableStrokeWidth,
  GeometryGrid,
  KIND_LABELS,
  LayerMoveButtons,
  OpacityField,
  ROLE_LABELS,
  SceneWallModeField,
  selectionBooleanHint,
  shapePointCount,
  StrokeWidthField,
  visibleStrokeWidth,
} from './fields';
import { SceneTokenPropertiesPanel } from './token-panel';
import { SceneTransformPanel } from './transform-panel';

/**
 * ─── LANDMARK: SCENE PROPERTIES PANEL ────────────────────────────────────
 * Вкладка «Properties»: свойства выбранного токена/фигуры и группы. Сетка и
 * геометрия проверяются здесь, сервер повторит проверку перед записью.
 */
export function ScenePropertiesPanel({
  scene,
  partyId,
  selection,
  readOnly,
  roster,
  onSceneChange,
  onDeleteSelection,
  onBoolean,
  canBoolean,
  onDuplicate,
  onApplyRole,
  onMoveLayer,
  onGroupSelection,
  onUngroupSelection,
  onSelectionChange,
}: {
  scene: SceneRecord;
  partyId: string;
  selection: SceneSelection;
  readOnly: boolean;
  roster: SceneRosterEntry[];
  onSceneChange: (scene: SceneRecord) => void;
  onDeleteSelection: () => void;
  onBoolean: (kind: 'merge' | 'subtract', baseId?: string) => void;
  canBoolean: boolean;
  onDuplicate: () => void;
  onApplyRole: (role: ScenePrimitiveRole) => void;
  onMoveLayer: (direction: 'forward' | 'backward') => void;
  /** Группировка/разгруппировка выбранного (токены и фигуры). */
  onGroupSelection?: () => void;
  onUngroupSelection?: () => void;
  /** Смена выделения (например, «Выбрать группу»). */
  onSelectionChange?: (selection: SceneSelection) => void;
}) {
  const { t } = useTranslation();
  const selectedToken =
    selection?.kind === 'token'
      ? (scene.tokens.find((token) => token.id === selection.id) ?? null)
      : null;
  const selectedPrimitiveIds = new Set(primitiveIdsOf(selection));
  const selectedTokenIds = new Set(tokenIdsOf(selection));
  const selectedPrimitives = scene.primitives.filter((primitive) =>
    selectedPrimitiveIds.has(primitive.id),
  );
  const selectedTokens = scene.tokens.filter((token) =>
    selectedTokenIds.has(token.id),
  );
  const selectedPrimitive =
    selectedPrimitives.length === 1 ? selectedPrimitives[0] : null;
  const multipleSelected = selectionCount(selection) > 1;
  const booleanHint = selectionBooleanHint(selectedPrimitives);
  // Полный состав одной группы: подсказываем, как выбрать отдельный элемент.
  const groupId = selectedGroupId(scene, selection);
  const tokenGroup = selectedTokenGroup(scene, selection);
  const groupFlags = groupSelectionFlags(scene, selection);
  const mixedSelection = isMixedSelection(selection);
  const canSelectGroup = tokenGroup !== null && !tokenGroup.complete;
  const selectTokenGroup = () => {
    if (!onSelectionChange) return;
    onSelectionChange(expandSelectionToSelectedTokenGroups(scene, selection));
  };

  // База вычитания: выбор живёт в state и привязан к ключу сцены и набора
  // выбранных фигур. Смена выделения или сцены меняет ключ, поэтому база
  // сама возвращается к нижней выбранной без эффекта и лишнего рендера.
  const [baseChoice, setBaseChoice] = useState<{
    selectionKey: string;
    id: string;
  } | null>(null);
  const closedSelected = selectedPrimitives.filter(isClosedPrimitive);
  const closedIds = closedSelected.map((primitive) => primitive.id);
  // В ключе — все выбранные фигуры, включая линии/подписи: добавление
  // незамкнутой фигуры тоже меняет выделение и сбрасывает базу.
  const booleanSelectionKey = `${scene.id}:${selectedPrimitives
    .map((primitive) => primitive.id)
    .join(',')}`;
  const chosenBase =
    baseChoice?.selectionKey === booleanSelectionKey
      ? closedSelected.find((primitive) => primitive.id === baseChoice.id)
      : undefined;
  const basePrimitive = chosenBase ?? closedSelected[0] ?? null;
  const baseId = basePrimitive?.id ?? '';
  // Оба превью и проверка пустоты вычитания считаются один раз на изменение
  // входа (сцена, набор замкнутых фигур, база): раньше точный CSG запускался
  // до трёх раз за рендер панели. Ключ — строка id, потому что массивы
  // пересобираются на каждом рендере.
  const multiSelected = selectedPrimitives.length > 1;
  const booleanResults = useBooleanPreviewResults(
    scene,
    baseId,
    closedIds.join(','),
    multiSelected && canBoolean,
  );
  const subtractEmpty = booleanResults
    ? isEmptyBooleanResult(scene, booleanResults.subtract)
    : true;

  const characterHref =
    selectedToken?.characterId && selectedToken.memberId
      ? `/tables/${partyId}/character/${selectedToken.memberId}/${selectedToken.characterId}`
      : null;

  const geometryItems =
    selectedPrimitive?.kind === 'rect'
      ? (['x', 'y', 'w', 'h'] as const).map((field) => ({
          key: field,
          label: t(`scenes.geometry.${field}`),
          value: selectedPrimitive[field],
        }))
      : selectedPrimitive?.kind === 'ellipse'
        ? (['cx', 'cy', 'rx', 'ry'] as const).map((field) => ({
            key: field,
            label: t(`scenes.geometry.${field}`),
            value: selectedPrimitive[field],
          }))
        : null;
  // У v7 `path` нет единого `points`: считаем якоря через общий бюджет,
  // у полигона/линии — по вершинам.
  const pointsCount = selectedPrimitive
    ? shapePointCount(selectedPrimitive)
    : null;
  // Толщина показывается только там, где обводка видима, и в тех же
  // клетках, что рисует рендер (см. fields.tsx).
  const strokeWidth =
    selectedPrimitive && editableStrokeWidth(selectedPrimitive)
      ? visibleStrokeWidth(selectedPrimitive)
      : null;

  const reorder = (direction: 'forward' | 'backward') => {
    if (!selectedPrimitive) return;
    onSceneChange(reorderPrimitive(scene, selectedPrimitive.id, direction));
  };

  return (
    <section className="border-border bg-background rounded-lg border p-3">
      <h3 className="text-sm font-semibold">
        {selectedToken
          ? t('scenes.selectedToken')
          : multipleSelected
            ? t('scenes.multiSelection', {
                count: selectionCount(selection),
              })
            : selectedPrimitive
              ? t('scenes.selectedPrimitive')
              : t('scenes.noSelection')}
      </h3>

      <SceneTransformPanel
        scene={scene}
        selection={selection}
        readOnly={readOnly}
        onSceneChange={onSceneChange}
      />

      {selectedToken ? (
        <SceneTokenPropertiesPanel
          scene={scene}
          partyId={partyId}
          token={selectedToken}
          readOnly={readOnly}
          roster={roster}
          onDeleteSelection={onDeleteSelection}
          onSceneChange={onSceneChange}
          group={tokenGroup}
          onSelectGroup={onSelectionChange ? selectTokenGroup : undefined}
          onUngroup={onUngroupSelection}
        />
      ) : null}

      {multipleSelected ? (
        <div className="mt-2 space-y-3">
          <ul className="space-y-1 text-xs">
            {selectedPrimitives.map((primitive) => (
              <li
                key={primitive.id}
                className="text-muted-foreground flex items-center justify-between gap-2"
              >
                <span>{t(KIND_LABELS[primitive.kind])}</span>
                <span>
                  {primitive.kind === 'label'
                    ? primitive.text
                    : t(ROLE_LABELS[primitive.role])}
                </span>
              </li>
            ))}
            {selectedTokens.map((token) => (
              <li
                key={token.id}
                className="text-muted-foreground flex items-center justify-between gap-2"
              >
                <span>{t('scenes.toolToken')}</span>
                <span>{token.label}</span>
              </li>
            ))}
          </ul>

          {groupId !== null ? (
            <p
              className="text-muted-foreground text-xs"
              data-testid="scene-group-hint"
            >
              {t('scenes.groupHint')}
            </p>
          ) : null}

          {tokenGroup !== null ? (
            <p
              className="text-muted-foreground text-xs"
              data-testid="scene-token-group-hint"
            >
              {t('scenes.tokenGroupLabel', {
                count: tokenGroup.members.length,
              })}
            </p>
          ) : null}

          {mixedSelection ? (
            <p
              className="text-muted-foreground text-xs"
              data-testid="scene-group-mixed-hint"
            >
              {t('scenes.groupMixedHint')}
            </p>
          ) : null}

          {tokenIdsOf(selection).length > 0 &&
          (onGroupSelection ||
            onUngroupSelection ||
            (canSelectGroup && onSelectionChange)) ? (
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label={t('scenes.groupActions')}
              data-testid="scene-group-actions"
            >
              {onGroupSelection ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={readOnly || !groupFlags.canGroup}
                  data-testid="scene-group-apply"
                  onClick={onGroupSelection}
                >
                  <Group className="h-3.5 w-3.5" aria-hidden />
                  {t('scenes.group')}
                </Button>
              ) : null}
              {onUngroupSelection ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={readOnly || !groupFlags.canUngroup}
                  data-testid="scene-ungroup-apply"
                  onClick={onUngroupSelection}
                >
                  <Ungroup className="h-3.5 w-3.5" aria-hidden />
                  {t('scenes.ungroup')}
                </Button>
              ) : null}
              {canSelectGroup && onSelectionChange ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={readOnly}
                  data-testid="scene-select-group"
                  onClick={selectTokenGroup}
                >
                  {t('scenes.selectGroup')}
                </Button>
              ) : null}
            </div>
          ) : null}

          {selectedPrimitives.length > 0 ? (
            <>
              <div className="space-y-1">
                <Label>{t('scenes.roleLabel')}</Label>
                <div className="flex flex-wrap gap-1">
                  {SCENE_ROLES.map((role) => (
                    <Button
                      key={role}
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={readOnly}
                      onClick={() => onApplyRole(role)}
                    >
                      {t(ROLE_LABELS[role])}
                    </Button>
                  ))}
                </div>
              </div>
              <SceneWallModeField
                scene={scene}
                primitives={selectedPrimitives}
                readOnly={readOnly}
                onChange={onSceneChange}
              />
              <div className="flex flex-wrap gap-1.5">
                <LayerMoveButtons
                  readOnly={readOnly}
                  onForward={() => onMoveLayer('forward')}
                  onBackward={() => onMoveLayer('backward')}
                />
              </div>
            </>
          ) : null}

          {selectedPrimitives.length > 1 ? (
            canBoolean ? (
              <div className="space-y-2" data-testid="boolean-controls">
                <div className="space-y-1">
                  <Label>{t('scenes.booleanBase')}</Label>
                  <div
                    role="group"
                    aria-label={t('scenes.booleanBase')}
                    data-testid="boolean-base"
                    className="flex flex-wrap gap-1"
                  >
                    {closedSelected.map((primitive, index) => {
                      const isBase = primitive.id === baseId;
                      return (
                        <Button
                          key={primitive.id}
                          type="button"
                          size="sm"
                          variant={isBase ? 'default' : 'outline'}
                          aria-pressed={isBase}
                          disabled={readOnly}
                          data-testid="boolean-base-option"
                          data-base-id={primitive.id}
                          onClick={() =>
                            setBaseChoice({
                              selectionKey: booleanSelectionKey,
                              id: primitive.id,
                            })
                          }
                        >
                          {index + 1}. {t(KIND_LABELS[primitive.kind])} ·{' '}
                          {t(ROLE_LABELS[primitive.role])}
                        </Button>
                      );
                    })}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <BooleanPreview
                      scene={scene}
                      kind="merge"
                      baseId={baseId}
                      selectedIds={closedIds}
                      result={booleanResults?.merge}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="w-full"
                      disabled={readOnly}
                      data-testid="boolean-apply-merge"
                      onClick={() => onBoolean('merge', baseId)}
                    >
                      {t('scenes.merge')}
                    </Button>
                  </div>
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <BooleanPreview
                      scene={scene}
                      kind="subtract"
                      baseId={baseId}
                      selectedIds={closedIds}
                      result={booleanResults?.subtract}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="w-full"
                      disabled={readOnly || subtractEmpty}
                      data-testid="boolean-apply-subtract"
                      onClick={() => onBoolean('subtract', baseId)}
                    >
                      {t('scenes.subtract')}
                    </Button>
                  </div>
                </div>
                <p className="text-muted-foreground text-xs">
                  {t('scenes.booleanBaseHint')}
                </p>
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={readOnly || !canBoolean}
                  data-testid="boolean-apply-merge"
                  onClick={() => onBoolean('merge')}
                >
                  {t('scenes.merge')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={readOnly || !canBoolean}
                  data-testid="boolean-apply-subtract"
                  onClick={() => onBoolean('subtract')}
                >
                  {t('scenes.subtract')}
                </Button>
              </div>
            )
          ) : null}

          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={readOnly}
              onClick={onDuplicate}
            >
              <Copy className="h-3.5 w-3.5" aria-hidden />
              {t('scenes.duplicate')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={readOnly}
              onClick={onDeleteSelection}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
              {t('scenes.deleteSelection')}
            </Button>
          </div>
          {selectedPrimitives.length > 1 && !canBoolean ? (
            <p className="text-muted-foreground text-xs">{t(booleanHint)}</p>
          ) : null}
        </div>
      ) : null}

      {selectedPrimitive ? (
        <div className="mt-2 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label>{t('scenes.primitiveKind')}</Label>
            <Badge variant="secondary">
              {t(KIND_LABELS[selectedPrimitive.kind])}
            </Badge>
          </div>

          {selectedPrimitive.kind === 'label' ? (
            <div className="space-y-1">
              <Label htmlFor="primitive-text">
                {t('scenes.primitiveText')}
              </Label>
              <Input
                id="primitive-text"
                value={selectedPrimitive.text}
                maxLength={SCENE_LIMITS.labelChars}
                disabled={readOnly}
                onChange={(event) =>
                  onSceneChange(
                    updateLabelText(
                      scene,
                      selectedPrimitive.id,
                      event.target.value,
                    ),
                  )
                }
              />
              <Label htmlFor="label-size">{t('scenes.labelSize')}</Label>
              <Input
                id="label-size"
                type="number"
                min={0.5}
                max={3}
                step={0.25}
                value={selectedPrimitive.size ?? 1}
                disabled={readOnly}
                onChange={(event) =>
                  onSceneChange(
                    updateLabelSize(
                      scene,
                      selectedPrimitive.id,
                      Number(event.target.value),
                    ),
                  )
                }
              />
            </div>
          ) : (
            <>
              <div className="space-y-1">
                <Label>{t('scenes.primitiveRole')}</Label>
                <Select
                  value={selectedPrimitive.role}
                  disabled={readOnly}
                  onValueChange={(value) =>
                    onSceneChange(
                      updateShapeRole(
                        scene,
                        selectedPrimitive.id,
                        value as ScenePrimitiveRole,
                      ),
                    )
                  }
                >
                  <SelectTrigger aria-label={t('scenes.primitiveRole')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SCENE_ROLES.map((role) => (
                      <SelectItem key={role} value={role}>
                        {t(ROLE_LABELS[role])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <SceneWallModeField
                scene={scene}
                primitives={selectedPrimitives}
                readOnly={readOnly}
                onChange={onSceneChange}
              />

              <div className="space-y-1">
                <Label htmlFor="primitive-label">
                  {t('scenes.primitiveLabel')}
                </Label>
                <Input
                  id="primitive-label"
                  value={selectedPrimitive.label ?? ''}
                  maxLength={SCENE_LIMITS.labelChars}
                  disabled={readOnly}
                  onChange={(event) =>
                    onSceneChange(
                      updateShapeLabel(
                        scene,
                        selectedPrimitive.id,
                        event.target.value,
                      ),
                    )
                  }
                />
              </div>

              {geometryItems ? (
                <GeometryGrid
                  items={geometryItems}
                  disabled={readOnly}
                  onChange={(key, value) =>
                    onSceneChange(
                      updateShapeGeometry(scene, selectedPrimitive.id, {
                        [key]: value,
                      }),
                    )
                  }
                />
              ) : null}

              {pointsCount !== null ? (
                <p className="text-muted-foreground text-xs">
                  {t('scenes.pointsCount', { count: pointsCount })}
                </p>
              ) : null}

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="primitive-dash">{t('scenes.dashed')}</Label>
                  <Switch
                    id="primitive-dash"
                    checked={selectedPrimitive.dash === true}
                    disabled={readOnly}
                    onCheckedChange={(checked) =>
                      onSceneChange(
                        updateShapeDash(scene, selectedPrimitive.id, checked),
                      )
                    }
                  />
                </div>
                {selectedPrimitive.dash ? (
                  <>
                    <Label htmlFor="primitive-dash-spacing">
                      {t('scenes.dashSpacing')}
                    </Label>
                    <Input
                      id="primitive-dash-spacing"
                      type="number"
                      min={1}
                      max={10}
                      step={0.5}
                      value={selectedPrimitive.dashSpacing ?? 2}
                      disabled={readOnly}
                      onChange={(event) =>
                        onSceneChange(
                          updateShapeDashSpacing(
                            scene,
                            selectedPrimitive.id,
                            Number(event.target.value),
                          ),
                        )
                      }
                    />
                  </>
                ) : null}
              </div>
              {strokeWidth !== null ? (
                <StrokeWidthField
                  value={strokeWidth}
                  disabled={readOnly}
                  onChange={(value) =>
                    onSceneChange(
                      updatePolylineWidth(scene, selectedPrimitive.id, value),
                    )
                  }
                />
              ) : null}

              <div className="space-y-1">
                <Label htmlFor="primitive-opacity">{t('scenes.opacity')}</Label>
                <Input
                  id="primitive-opacity"
                  type="number"
                  min={SCENE_LIMITS.opacityMin}
                  max={SCENE_LIMITS.opacityMax}
                  step={0.05}
                  value={selectedPrimitive.opacity}
                  disabled={readOnly}
                  onChange={(event) =>
                    onSceneChange(
                      updateShapeOpacity(
                        scene,
                        selectedPrimitive.id,
                        Number(event.target.value),
                      ),
                    )
                  }
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                <LayerMoveButtons
                  readOnly={readOnly}
                  onForward={() => reorder('forward')}
                  onBackward={() => reorder('backward')}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={readOnly}
                  onClick={onDuplicate}
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden />
                  {t('scenes.duplicate')}
                </Button>
              </div>
            </>
          )}

          {selectedPrimitive.kind === 'label' ? (
            <OpacityField
              id="label-opacity"
              value={selectedPrimitive.opacity}
              disabled={readOnly}
              onChange={(value) =>
                onSceneChange(
                  updateShapeOpacity(scene, selectedPrimitive.id, value),
                )
              }
            />
          ) : null}

          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={readOnly}
            onClick={onDeleteSelection}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
            {t('scenes.deleteSelection')}
          </Button>
        </div>
      ) : null}

      {!selectedToken && !selectedPrimitive ? (
        <p className="text-muted-foreground mt-2 text-xs">
          {t('scenes.selectHint')}
        </p>
      ) : null}
    </section>
  );
}
