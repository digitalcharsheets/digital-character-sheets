'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { clampScenePoint, SCENE_LIMITS, type ScenePortal } from '@/lib/scene';
import { newPortalId } from '@/lib/storage/shared';

import { layoutErrorNotice, type LayoutNotice } from './layout-client';
import { LayoutErrorAlert } from './layout-dialog-parts';

/**
 * ─── LANDMARK: LOCATION PORTAL DIALOG ─────────────────────────────────────
 * Диалог перехода из обзора локации: источник (по умолчанию выбранная сцена
 * или первая), цель — другая сцена той же локации, необязательная подпись
 * 1…80 и точка в клетках с шагом 0.5 внутри исходной сцены. Ничего не
 * сохраняет сам: родитель собирает новый массив `portals` и делает PATCH
 * сцены через клиент раскладки, а ошибки сервера возвращаются сюда.
 *
 * Источник в режиме редактирования зафиксирован: перенос перехода на другую
 * сцену — это удалить и добавить, а не два неатомарных PATCH. Цель и точка
 * проверяются до запроса, сервер повторяет проверку.
 */
export interface PortalDialogScene {
  id: string;
  name: string;
  grid: { cols: number; rows: number };
}

export interface PortalDialogEditing {
  sourceSceneId: string;
  portal: ScenePortal;
}

function centerPoint(scene: PortalDialogScene | undefined): [string, string] {
  if (!scene) return ['0', '0'];
  const point = clampScenePoint(
    { x: scene.grid.cols / 2, y: scene.grid.rows / 2 },
    { ...scene.grid, unit: 'm', size: 1 },
  );
  return [String(point.x), String(point.y)];
}

