'use client';

import type { ScenePortalTarget } from '@/components/scene/properties/portals-panel';
import { ScenePropertiesPanel } from '@/components/scene/properties/properties-panel';
import { SceneSettingsPanel } from '@/components/scene/properties/scene-panel';
import { SceneTurnsPanel } from '@/components/scene/properties/turns-panel';
import type {
  ScenePanelTab,
  SceneSelection,
} from '@/components/scene/scene-editor-types';
import { SceneLayersPanel } from '@/components/scene/scene-layers-panel';
import type { SceneRosterEntry } from '@/components/scene/scene-roster';
import type { ScenePrimitiveRole, SceneRecord } from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE INSPECTOR ────────────────────────────────────────────
 * Обёртка правой панели редактора: выбирает вкладку (Properties / Layers /
 * Scene / Turns) и передаёт ей данные сцены и выбранного объекта. Сами панели
 * живут в `components/scene/`, чтобы монолит не рос снова; состояние выбора
 * и запись остаются у оркестратора (`scene-editor.tsx`). Вкладка «Слои» —
 * плоский z-порядок с группами-блоками и токенами; выбор из неё идёт в то же
 * `onSelectionChange`, что и у канваса.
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
  onGroupSelection,
  onUngroupSelection,
  onSelectionChange,
  onCopySelection,
  onPasteSelection,
  onExport,
  onDuplicateScene,
  onSaveTemplate,
  dirty,
  onSave,
  tab = 'properties',
}: {
  scene: SceneRecord;
  partyId: string;
  /** Какая вкладка панели видна в полноэкранном редакторе. */
  tab?: ScenePanelTab;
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
  /** Группировка/разгруппировка токенов и фигур из инспектора. */
  onGroupSelection?: () => void;
  onUngroupSelection?: () => void;
  /** Выбор строки в панели слоёв синхронизируется с канвасом. */
  onSelectionChange: (selection: SceneSelection) => void;
  onCopySelection: () => void;
  onPasteSelection: () => void;
  onExport: () => void;
  onDuplicateScene: () => void;
  onSaveTemplate: () => void;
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
          onExport={onExport}
          onDuplicateScene={onDuplicateScene}
          onSaveTemplate={onSaveTemplate}
        />
      ) : null}
      {tab === 'layers' ? (
        <SceneLayersPanel
          scene={scene}
          selection={selection}
          readOnly={readOnly}
          onSceneChange={onSceneChange}
          onSelect={onSelectionChange}
          onCopySelection={onCopySelection}
          onPasteSelection={onPasteSelection}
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
          onGroupSelection={onGroupSelection}
          onUngroupSelection={onUngroupSelection}
          onSelectionChange={onSelectionChange}
        />
      ) : null}
    </aside>
  );
}
