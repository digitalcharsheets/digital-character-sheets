'use client';

import { useState } from 'react';
import Link from 'next/link';

import { ArrowDown, ArrowUp, Copy, Eraser, Trash2 } from 'lucide-react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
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
  clampSceneToGrid,
  clearScenePrimitives,
  linkTokenToSheet,
  reorderPrimitive,
  reorderToken,
  updateLabelSize,
  updateLabelText,
  updatePolylineWidth,
  updateShapeDash,
  updateShapeDashSpacing,
  updateShapeGeometry,
  updateShapeLabel,
  updateShapeOpacity,
  updateShapeRole,
  updateToken,
  updateTokenManualVitals,
} from '@/lib/parties/scene-edit';
import { SCENE_LIMITS } from '@/lib/parties/scene-limits';
import {
  primitiveIdsOf,
  selectionCount,
  tokenIdsOf,
} from '@/lib/parties/scene-selection';
import type {
  SceneBackground,
  SceneGridUnit,
  ScenePrimitiveRole,
  SceneRecord,
  SceneTokenKind,
} from '@/lib/parties/scene-types';
import type { RosterEntryView } from '@/lib/parties/types';

import { SCENE_ROLES, type SceneSelection } from './scene-editor-types';
import { SceneInitiativePanel } from './scene-initiative-panel';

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

function rosterOptions(
  entries: RosterEntryView[],
  kind: SceneTokenKind,
): RosterEntryView[] {
  return entries.filter(
    (entry) =>
      entry.available &&
      entry.kind === (kind === 'pc' ? 'pc' : 'npc') &&
      entry.characterName,
  );
}

function fieldsetKey(memberId: string, characterId: string): string {
  return `${memberId}:${characterId}`;
}

const ROLE_LABELS: Record<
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

