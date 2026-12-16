'use client';

import { useState } from 'react';

import { DoorOpen, Plus, Trash2 } from 'lucide-react';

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
import { useTranslation } from '@/context/language-context';
import {
  clampScenePoint,
  SCENE_LIMITS,
  type ScenePortal,
  type SceneRecord,
} from '@/lib/scene';
import { newPortalId } from '@/lib/storage/shared';

/**
 * ─── LANDMARK: SCENE PORTALS PANEL ────────────────────────────────────────
 * Вкладка «Сцена» редактора: авторство переходов. Портал — отдельный объект
 * сцены, а не поверхность: цель выбирается только среди сцен той же локации
 * (без самой сцены), координата — точка в клетках с шагом 0.5, подпись
 * необязательна. Сервер повторит проверку цели и локации при PATCH, а
 * клиент не предлагает заведомо неверных вариантов.
 *
 * У сцены без локации секция недоступна: портал без локации не к чему
 * привязать, и сервер такой сцены не примет.
 */
export interface ScenePortalTarget {
  id: string;
  name: string;
}

export function ScenePortalsPanel({
  scene,
  readOnly,
  targets,
  onSceneChange,
}: {
  scene: SceneRecord;
  readOnly: boolean;
  /** Сцены той же локации, кроме самой сцены. */
  targets: ScenePortalTarget[];
  onSceneChange: (scene: SceneRecord) => void;
}) {
  const { t } = useTranslation();
  const center = clampScenePoint(
    { x: scene.grid.cols / 2, y: scene.grid.rows / 2 },
    scene.grid,
  );
  const [targetId, setTargetId] = useState('');
  const [x, setX] = useState(String(center.x));
  const [y, setY] = useState(String(center.y));
  const [label, setLabel] = useState('');
  const portals = scene.portals ?? [];
  const atLimit = portals.length >= SCENE_LIMITS.portalsPerScene;
  const targetById = new Map(targets.map((target) => [target.id, target]));
  const canAdd = !readOnly && !atLimit && targetId !== '';

  const addPortal = () => {
    if (!canAdd) return;
    const point = clampScenePoint(
      {
        x: Number.isFinite(Number(x)) ? Number(x) : center.x,
        y: Number.isFinite(Number(y)) ? Number(y) : center.y,
      },
      scene.grid,
    );
    const trimmed = label.trim().slice(0, SCENE_LIMITS.labelChars);
    const portal: ScenePortal = {
      id: newPortalId(),
      targetSceneId: targetId,
      x: point.x,
      y: point.y,
      ...(trimmed ? { label: trimmed } : {}),
    };
    onSceneChange({ ...scene, portals: [...portals, portal] });
    setLabel('');
    setTargetId('');
  };

  const removePortal = (portalId: string) => {
    // Пустой массив, а не undefined: PATCH с `portals: []` — явная очистка
    // переходов; отсутствие поля оставило бы старые порталы на сервере.
    const next = portals.filter((portal) => portal.id !== portalId);
    onSceneChange({ ...scene, portals: next });
  };

  return (
    <section
      data-testid="scene-portals-panel"
      className="border-border bg-background rounded-lg border p-3"
    >
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        <DoorOpen className="h-4 w-4" aria-hidden />
        {t('scenes.portalsTitle')}
      </h3>
      <p className="text-muted-foreground mt-1 text-xs">
        {t('scenes.portalsHint')}
      </p>

      {portals.length === 0 ? (
        <p
          className="text-muted-foreground mt-2 text-xs"
          data-testid="scene-portals-empty"
        >
          {t('scenes.portalListEmpty')}
        </p>
      ) : (
        <ul className="mt-2 space-y-1.5" data-testid="scene-portals-list">
          {portals.map((portal) => {
            const target = targetById.get(portal.targetSceneId);
            return (
              <li
                key={portal.id}
                data-testid="scene-portal-row"
                data-portal-id={portal.id}
                className="border-border flex items-center gap-2 rounded-md border px-2 py-1.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">
                    {target ? target.name : t('scenes.portalTargetMissing')}
                  </p>
                  <p className="text-muted-foreground truncate text-[11px]">
                    {portal.label ? `${portal.label} · ` : ''}
                    {portal.x}; {portal.y}
                  </p>
                </div>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  disabled={readOnly}
                  aria-label={t('scenes.portalRemoveNamed', {
                    name: target?.name ?? t('scenes.portalUnnamed'),
                  })}
                  title={t('scenes.portalRemove')}
                  onClick={() => removePortal(portal.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      {targets.length === 0 ? (
        <p
          className="text-muted-foreground mt-2 text-xs"
          data-testid="scene-portals-no-targets"
        >
          {t('scenes.portalNoTargets')}
        </p>
      ) : (
        <div className="mt-3 space-y-2">
          <div className="space-y-1">
            <Label htmlFor="portal-target">{t('scenes.portalTarget')}</Label>
            <Select
              value={targetId}
              disabled={readOnly || atLimit}
              onValueChange={setTargetId}
            >
              <SelectTrigger
                id="portal-target"
                aria-label={t('scenes.portalTarget')}
              >
                <SelectValue
                  placeholder={t('scenes.portalTargetPlaceholder')}
                />
              </SelectTrigger>
              <SelectContent>
                {targets.map((target) => (
                  <SelectItem key={target.id} value={target.id}>
                    {target.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="portal-x">{t('scenes.geometry.x')}</Label>
              <Input
                id="portal-x"
                type="number"
                min={0}
                max={scene.grid.cols}
                step={0.5}
                value={x}
                disabled={readOnly || atLimit}
                aria-label={t('scenes.portalX')}
                onChange={(event) => setX(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="portal-y">{t('scenes.geometry.y')}</Label>
              <Input
                id="portal-y"
                type="number"
                min={0}
                max={scene.grid.rows}
                step={0.5}
                value={y}
                disabled={readOnly || atLimit}
                aria-label={t('scenes.portalY')}
                onChange={(event) => setY(event.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="portal-label">{t('scenes.portalLabel')}</Label>
            <Input
              id="portal-label"
              value={label}
              maxLength={SCENE_LIMITS.labelChars}
              placeholder={t('scenes.portalLabelPlaceholder')}
              disabled={readOnly || atLimit}
              onChange={(event) => setLabel(event.target.value)}
            />
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!canAdd}
            onClick={addPortal}
            data-testid="scene-portal-add"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
            {t('scenes.portalAdd')}
          </Button>
        </div>
      )}

      {atLimit ? (
        <p className="text-muted-foreground mt-2 text-xs">
          {t('scenes.portalLimit', {
            limit: SCENE_LIMITS.portalsPerScene,
          })}
        </p>
      ) : null}
    </section>
  );
}
