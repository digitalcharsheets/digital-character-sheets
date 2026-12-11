'use client';

import {
  BrickWall,
  DoorOpen,
  MousePointer2,
  Redo2,
  Square,
  Tag,
  TriangleAlert,
  Undo2,
  UserRound,
  Waves,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { cn } from '@/lib/utils';

import type { SceneTool } from './scene-editor-types';

/** Инструменты канваса: выбор, шесть примитивов и токен. */
const TOOLS: Array<{
  id: SceneTool;
  icon: typeof Square;
  label:
    | 'scenes.toolSelect'
    | 'scenes.toolFloor'
    | 'scenes.toolWall'
    | 'scenes.toolDoor'
    | 'scenes.toolWater'
    | 'scenes.toolHazard'
    | 'scenes.toolLabel'
    | 'scenes.toolToken';
}> = [
  { id: 'select', icon: MousePointer2, label: 'scenes.toolSelect' },
  { id: 'floor', icon: Square, label: 'scenes.toolFloor' },
  { id: 'wall', icon: BrickWall, label: 'scenes.toolWall' },
  { id: 'door', icon: DoorOpen, label: 'scenes.toolDoor' },
  { id: 'water', icon: Waves, label: 'scenes.toolWater' },
  { id: 'hazard', icon: TriangleAlert, label: 'scenes.toolHazard' },
  { id: 'label', icon: Tag, label: 'scenes.toolLabel' },
  { id: 'token', icon: UserRound, label: 'scenes.toolToken' },
];

interface SceneToolbarProps {
  tool: SceneTool;
  onToolChange: (tool: SceneTool) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  readOnly?: boolean;
}

export function SceneToolbar({
  tool,
  onToolChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  readOnly = false,
}: SceneToolbarProps) {
  const { t } = useTranslation();

  return (
    <div
      role="toolbar"
      aria-label={t('scenes.title')}
      className="border-border bg-card flex flex-wrap items-center gap-1 rounded-lg border p-1.5"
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
    </div>
  );
}
