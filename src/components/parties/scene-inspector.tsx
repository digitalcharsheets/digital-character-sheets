'use client';

import { useState } from 'react';

import { Trash2 } from 'lucide-react';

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
  updateLabelText,
  updatePrimitive,
  updateShapeType,
  updateToken,
} from '@/lib/parties/scene-edit';
import { SCENE_LIMITS } from '@/lib/parties/scene-limits';
import type {
  SceneBackground,
  SceneGridUnit,
  SceneRecord,
  SceneTokenKind,
} from '@/lib/parties/scene-types';
import type { RosterEntryView } from '@/lib/parties/types';

import { DisplayLinkBox } from './display-link-box';
import type { SceneSelection } from './scene-editor-types';

/**
 * ─── LANDMARK: SCENE INSPECTOR ────────────────────────────────────────────
 * Правая панель редактора: свойства сцены и выбранного объекта. Сетка
 * проверяется клэмпом (`clampSceneToGrid`), чтобы уменьшение не оставило
 * токены и фигуры за краем; сервер повторит проверку и ответит 400, если
 * клиент всё же пришлёт невалидную сцену.
 *
 * Токен можно связать с персонажем ростера: для PC — с листом игрока, для
 * NPC/врага — с листом мастера. Подпись подставляется из имени листа, но её
 * можно переписать.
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

export function SceneInspector({
  partyId,
  scene,
  selection,
  readOnly,
  active,
  roster,
  onSceneChange,
  onDeleteSelection,
  onShowActive,
  onDeleteScene,
}: {
  partyId: string;
  scene: SceneRecord;
  selection: SceneSelection;
  readOnly: boolean;
  active: boolean;
  roster: RosterEntryView[];
  onSceneChange: (scene: SceneRecord) => void;
  onDeleteSelection: () => void;
  onShowActive: () => void;
  onDeleteScene: () => void;
}) {
  const { t } = useTranslation();
  const [deleteSceneOpen, setDeleteSceneOpen] = useState(false);

  const selectedToken =
    selection?.kind === 'token'
      ? (scene.tokens.find((token) => token.id === selection.id) ?? null)
      : null;
  const selectedPrimitive =
    selection?.kind === 'primitive'
      ? (scene.primitives.find((primitive) => primitive.id === selection.id) ??
        null)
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

  return (
    <aside
      data-testid="scene-inspector"
      className="flex min-h-0 flex-col gap-3 overflow-y-auto"
    >
      <section className="border-border bg-background rounded-lg border p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{t('scenes.sceneSection')}</h3>
          {active ? (
            <Badge variant="success">{t('scenes.onScreen')}</Badge>
          ) : null}
        </div>
        <div className="mt-2 space-y-2">
          <div className="space-y-1">
            <Label htmlFor="scene-name">{t('scenes.tokenLabel')}</Label>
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
              onClick={() => setDeleteSceneOpen(true)}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
              {t('common.delete')}
            </Button>
          </div>
        </div>
      </section>

      <section className="border-border bg-background rounded-lg border p-3">
        <h3 className="text-sm font-semibold">
          {selectedToken
            ? t('scenes.selectedToken')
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
                        size: value === '2' ? 2 : 1,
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
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1">
              <Label>{t('scenes.linkCharacter')}</Label>
              <Select
                value={
                  selectedToken.memberId && selectedToken.characterId
                    ? fieldsetKey(
                        selectedToken.memberId,
                        selectedToken.characterId,
                      )
                    : 'none'
                }
                disabled={readOnly}
                onValueChange={(value) => {
                  if (value === 'none') {
                    onSceneChange(
                      updateToken(scene, selectedToken.id, {
                        memberId: undefined,
                        characterId: undefined,
                      }),
                    );
                    return;
                  }
                  const [memberId, characterId] = value.split(':');
                  const entry = rosterOptions(roster, selectedToken.kind).find(
                    (item) =>
                      item.memberId === memberId &&
                      item.characterId === characterId,
                  );
                  onSceneChange(
                    updateToken(scene, selectedToken.id, {
                      memberId,
                      characterId,
                      ...(entry?.characterName
                        ? { label: entry.characterName }
                        : {}),
                      ...(selectedToken.kind === 'npc' ||
                      selectedToken.kind === 'enemy'
                        ? { showHp: selectedToken.showHp }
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
                    updateToken(scene, selectedToken.id, { visible: checked }),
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

        {selectedPrimitive ? (
          <div className="mt-2 space-y-2">
            {selectedPrimitive.type === 'label' ? (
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
              </div>
            ) : (
              <>
                <div className="space-y-1">
                  <Label>{t('scenes.primitiveType')}</Label>
                  <Select
                    value={selectedPrimitive.type}
                    disabled={readOnly}
                    onValueChange={(value) =>
                      onSceneChange(
                        updateShapeType(
                          scene,
                          selectedPrimitive.id,
                          value as
                            'floor' | 'wall' | 'door' | 'water' | 'hazard',
                        ),
                      )
                    }
                  >
                    <SelectTrigger aria-label={t('scenes.primitiveType')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="floor">
                        {t('scenes.toolFloor')}
                      </SelectItem>
                      <SelectItem value="wall">
                        {t('scenes.toolWall')}
                      </SelectItem>
                      <SelectItem value="door">
                        {t('scenes.toolDoor')}
                      </SelectItem>
                      <SelectItem value="water">
                        {t('scenes.toolWater')}
                      </SelectItem>
                      <SelectItem value="hazard">
                        {t('scenes.toolHazard')}
                      </SelectItem>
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
                        updatePrimitive(scene, selectedPrimitive.id, {
                          label: event.target.value,
                        }),
                      )
                    }
                  />
                </div>
              </>
            )}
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
      </section>

      <DisplayLinkBox partyId={partyId} readOnly={readOnly} />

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
            <AlertDialogAction
              onClick={() => {
                setDeleteSceneOpen(false);
                onDeleteScene();
              }}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
  );
}
