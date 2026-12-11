/** Состояние редактора сцены, общее для панелей и канваса. */

export type SceneTool =
  'select' | 'floor' | 'wall' | 'door' | 'water' | 'hazard' | 'label' | 'token';

export type SceneSelection =
  { kind: 'token'; id: string } | { kind: 'primitive'; id: string } | null;
