import type {
  DoorLinkPlan,
  DoorLinkScene,
} from '@/lib/parties/layout-door-links';
import type {
  SceneGrid,
  ScenePoint,
  ScenePortal,
  ScenePrimitive,
  SceneShapePrimitive,
} from '@/lib/scene';

/**
 * ─── LANDMARK: DOOR LINKS PLAN FIXTURES ───────────────────────────────────
 * Общие фикстуры юнит-тестов авто-связи дверей: сцены 8×6 в ряд, двери у
 * обращённых сторон, порталы-заполнители до лимита и подпись плана.
 * Правила соседства/допуска, лимит и доделывание обратной стороны живут в
 * `layout-door-links.test.ts` и `layout-door-links-complete.test.ts`.
 */

export const DOOR_LINK_GRID: SceneGrid = {
  cols: 8,
  rows: 6,
  unit: 'ft',
  size: 5,
};
export const DOOR_LINK_A = 'sc_AAAAAAAAAA';
export const DOOR_LINK_B = 'sc_BBBBBBBBBB';
export const DOOR_LINK_C = 'sc_CCCCCCCCCC';
export const DOOR_LINK_D = 'sc_DDDDDDDDDD';
export const DOOR_LINK_Z = 'sc_ZZZZZZZZZZ';
export const DOOR_LINK_PORTAL_ID = /^po_[0-9A-HJKMNP-TV-Z]{10}$/;

export function doorLinkScene(
  id: string,
  x: number,
  y: number,
  primitives: readonly ScenePrimitive[] = [],
  extra: { grid?: SceneGrid; portals?: ScenePortal[] } = {},
): DoorLinkScene {
  return {
    id,
    grid: extra.grid ?? DOOR_LINK_GRID,
    placement: { x, y },
    primitives,
    ...(extra.portals === undefined ? {} : { portals: extra.portals }),
  };
}

export function doorLinkRect(
  id: string,
  x: number,
  y: number,
  w = 1,
  h = 2,
): SceneShapePrimitive {
  return { id, kind: 'rect', role: 'door', opacity: 1, x, y, w, h };
}

export function doorLinkPolyline(
  id: string,
  points: ScenePoint[],
): SceneShapePrimitive {
  return { id, kind: 'polyline', role: 'door', opacity: 1, points };
}

export const DOOR_LINK_RIGHT_DOOR = doorLinkRect('sp_AAAAAAAAA1', 7, 2);
export const DOOR_LINK_LEFT_DOOR = doorLinkRect('sp_AAAAAAAAA2', 0, 2);

/** Горизонтальная пара: A слева, B справа вплотную, двери напротив. */
export function doorLinkTouchingPair(): DoorLinkScene[] {
  return [
    doorLinkScene(DOOR_LINK_A, 0, 0, [DOOR_LINK_RIGHT_DOOR]),
    doorLinkScene(DOOR_LINK_B, 8, 0, [DOOR_LINK_LEFT_DOOR]),
  ];
}

/** N порталов сцены в дальнюю сцену Z: занимает лимит, не связывая A-B. */
export function doorLinkFillPortals(count: number): ScenePortal[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `po_${String(index).padStart(10, '0')}`,
    targetSceneId: DOOR_LINK_Z,
    x: 1,
    y: 1,
  }));
}

export function doorLinkSignature(plan: DoorLinkPlan) {
  return plan.links.map((link) => [
    link.sourceSceneId,
    link.targetSceneId,
    link.portal.x,
    link.portal.y,
    link.reversePortal.x,
    link.reversePortal.y,
  ]);
}
