'use client';

import {
  BrickWall,
  Circle,
  DoorOpen,
  Hand,
  Maximize2,
  MousePointer2,
  Redo2,
  Square,
  Tag,
  TriangleAlert,
  Undo2,
  UserRound,
  Waves,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

import {
  SCENE_ROLES,
  type SceneTool,
} from '@/components/scene/scene-editor-types';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import type { ScenePrimitiveRole } from '@/lib/scene';
import { cn } from '@/lib/utils';

/**
 * Инструменты канваса: выбор, геометрия (прямоугольник, эллипс, полигон,
 * линия), метка и токен. Роль поверхности — отдельная группа: мастер сначала
 * выбирает, «что это» (пол/стена/вода/…), затем рисует; у выбранной фигуры
 * роль можно сменить в инспекторе, не перерисовывая её.
 */
const TOOLS: Array<{
  id: SceneTool;
  icon: typeof Square;
  label:
    | 'scenes.toolSelect'
    | 'scenes.toolHand'
    | 'scenes.toolRect'
    | 'scenes.toolEllipse'
    | 'scenes.toolPolygon'
    | 'scenes.toolLine'
    | 'scenes.toolLabel'
    | 'scenes.toolToken';
}> = [
  { id: 'select', icon: MousePointer2, label: 'scenes.toolSelect' },
  { id: 'hand', icon: Hand, label: 'scenes.toolHand' },
  { id: 'rect', icon: Square, label: 'scenes.toolRect' },
  { id: 'ellipse', icon: Circle, label: 'scenes.toolEllipse' },
  { id: 'polygon', icon: TriangleAlert, label: 'scenes.toolPolygon' },
  { id: 'line', icon: Waves, label: 'scenes.toolLine' },
  { id: 'label', icon: Tag, label: 'scenes.toolLabel' },
  { id: 'token', icon: UserRound, label: 'scenes.toolToken' },
];

const ROLE_META: Record<
  ScenePrimitiveRole,
  {
    icon: typeof Square;
    label:
      | 'scenes.roleFloor'
      | 'scenes.roleWall'
      | 'scenes.roleDoor'
      | 'scenes.roleWater'
      | 'scenes.roleHazard'
      | 'scenes.roleDecor';
  }
> = {
  floor: { icon: Square, label: 'scenes.roleFloor' },
  wall: { icon: BrickWall, label: 'scenes.roleWall' },
  door: { icon: DoorOpen, label: 'scenes.roleDoor' },
  water: { icon: Waves, label: 'scenes.roleWater' },
  hazard: { icon: TriangleAlert, label: 'scenes.roleHazard' },
  decor: { icon: Circle, label: 'scenes.roleDecor' },
};

interface SceneToolbarProps {
  tool: SceneTool;
  role: ScenePrimitiveRole;
  onToolChange: (tool: SceneTool) => void;
  onRoleChange: (role: ScenePrimitiveRole) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomFit: () => void;
  readOnly?: boolean;
}

export function SceneToolbar({
  tool,
  role,
  onToolChange,
  onRoleChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomFit,
  readOnly = false,
}: SceneToolbarProps) {
  const { t } = useTranslation();

  return (
    <div className="border-border bg-card flex flex-col gap-1 rounded-lg border p-1.5">
      <div
        role="toolbar"
        aria-label={t('scenes.title')}
        className="flex flex-wrap items-center gap-1"
      >
        {TOOLS.map(({ id, icon: Icon, label }) => (
          <Button
            key={id}
            type="button"
            variant={tool === id ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={tool === id}
            disabled={readOnly}
            onClick={() => onToolChange(id)}
            className={cn('gap-1.5', tool === id && 'font-semibold')}
          >
            <Icon className="h-4 w-4" aria-hidden />
            <span className="hidden sm:inline">{t(label)}</span>
          </Button>
        ))}
        <span className="bg-border mx-1 h-6 w-px" aria-hidden />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={readOnly || !canUndo}
          onClick={onUndo}
          aria-label={t('scenes.undo')}
          title={t('scenes.undo')}
        >
          <Undo2 className="h-4 w-4" aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={readOnly || !canRedo}
          onClick={onRedo}
          aria-label={t('scenes.redo')}
          title={t('scenes.redo')}
        >
          <Redo2 className="h-4 w-4" aria-hidden />
        </Button>
        <span className="bg-border mx-1 h-6 w-px" aria-hidden />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={readOnly}
          onClick={onZoomOut}
          aria-label={t('scenes.zoomOut')}
          title={t('scenes.zoomOut')}
        >
          <ZoomOut className="h-4 w-4" aria-hidden />
        </Button>
        <span className="text-muted-foreground w-10 text-center text-[11px] tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={readOnly}
          onClick={onZoomIn}
          aria-label={t('scenes.zoomIn')}
          title={t('scenes.zoomIn')}
        >
          <ZoomIn className="h-4 w-4" aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={readOnly}
          onClick={onZoomFit}
          aria-label={t('scenes.zoomFit')}
          title={t('scenes.zoomFit')}
        >
          <Maximize2 className="h-4 w-4" aria-hidden />
        </Button>
      </div>
      <div
        role="group"
        aria-label={t('scenes.roleLabel')}
        className="border-border/60 flex flex-wrap items-center gap-1 border-t pt-1"
      >
        <span className="text-muted-foreground px-1 text-[11px] uppercase">
          {t('scenes.roleLabel')}
        </span>
        {SCENE_ROLES.map((item) => {
          const meta = ROLE_META[item];
          const Icon = meta.icon;
          return (
            <Button
              key={item}
              type="button"
              variant={role === item ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={role === item}
              disabled={readOnly}
              onClick={() => onRoleChange(item)}
              className="gap-1"
              title={t(meta.label)}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden />
              <span className="hidden md:inline">{t(meta.label)}</span>
            </Button>
          );
        })}
      </div>
    </div>
  );
}