export function LocationPortalDialog({
  open,
  onOpenChange,
  mode,
  scenes,
  portalsByScene,
  defaultSourceSceneId,
  editing = null,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'create' | 'edit';
  /** Сцены локации в порядке расстановки. */
  scenes: readonly PortalDialogScene[];
  /** Текущие переходы: лимит на сцену и подсказка о цели. */
  portalsByScene: ReadonlyMap<string, readonly ScenePortal[]>;
  defaultSourceSceneId: string | null;
  editing?: PortalDialogEditing | null;
  onSave: (sourceSceneId: string, portal: ScenePortal) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [sourceId, setSourceId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [label, setLabel] = useState('');
  const [x, setX] = useState('');
  const [y, setY] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<LayoutNotice | null>(null);

  const sceneById = useMemo(
    () => new Map(scenes.map((scene) => [scene.id, scene])),
    [scenes],
  );
  const sceneNames = useMemo(
    () => new Map(scenes.map((scene) => [scene.id, scene.name])),
    [scenes],
  );
  // Сцены, карта порталов и редактируемый переход читаются при инициализации
  // формы из ref: перечитывание списка после сохранения не должно сбрасывать
  // введённые поля, пока диалог открыт.
  const scenesRef = useRef(scenes);
  const sceneByIdRef = useRef(sceneById);
  const editingRef = useRef(editing);
  const editingSourceId = editing?.sourceSceneId ?? null;
  const editingPortalId = editing?.portal.id ?? null;

  useEffect(() => {
    scenesRef.current = scenes;
    sceneByIdRef.current = sceneById;
    editingRef.current = editing;
  }, [editing, sceneById, scenes]);

  useEffect(() => {
    if (!open) return;
    const currentScenes = scenesRef.current;
    const currentSceneById = sceneByIdRef.current;
    const currentEditing = editingRef.current;
    const fallbackSource =
      defaultSourceSceneId && currentSceneById.has(defaultSourceSceneId)
        ? defaultSourceSceneId
        : (currentScenes[0]?.id ?? '');
    const nextSource =
      currentEditing && currentSceneById.has(currentEditing.sourceSceneId)
        ? currentEditing.sourceSceneId
        : fallbackSource;
    const nextTarget = currentEditing
      ? currentEditing.portal.targetSceneId
      : (currentScenes.find((scene) => scene.id !== nextSource)?.id ?? '');
    setSourceId(nextSource);
    setTargetId(nextTarget);
    setLabel(currentEditing?.portal.label ?? '');
    const [cx, cy] = centerPoint(currentSceneById.get(nextSource));
    setX(currentEditing ? String(currentEditing.portal.x) : cx);
    setY(currentEditing ? String(currentEditing.portal.y) : cy);
    setSubmitting(false);
    setError(null);
  }, [open, editingSourceId, editingPortalId, defaultSourceSceneId]);

  const sourceScene = sceneById.get(sourceId);
  const targets = scenes.filter((scene) => scene.id !== sourceId);
  const sourcePortalCount = portalsByScene.get(sourceId)?.length ?? 0;
  const atLimit =
    mode === 'create' && sourcePortalCount >= SCENE_LIMITS.portalsPerScene;
  const canSave =
    sourceScene !== undefined &&
    targetId !== '' &&
    targetId !== sourceId &&
    targets.length > 0 &&
    !atLimit &&
    !submitting;

  const changeSource = (nextSource: string) => {
    setSourceId(nextSource);
    setError(null);
    const [cx, cy] = centerPoint(sceneById.get(nextSource));
    setX(cx);
    setY(cy);
    if (targetId === nextSource || !sceneById.has(targetId)) {
      setTargetId(scenes.find((scene) => scene.id !== nextSource)?.id ?? '');
    }
  };

  const submit = async () => {
    if (!sourceScene || submitting) return;
    const trimmedLabel = label.trim();
    if (targetId === '' || !sceneById.has(targetId)) {
      setError({ key: 'scenes.portalTargetRequired' });
      return;
    }
    if (targetId === sourceId) {
      setError({ key: 'scenes.portalTargetSelf' });
      return;
    }
    if (trimmedLabel.length > SCENE_LIMITS.labelChars) {
      setError({
        key: 'scenes.portalLabelTooLong',
        vars: { limit: SCENE_LIMITS.labelChars },
      });
      return;
    }
    const nx = Number(x.trim());
    const ny = Number(y.trim());
    const positionValid =
      x.trim() !== '' &&
      y.trim() !== '' &&
      Number.isFinite(nx) &&
      Number.isFinite(ny) &&
      Number.isInteger(nx * 2) &&
      Number.isInteger(ny * 2) &&
      nx >= 0 &&
      ny >= 0 &&
      nx <= sourceScene.grid.cols &&
      ny <= sourceScene.grid.rows;
    if (!positionValid) {
      setError({
        key: 'scenes.portalPositionInvalid',
        vars: {
          cols: sourceScene.grid.cols,
          rows: sourceScene.grid.rows,
        },
      });
      return;
    }
    setSubmitting(true);
    setError(null);
    const portal: ScenePortal = {
      id: editing?.portal.id ?? newPortalId(),
      targetSceneId: targetId,
      x: nx,
      y: ny,
      ...(trimmedLabel ? { label: trimmedLabel } : {}),
    };
    try {
      await onSave(sourceId, portal);
      onOpenChange(false);
    } catch (caught) {
      setError(layoutErrorNotice(caught, sceneNames));
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setError(null);
          setSubmitting(false);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent data-testid="location-portal-dialog">
        <DialogHeader>
          <DialogTitle>
            {mode === 'create'
              ? t('scenes.portalDialogAddTitle')
              : t('scenes.portalDialogEditTitle')}
          </DialogTitle>
          <DialogDescription>
            {mode === 'create'
              ? t('scenes.portalDialogAddDesc')
              : t('scenes.portalDialogEditDesc')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="location-portal-source">
                {t('scenes.portalSource')}
              </Label>
              <Select
                value={sourceId}
                disabled={mode === 'edit' || scenes.length === 0}
                onValueChange={changeSource}
              >
                <SelectTrigger
                  id="location-portal-source"
                  data-testid="portal-source"
                  aria-label={t('scenes.portalSource')}
                >
                  <SelectValue
                    placeholder={t('scenes.portalSourcePlaceholder')}
                  />
                </SelectTrigger>
                <SelectContent>
                  {scenes.map((scene) => (
                    <SelectItem key={scene.id} value={scene.id}>
                      {scene.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="location-portal-target">
                {t('scenes.portalTarget')}
              </Label>
              <Select
                value={targetId}
                disabled={targets.length === 0 || atLimit}
                onValueChange={(value) => {
                  setTargetId(value);
                  setError(null);
                }}
              >
                <SelectTrigger
                  id="location-portal-target"
                  data-testid="portal-target"
                  aria-label={t('scenes.portalTarget')}
                >
                  <SelectValue
                    placeholder={t('scenes.portalTargetPlaceholder')}
                  />
                </SelectTrigger>
                <SelectContent>
                  {targets.map((scene) => (
                    <SelectItem key={scene.id} value={scene.id}>
                      {scene.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {targets.length === 0 ? (
            <p
              className="text-muted-foreground text-xs"
              data-testid="portal-no-targets"
            >
              {t('scenes.portalNoTargets')}
            </p>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="location-portal-label">
              {t('scenes.portalLabel')}
            </Label>
            <Input
              id="location-portal-label"
              data-testid="portal-label"
              value={label}
              maxLength={SCENE_LIMITS.labelChars}
              placeholder={t('scenes.portalLabelPlaceholder')}
              onChange={(event) => {
                setLabel(event.target.value);
                setError(null);
              }}
            />
          </div>

          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="location-portal-x">{t('scenes.portalX')}</Label>
                <Input
                  id="location-portal-x"
                  data-testid="portal-x"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={sourceScene?.grid.cols ?? 0}
                  step={0.5}
                  value={x}
                  disabled={atLimit}
                  onChange={(event) => {
                    setX(event.target.value);
                    setError(null);
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="location-portal-y">{t('scenes.portalY')}</Label>
                <Input
                  id="location-portal-y"
                  data-testid="portal-y"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={sourceScene?.grid.rows ?? 0}
                  step={0.5}
                  value={y}
                  disabled={atLimit}
                  onChange={(event) => {
                    setY(event.target.value);
                    setError(null);
                  }}
                />
              </div>
            </div>
            <p className="text-muted-foreground text-xs">
              {t('scenes.portalPositionHint', {
                cols: sourceScene?.grid.cols ?? 0,
                rows: sourceScene?.grid.rows ?? 0,
              })}
            </p>
          </div>

          {atLimit ? (
            <p className="text-warning text-xs" data-testid="portal-limit">
              {t('scenes.portalLimit', {
                limit: SCENE_LIMITS.portalsPerScene,
              })}
            </p>
          ) : null}
        </div>

        <LayoutErrorAlert notice={error} testId="portal-dialog-error" />

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            disabled={!canSave}
            onClick={() => void submit()}
            data-testid="portal-save"
          >
            {submitting
              ? t('scenes.saving')
              : mode === 'create'
                ? t('scenes.portalAdd')
                : t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