function OpacityField({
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

function GeometryGrid({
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

const KIND_LABELS = {
  rect: 'scenes.toolRect',
  ellipse: 'scenes.toolEllipse',
  polygon: 'scenes.toolPolygon',
  polyline: 'scenes.toolLine',
  label: 'scenes.toolLabel',
} as const;

export function SceneInspector({
  scene,
  partyId,
  selection,
  readOnly,
  active,
  roster,
  onSceneChange,
  onDeleteSelection,
  onShowActive,
  onDeleteScene,
  onBoolean,
  canBoolean,
  onDuplicate,
  onApplyRole,
  onMoveLayer,
  dirty,
  onSave,
  tab = 'properties',
}: {
  scene: SceneRecord;
  partyId: string;
  /** Какая вкладка панели видна в полноэкранном редакторе. */
  tab?: 'properties' | 'scene' | 'initiative';
  selection: SceneSelection;
  readOnly: boolean;
  active: boolean;
  roster: RosterEntryView[];
  onSceneChange: (scene: SceneRecord) => void;
  onDeleteSelection: () => void;
  onShowActive: () => void;
  onDeleteScene: () => void;
  onBoolean: (kind: 'merge' | 'subtract') => void;
  canBoolean: boolean;
  onDuplicate: () => void;
  onApplyRole: (role: ScenePrimitiveRole) => void;
  onMoveLayer: (direction: 'forward' | 'backward') => void;
  /** Черновик отличается от сохранённого: подсказка в инициативе. */
  dirty?: boolean;
  onSave?: () => void;
}) {
  const { t } = useTranslation();
  const [deleteSceneOpen, setDeleteSceneOpen] = useState(false);
  const [clearMapOpen, setClearMapOpen] = useState(false);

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

  const setGrid = (patch: {
    cols?: number;
    rows?: number;
    unit?: SceneGridUnit;
    size?: number;
  }) => {
    const cols = Math.min(
      SCENE_LIMITS.gridMaxCols,
      Math.max(SCENE_LIMITS.gridMinCols, patch.cols ?? scene.grid.cols),
    );
    const rows = Math.min(
      SCENE_LIMITS.gridMaxRows,
      Math.max(SCENE_LIMITS.gridMinRows, patch.rows ?? scene.grid.rows),
    );
    onSceneChange(
      clampSceneToGrid({
        ...scene,
        grid: {
          cols,
          rows,
          unit: patch.unit ?? scene.grid.unit,
          size: Math.min(
            SCENE_LIMITS.cellSizeMax,
            Math.max(SCENE_LIMITS.cellSizeMin, patch.size ?? scene.grid.size),
          ),
        },
      }),
    );
  };

  const reorder = (direction: 'forward' | 'backward') => {
    if (!selectedPrimitive) return;
    onSceneChange(reorderPrimitive(scene, selectedPrimitive.id, direction));
  };

  return (
    <aside
      data-testid="scene-inspector"
      className="flex min-h-0 flex-col gap-3 overflow-y-auto"
    >
      {tab === 'scene' ? (
        <section className="border-border bg-background rounded-lg border p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              {t('scenes.sceneSection')}
            </h3>
            {active ? (
              <Badge variant="success">{t('scenes.onScreen')}</Badge>
            ) : null}
          </div>
          <div className="mt-2 space-y-2">
            <div className="space-y-1">
              <Label htmlFor="scene-folder">{t('scenes.folder')}</Label>
              <Input
                id="scene-folder"
                value={scene.folder ?? ''}
                maxLength={40}
                disabled={readOnly}
                placeholder={t('scenes.folderPlaceholder')}
                onChange={(event) =>
                  onSceneChange({
                    ...scene,
                    folder:
                      event.target.value.trim() === ''
                        ? undefined
                        : event.target.value,
                  })
                }
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="scene-name">{t('scenes.sceneName')}</Label>
              <Input
                id="scene-name"
                value={scene.name}
                maxLength={SCENE_LIMITS.nameChars}
                disabled={readOnly}
                onChange={(event) =>
                  onSceneChange({ ...scene, name: event.target.value })
                }
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="scene-cols">{t('scenes.gridCols')}</Label>
                <Input
                  id="scene-cols"
                  type="number"
                  min={SCENE_LIMITS.gridMinCols}
                  max={SCENE_LIMITS.gridMaxCols}
                  value={scene.grid.cols}
                  disabled={readOnly}
                  onChange={(event) =>
                    setGrid({ cols: Number(event.target.value) })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="scene-rows">{t('scenes.gridRows')}</Label>
                <Input
                  id="scene-rows"
                  type="number"
                  min={SCENE_LIMITS.gridMinRows}
                  max={SCENE_LIMITS.gridMaxRows}
                  value={scene.grid.rows}
                  disabled={readOnly}
                  onChange={(event) =>
                    setGrid({ rows: Number(event.target.value) })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>{t('scenes.gridUnit')}</Label>
                <Select
                  value={scene.grid.unit}
                  disabled={readOnly}
                  onValueChange={(value) =>
                    setGrid({ unit: value as SceneGridUnit })
                  }
                >
                  <SelectTrigger aria-label={t('scenes.gridUnit')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ft">{t('scenes.unitFt')}</SelectItem>
                    <SelectItem value="m">{t('scenes.unitM')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="scene-cell">{t('scenes.gridSize')}</Label>
                <Input
                  id="scene-cell"
                  type="number"
                  min={SCENE_LIMITS.cellSizeMin}
                  max={SCENE_LIMITS.cellSizeMax}
                  value={scene.grid.size}
                  disabled={readOnly}
                  onChange={(event) =>
                    setGrid({ size: Number(event.target.value) })
                  }
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label>{t('scenes.background')}</Label>
              <Select
                value={scene.background}
                disabled={readOnly}
                onValueChange={(value) =>
                  onSceneChange({
                    ...scene,
                    background: value as SceneBackground,
                  })
                }
              >
                <SelectTrigger aria-label={t('scenes.background')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="stone-dark">
                    {t('scenes.backgroundStone')}
                  </SelectItem>
                  <SelectItem value="paper">
                    {t('scenes.backgroundPaper')}
                  </SelectItem>
                  <SelectItem value="none">
                    {t('scenes.backgroundNone')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <Label htmlFor="scene-visible-players">
                  {t('scenes.visibleToPlayers')}
                </Label>
                <p className="text-muted-foreground text-xs">
                  {t('scenes.visibleToPlayersHint')}
                </p>
              </div>
              <Switch
                id="scene-visible-players"
                checked={scene.visibleToPlayers}
                disabled={readOnly}
                onCheckedChange={(checked) =>
                  onSceneChange({ ...scene, visibleToPlayers: checked })
                }
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="default"
                disabled={readOnly || active}
                onClick={onShowActive}
              >
                {t('scenes.showOnScreen')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly}
                onClick={() => setClearMapOpen(true)}
              >
                <Eraser className="h-3.5 w-3.5" aria-hidden />
                {t('scenes.clearMap')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly}
                onClick={() => setDeleteSceneOpen(true)}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                {t('common.delete')}
              </Button>
            </div>
          </div>
        </section>
      ) : null}

      {tab === 'initiative' ? (
        <SceneInitiativePanel
          scene={scene}
          readOnly={readOnly}
          active={active}
          dirty={dirty ?? false}
          onSceneChange={onSceneChange}
          onShowActive={onShowActive}
          onSave={onSave}
        />
      ) : null}

      {tab === 'properties' ? (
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

          {selectedToken ? (
            <div className="mt-2 space-y-2">
              <div className="space-y-1">
                <Label htmlFor="token-label">{t('scenes.tokenLabel')}</Label>
                <Input
                  id="token-label"
                  value={selectedToken.label}
                  maxLength={SCENE_LIMITS.labelChars}
                  disabled={readOnly}
                  onChange={(event) =>
                    onSceneChange(
                      updateToken(scene, selectedToken.id, {
                        label: event.target.value,
                      }),
                    )
                  }
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label>{t('scenes.tokenKind')}</Label>
                  <Select
                    value={selectedToken.kind}
                    disabled={readOnly}
                    onValueChange={(value) => {
                      const kind = value as SceneTokenKind;
                      onSceneChange(
                        updateToken(scene, selectedToken.id, {
                          kind,
                          memberId: undefined,
                          characterId: undefined,
                          showHp: kind === 'pc',
                        }),
                      );
                    }}
                  >
                    <SelectTrigger aria-label={t('scenes.tokenKind')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pc">{t('scenes.kindPc')}</SelectItem>
                      <SelectItem value="npc">{t('scenes.kindNpc')}</SelectItem>
                      <SelectItem value="enemy">
                        {t('scenes.kindEnemy')}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>{t('scenes.tokenSize')}</Label>
                  <Select
                    value={String(selectedToken.size)}
                    disabled={readOnly}
                    onValueChange={(value) =>
                      onSceneChange(
                        updateToken(scene, selectedToken.id, {
                          size: Number(value) as 1 | 2 | 3,
                        }),
                      )
                    }
                  >
                    <SelectTrigger aria-label={t('scenes.tokenSize')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">{t('scenes.size1')}</SelectItem>
                      <SelectItem value="2">{t('scenes.size2')}</SelectItem>
                      <SelectItem value="3">{t('scenes.size3')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <OpacityField
                id="token-opacity"
                value={selectedToken.opacity ?? 1}
                disabled={readOnly}
                onChange={(value) =>
                  onSceneChange(
                    updateToken(scene, selectedToken.id, { opacity: value }),
                  )
                }
              />

              {selectedToken.characterId ? null : (
                <div className="space-y-1">
                  <Label htmlFor="token-vitals-current">
                    {t('scenes.vitalsLabel')}
                  </Label>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      id="token-vitals-current"
                      type="number"
                      min={0}
                      max={9999}
                      value={selectedToken.manualVitals?.current ?? 0}
                      disabled={readOnly}
                      aria-label={t('scenes.vitalsCurrent')}
                      onChange={(event) =>
                        onSceneChange(
                          updateTokenManualVitals(scene, selectedToken.id, {
                            current: Number(event.target.value),
                          }),
                        )
                      }
                    />
                    <Input
                      type="number"
                      min={1}
                      max={9999}
                      value={selectedToken.manualVitals?.max ?? 1}
                      disabled={readOnly}
                      aria-label={t('scenes.vitalsMax')}
                      onChange={(event) =>
                        onSceneChange(
                          updateTokenManualVitals(scene, selectedToken.id, {
                            max: Number(event.target.value),
                          }),
                        )
                      }
                    />
                  </div>
                  <p className="text-muted-foreground text-xs">
                    {t('scenes.manualVitalsHint')}
                  </p>
                  {(() => {
                    const current = selectedToken.manualVitals?.current ?? 0;
                    const max = Math.max(
                      1,
                      selectedToken.manualVitals?.max ?? 1,
                    );
                    const percent = Math.max(
                      0,
                      Math.min(100, Math.round((current / max) * 100)),
                    );
                    return (
                      <div
                        className="bg-muted h-2 overflow-hidden rounded-full"
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={max}
                        aria-valuenow={current}
                        aria-label={t('scenes.vitalsLabel')}
                      >
                        <span
                          className="bg-primary block h-full rounded-full transition-[width]"
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                    );
                  })()}
                </div>
              )}

              {selectedToken.characterId ? (
                <p className="text-muted-foreground text-xs">
                  {t('scenes.linkedVitalsHint')}
                </p>
              ) : null}

              <div className="space-y-1">
                <Label>{t('scenes.linkCharacter')}</Label>
                <Select
                  value={
                    selectedToken.characterId
                      ? selectedToken.memberId
                        ? fieldsetKey(
                            selectedToken.memberId,
                            selectedToken.characterId,
                          )
                        : (() => {
                            const linked = rosterOptions(
                              roster,
                              selectedToken.kind,
                            ).find(
                              (item) =>
                                item.characterId === selectedToken.characterId,
                            );
                            return linked
                              ? fieldsetKey(linked.memberId, linked.characterId)
                              : 'none';
                          })()
                      : 'none'
                  }
                  disabled={readOnly}
                  onValueChange={(value) => {
                    if (value === 'none') {
                      onSceneChange(
                        linkTokenToSheet(scene, selectedToken.id, {
                          kind: selectedToken.kind,
                        }),
                      );
                      return;
                    }
                    const [memberId, characterId] = value.split(':');
                    const entry = rosterOptions(
                      roster,
                      selectedToken.kind,
                    ).find(
                      (item) =>
                        item.memberId === memberId &&
                        item.characterId === characterId,
                    );
                    onSceneChange(
                      linkTokenToSheet(scene, selectedToken.id, {
                        kind: selectedToken.kind,
                        memberId,
                        characterId,
                        ...(entry?.characterName
                          ? { characterName: entry.characterName }
                          : {}),
                      }),
                    );
                  }}
                >
                  <SelectTrigger aria-label={t('scenes.linkCharacter')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t('scenes.linkNone')}</SelectItem>
                    {rosterOptions(roster, selectedToken.kind).map((entry) => (
                      <SelectItem
                        key={fieldsetKey(entry.memberId, entry.characterId)}
                        value={fieldsetKey(entry.memberId, entry.characterId)}
                      >
                        {entry.characterName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {characterHref ? (
                <Button asChild size="sm" variant="outline">
                  <Link href={characterHref}>{t('scenes.openSheet')}</Link>
                </Button>
              ) : null}

              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={readOnly}
                  onClick={() =>
                    onSceneChange(
                      reorderToken(scene, selectedToken.id, 'forward'),
                    )
                  }
                >
                  {t('scenes.layerForward')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={readOnly}
                  onClick={() =>
                    onSceneChange(
                      reorderToken(scene, selectedToken.id, 'backward'),
                    )
                  }
                >
                  {t('scenes.layerBackward')}
                </Button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <Label htmlFor="token-visible">{t('scenes.visible')}</Label>
                  <p className="text-muted-foreground text-xs">
                    {t('scenes.visibleHint')}
                  </p>
                </div>
                <Switch
                  id="token-visible"
                  checked={selectedToken.visible}
                  disabled={readOnly}
                  onCheckedChange={(checked) =>
                    onSceneChange(
                      updateToken(scene, selectedToken.id, {
                        visible: checked,
                      }),
                    )
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <Label htmlFor="token-hp">{t('scenes.showHp')}</Label>
                  <p className="text-muted-foreground text-xs">
                    {t('scenes.showHpHint')}
                  </p>
                </div>
                <Switch
                  id="token-hp"
                  checked={selectedToken.showHp}
                  disabled={readOnly}
                  onCheckedChange={(checked) =>
                    onSceneChange(
                      updateToken(scene, selectedToken.id, { showHp: checked }),
                    )
                  }
                />
              </div>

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
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={readOnly}
                      onClick={() => onMoveLayer('forward')}
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden />
                      {t('scenes.layerForward')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={readOnly}
                      onClick={() => onMoveLayer('backward')}
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden />
                      {t('scenes.layerBackward')}
                    </Button>
                  </div>
                </>
              ) : null}

              {selectedPrimitives.length > 1 ? (
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={readOnly || !canBoolean}
                    onClick={() => onBoolean('merge')}
                  >
                    {t('scenes.merge')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={readOnly || !canBoolean}
                    onClick={() => onBoolean('subtract')}
                  >
                    {t('scenes.subtract')}
                  </Button>
                </div>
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
              {selectedPrimitives.length > 1 ? (
                <p className="text-muted-foreground text-xs">
                  {t('scenes.booleanHint')}
                </p>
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

                  {selectedPrimitive.kind === 'polygon' ||
                  selectedPrimitive.kind === 'polyline' ? (
                    <p className="text-muted-foreground text-xs">
                      {t('scenes.pointsCount', {
                        count: selectedPrimitive.points.length,
                      })}
                    </p>
                  ) : null}

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="primitive-dash">
                        {t('scenes.dashed')}
                      </Label>
                      <Switch
                        id="primitive-dash"
                        checked={selectedPrimitive.dash === true}
                        disabled={readOnly}
                        onCheckedChange={(checked) =>
                          onSceneChange(
                            updateShapeDash(
                              scene,
                              selectedPrimitive.id,
                              checked,
                            ),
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
                  {selectedPrimitive.kind === 'polyline' ? (
                    <div className="space-y-1">
                      <Label htmlFor="primitive-stroke">
                        {t('scenes.strokeWidth')}
                      </Label>
                      <Input
                        id="primitive-stroke"
                        type="number"
                        min={0.1}
                        max={2}
                        step={0.05}
                        value={selectedPrimitive.width ?? 0.24}
                        disabled={readOnly}
                        onChange={(event) =>
                          onSceneChange(
                            updatePolylineWidth(
                              scene,
                              selectedPrimitive.id,
                              Number(event.target.value),
                            ),
                          )
                        }
                      />
                    </div>
                  ) : null}

                  <div className="space-y-1">
                    <Label htmlFor="primitive-opacity">
                      {t('scenes.opacity')}
                    </Label>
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
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={readOnly}
                      onClick={() => reorder('forward')}
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden />
                      {t('scenes.layerForward')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={readOnly}
                      onClick={() => reorder('backward')}
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden />
                      {t('scenes.layerBackward')}
                    </Button>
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
      ) : null}

      <AlertDialog open={clearMapOpen} onOpenChange={setClearMapOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('scenes.clearMapTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('scenes.clearMapDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => onSceneChange(clearScenePrimitives(scene))}
            >
              {t('scenes.clearMap')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteSceneOpen} onOpenChange={setDeleteSceneOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('scenes.deleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('scenes.deleteDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={onDeleteScene}>
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
  );
}
