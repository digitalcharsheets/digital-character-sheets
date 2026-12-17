'use client';

import type { ScenePortalTarget } from '@/components/scene/properties/portals-panel';
import { ScenePropertiesPanel } from '@/components/scene/properties/properties-panel';
import { SceneSettingsPanel } from '@/components/scene/properties/scene-panel';
import { SceneTurnsPanel } from '@/components/scene/properties/turns-panel';
import type { SceneSelection } from '@/components/scene/scene-editor-types';
import type { SceneRosterEntry } from '@/components/scene/scene-roster';
import type { ScenePrimitiveRole, SceneRecord } from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE INSPECTOR ────────────────────────────────────────────
 * Обёртка правой панели редактора: выбирает вкладку (Properties / Scene /
 * Turns) и передаёт ей данные сцены и выбранного объекта. Сами панели живут
 * в `components/scene/properties/`, чтобы монолит не рос снова; состояние
 * выбора и запись остаются у оркестратора (`scene-editor.tsx`).
 */
export function SceneInspector({
  scene,
  partyId,
  selection,
  readOnly,
  active,
  roster,
  locationName,
  portalTargets,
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
  roster: SceneRosterEntry[];
  /** Название локации сцены: её сетка и фон принадлежат локации. */
  locationName?: string;
  /** Сцены той же локации для секции «Переходы» (без самой сцены). */
  portalTargets?: ScenePortalTarget[];
  onSceneChange: (scene: SceneRecord) => void;
  onDeleteSelection: () => void;
  onShowActive: () => void;
  onDeleteScene: () => void;
  onBoolean: (kind: 'merge' | 'subtract', baseId?: string) => void;
  canBoolean: boolean;
  onDuplicate: () => void;
  onApplyRole: (role: ScenePrimitiveRole) => void;
  onMoveLayer: (direction: 'forward' | 'backward') => void;
  /** Черновик отличается от сохранённого: подсказка в инициативе. */
  dirty?: boolean;
  onSave?: () => void;
}) {
  return (
    <aside
      data-testid="scene-inspector"
      className="flex min-h-0 flex-col gap-3 overflow-y-auto"
    >
      {tab === 'scene' ? (
        <SceneSettingsPanel
          scene={scene}
          readOnly={readOnly}
          locationName={locationName}
          portalTargets={portalTargets}
          active={active}
          onSceneChange={onSceneChange}
          onShowActive={onShowActive}
          onDeleteScene={onDeleteScene}
        />
      ) : null}
      {tab === 'initiative' ? (
        <SceneTurnsPanel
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
        <ScenePropertiesPanel
          scene={scene}
          partyId={partyId}
          selection={selection}
          readOnly={readOnly}
          roster={roster}
          onSceneChange={onSceneChange}
          onDeleteSelection={onDeleteSelection}
          onBoolean={onBoolean}
          canBoolean={canBoolean}
          onDuplicate={onDuplicate}
          onApplyRole={onApplyRole}
          onMoveLayer={onMoveLayer}
        />
      ) : null}
    </aside>
  );
}
