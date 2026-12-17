import { vi } from 'vitest';

import {
  canBoolean as canBooleanOp,
  primitiveIdsOf,
  type SceneRecord,
  type SceneSelection,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE PROPERTIES TEST PROPS ────────────────────────────────
 * Общие пропсы для тестов панели свойств сцены: выделение и полный набор
 * пропсов `ScenePropertiesPanel`, чтобы тестовые файлы не копировали эту
 * обвязку (`dedupe:check`). Только для тестов.
 */

export function selection(...ids: string[]): SceneSelection {
  return { kind: 'primitive', ids };
}

export function panelProps({
  targetScene,
  value,
  readOnly = false,
  onBoolean = vi.fn(),
}: {
  targetScene: SceneRecord;
  value: SceneSelection;
  readOnly?: boolean;
  onBoolean?: (kind: 'merge' | 'subtract', baseId?: string) => void;
}) {
  return {
    scene: targetScene,
    partyId: 'p_TEST',
    selection: value,
    readOnly,
    roster: [],
    onSceneChange: vi.fn(),
    onDeleteSelection: vi.fn(),
    onBoolean,
    canBoolean: canBooleanOp(targetScene, primitiveIdsOf(value)),
    onDuplicate: vi.fn(),
    onApplyRole: vi.fn(),
    onMoveLayer: vi.fn(),
  };
}
