'use client';

import { useState } from 'react';

import { Copy, Download, Eraser, LayoutTemplate, Trash2 } from 'lucide-react';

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
  SCENE_LIMITS,
  type SceneBackground,
  type SceneGridUnit,
  type SceneRecord,
  type SceneTexture,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

import { ScenePortalsPanel, type ScenePortalTarget } from './portals-panel';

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

/**
 * ─── LANDMARK: SCENE SETTINGS PANEL ──────────────────────────────────────
 * Вкладка «Scene»: имя, сетка, фон, видимость для игроков и действия над
 * сценой (показать в эфире, удалить). Сетка проверяется клэмпом, чтобы
 * уменьшение не оставило токены за краем. У сцены в локации размер клетки и
 * фон принадлежат локации: поля заблокированы с подсказкой, где их менять,
 * иначе сцена разошлась бы со своей локацией.
 */
export function SceneSettingsPanel({
  scene,
  readOnly,
  locationName,
  portalTargets,
  active,
  onSceneChange,
  onToggleActive,
  onDeleteScene,
  onExport,
  onDuplicateScene,
  onSaveTemplate,
}: {
  scene: SceneRecord;
  readOnly: boolean;
  /** Название локации сцены; задано — сетка/фон принадлежат локации. */
  locationName?: string;
  /** Сцены той же локации для выбора цели перехода (без самой сцены). */
  portalTargets?: ScenePortalTarget[];
  active: boolean;
  onSceneChange: (scene: SceneRecord) => void;
  /** Бейдж «В эфире/Не в эфире» — тумблер: включить сцену или снять её. */
  onToggleActive: () => void;
  onDeleteScene: () => void;
  /** Экспорт текущего вида (доступен и в read-only: файл не меняет сцену). */
  onExport?: () => void;
  onDuplicateScene?: () => void;
  onSaveTemplate?: () => void;
}) {
  const { t } = useTranslation();
  const locationLocked = locationName !== undefined;
  const [deleteSceneOpen, setDeleteSceneOpen] = useState(false);
  const [clearMapOpen, setClearMapOpen] = useState(false);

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
    <>
      <section className="border-border bg-background rounded-lg border p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{t('scenes.sceneSection')}</h3>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={readOnly}
            aria-pressed={active}
            data-testid="scene-panel-on-air"
            data-state={active ? 'live' : 'off-air'}
            data-action={active ? 'hide' : 'show'}
            aria-label={
              active
                ? t('scenes.hideFromAirNamed', { name: scene.name })
                : t('scenes.showOnAirNamed', { name: scene.name })
            }
            title={
              active
                ? t('scenes.hideFromAirNamed', { name: scene.name })
                : t('scenes.showOnAirNamed', { name: scene.name })
            }
            onClick={onToggleActive}
            className={cn(
              'gap-1.5 rounded-full px-2.5 text-xs font-semibold',
              active
                ? 'border-success/25 bg-success-soft text-success-soft-foreground hover:bg-success-soft/80'
                : 'border-border bg-muted text-muted-foreground hover:bg-muted/70',
            )}
          >
            <span
              aria-hidden
              className={cn(
                'h-2 w-2 shrink-0 rounded-full',
                active ? 'bg-success' : 'bg-muted-foreground/60',
              )}
            />
            {active ? t('scenes.onAir') : t('scenes.notOnAir')}
          </Button>
        </div>
        <div className="mt-2 space-y-2">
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
                disabled={readOnly || locationLocked}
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
                disabled={readOnly || locationLocked}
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
              disabled={readOnly || locationLocked}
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

          <div className="space-y-1">
            <Label>{t('scenes.texture')}</Label>
            <Select
              value={scene.texture}
              disabled={readOnly}
              onValueChange={(value) =>
                onSceneChange({
                  ...scene,
                  texture: value as SceneTexture,
                })
              }
            >
              <SelectTrigger
                aria-label={t('scenes.texture')}
                data-testid="scene-texture-select"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="off">{t('scenes.textureOff')}</SelectItem>
                <SelectItem value="soft">{t('scenes.textureSoft')}</SelectItem>
                <SelectItem value="strong">
                  {t('scenes.textureStrong')}
                </SelectItem>
              </SelectContent>
            </Select>
            <p
              className="text-muted-foreground text-xs"
              data-testid="scene-texture-hint"
            >
              {t('scenes.textureHint')}
            </p>
          </div>

          {locationLocked ? (
            <p
              className="text-muted-foreground text-xs"
              data-testid="scene-location-grid-hint"
            >
              {t('scenes.locationOwnsGrid', { name: locationName })}
            </p>
          ) : null}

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
            {onExport ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onExport}
                data-testid="scene-export-open"
              >
                <Download className="h-3.5 w-3.5" aria-hidden />
                {t('scenes.exportScene')}
              </Button>
            ) : null}
            {onDuplicateScene ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly}
                onClick={onDuplicateScene}
                data-testid="scene-duplicate-scene"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden />
                {t('scenes.duplicateScene')}
              </Button>
            ) : null}
            {onSaveTemplate ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly}
                onClick={onSaveTemplate}
                data-testid="scene-save-template"
              >
                <LayoutTemplate className="h-3.5 w-3.5" aria-hidden />
                {t('scenes.saveAsTemplate')}
              </Button>
            ) : null}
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

      {scene.locationId ? (
        <ScenePortalsPanel
          key={scene.id}
          scene={scene}
          readOnly={readOnly}
          targets={portalTargets ?? []}
          onSceneChange={onSceneChange}
        />
      ) : (
        <section
          data-testid="scene-portals-panel"
          className="border-border bg-background rounded-lg border p-3"
        >
          <h3 className="text-sm font-semibold">{t('scenes.portalsTitle')}</h3>
          <p className="text-muted-foreground mt-1 text-xs">
            {t('scenes.portalsOnlyInLocation')}
          </p>
        </section>
      )}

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
    </>
  );
}
