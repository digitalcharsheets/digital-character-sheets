import { describe, expect, it } from 'vitest';

import {
  planAdjacentDoorLinks,
  type DoorLinkPlan,
} from '@/lib/parties/layout-door-links';
import type { ScenePortal } from '@/lib/scene';

import {
  DOOR_LINK_A as A,
  DOOR_LINK_B as B,
  DOOR_LINK_D as D,
  doorLinkFillPortals as fillPortals,
  DOOR_LINK_LEFT_DOOR as LEFT_DOOR,
  DOOR_LINK_PORTAL_ID as PORTAL_ID,
  doorLinkRect as rectDoor,
  DOOR_LINK_RIGHT_DOOR as RIGHT_DOOR,
  doorLinkScene as scene,
  DOOR_LINK_Z as Z,
} from '@tests/support/door-links-fixtures';

/**
 * Авто-связь дверей: доделывание обратной стороны после частичного сбоя.
 * Пара с ровно одним прямым авто-порталом (без подписи) в точке двери A и
 * без обратного не пропускается как `already-linked`, а добавляет только
 * обратный портал (`mode: 'complete'`); существующий не переписывается.
 * Ручной/несовпадающий портал, обратный портал или несколько порталов между
 * сценами остаются `already-linked`; лимит 20 и идемпотентность сохранены.
 */

/** Прямой авто-портал A→B в точке правой двери A (7.5, 3). */
const FORWARD: ScenePortal = {
  id: 'po_FWDAAAAA01',
  targetSceneId: B,
  x: 7.5,
  y: 3,
};

function planForwardOnly(): DoorLinkPlan {
  return planAdjacentDoorLinks([
    scene(A, 0, 0, [RIGHT_DOOR], { portals: [FORWARD] }),
    scene(B, 8, 0, [LEFT_DOOR]),
  ]);
}

function expectAlreadyLinked(plan: DoorLinkPlan): void {
  expect(plan.links).toEqual([]);
  expect(plan.skipped).toEqual([
    { sourceSceneId: A, targetSceneId: B, reason: 'already-linked' },
  ]);
}

describe('planAdjacentDoorLinks: доделывание обратной стороны', () => {
  it('прямой авто-портал сохранён, обратного нет — добавляется только обратный', () => {
    const scenes = [
      scene(A, 0, 0, [RIGHT_DOOR], { portals: [FORWARD] }),
      scene(B, 8, 0, [LEFT_DOOR]),
    ];
    const snapshot = structuredClone(scenes);
    const plan = planAdjacentDoorLinks(scenes);

    expect(plan.skipped).toEqual([]);
    expect(plan.links).toHaveLength(1);
    const [link] = plan.links;
    expect(link.mode).toBe('complete');
    expect(link.sourceSceneId).toBe(A);
    expect(link.targetSceneId).toBe(B);
    // Существующий прямой портал возвращается копией; его id и якорь не меняются.
    expect(link.portal).toEqual(FORWARD);
    expect(link.portal).not.toBe(FORWARD);
    expect(link.reversePortal).toEqual({
      id: link.reversePortal.id,
      targetSceneId: A,
      x: 0.5,
      y: 3,
    });
    expect(link.reversePortal.id).toMatch(PORTAL_ID);
    expect(link.reversePortal.id).not.toBe(FORWARD.id);
    expect(scenes).toEqual(snapshot);
  });

  it('повтор после доделывания: оба портала на месте — already-linked', () => {
    const [link] = planForwardOnly().links;
    const plan = planAdjacentDoorLinks([
      scene(A, 0, 0, [RIGHT_DOOR], { portals: [link.portal] }),
      scene(B, 8, 0, [LEFT_DOOR], { portals: [link.reversePortal] }),
    ]);
    expectAlreadyLinked(plan);
  });

  it('ручной (с подписью) и несовпадающий портал — already-linked, не трогаем', () => {
    // Ручной переход в точке двери: подпись отличает его от авто-портала.
    expectAlreadyLinked(
      planAdjacentDoorLinks([
        scene(A, 0, 0, [RIGHT_DOOR], {
          portals: [{ ...FORWARD, label: 'Old passage' }],
        }),
        scene(B, 8, 0, [LEFT_DOOR]),
      ]),
    );
    // Другой якорь в той же сцене и с той же целью.
    expectAlreadyLinked(
      planAdjacentDoorLinks([
        scene(A, 0, 0, [RIGHT_DOOR], {
          portals: [{ ...FORWARD, x: 2, y: 2 }],
        }),
        scene(B, 8, 0, [LEFT_DOOR]),
      ]),
    );
    // Другое ребро: вторая дверь на той же стороне; лучшая пара — первая.
    expectAlreadyLinked(
      planAdjacentDoorLinks([
        scene(A, 0, 0, [RIGHT_DOOR, rectDoor('sp_AAAAAAAAA3', 7, 4)], {
          portals: [{ ...FORWARD, y: 5 }],
        }),
        scene(B, 8, 0, [LEFT_DOOR, rectDoor('sp_AAAAAAAAA4', 0, 4)]),
      ]),
    );
    // Есть только обратный портал — прямой не досоздаём.
    expectAlreadyLinked(
      planAdjacentDoorLinks([
        scene(A, 0, 0, [RIGHT_DOOR]),
        scene(B, 8, 0, [LEFT_DOOR], {
          portals: [{ id: 'po_BBBBBBBBB1', targetSceneId: A, x: 0.5, y: 3 }],
        }),
      ]),
    );
    // Обратный портал вместе с прямым — пара уже целая.
    expectAlreadyLinked(
      planAdjacentDoorLinks([
        scene(A, 0, 0, [RIGHT_DOOR], { portals: [FORWARD] }),
        scene(B, 8, 0, [LEFT_DOOR], {
          portals: [{ id: 'po_BBBBBBBBB2', targetSceneId: A, x: 0.5, y: 3 }],
        }),
      ]),
    );
    // Второй портал A→B (даже несовпадающий) — «ровно один» не выполняется.
    expectAlreadyLinked(
      planAdjacentDoorLinks([
        scene(A, 0, 0, [RIGHT_DOOR], {
          portals: [
            FORWARD,
            { id: 'po_BBBBBBBBB3', targetSceneId: B, x: 2, y: 2 },
          ],
        }),
        scene(B, 8, 0, [LEFT_DOOR]),
      ]),
    );
    // Портал есть, но дверей у общей стороны нет — причину не меняем.
    expectAlreadyLinked(
      planAdjacentDoorLinks([
        scene(A, 0, 0, [], { portals: [FORWARD] }),
        scene(B, 8, 0, [LEFT_DOOR]),
      ]),
    );
  });

  it('портал в несоседнюю сцену не мешает доделыванию', () => {
    const plan = planAdjacentDoorLinks([
      scene(A, 0, 0, [RIGHT_DOOR], {
        portals: [
          FORWARD,
          { id: 'po_CCCCCCCCCC', targetSceneId: Z, x: 2, y: 2 },
        ],
      }),
      scene(B, 8, 0, [LEFT_DOOR]),
      scene(Z, 24, 0),
    ]);
    expect(plan.skipped).toEqual([]);
    expect(plan.links).toHaveLength(1);
    expect(plan.links[0].mode).toBe('complete');
  });

  it('лимит 20: доделыванию нужен слот только в целевой сцене', () => {
    // Целевая сцена заполнена — обратный портал добавить некуда.
    const targetFull = planAdjacentDoorLinks([
      scene(A, 0, 0, [RIGHT_DOOR], { portals: [FORWARD] }),
      scene(B, 8, 0, [LEFT_DOOR], { portals: fillPortals(20) }),
    ]);
    expect(targetFull.links).toEqual([]);
    expect(targetFull.skipped).toEqual([
      { sourceSceneId: A, targetSceneId: B, reason: 'limit' },
    ]);

    // Целевая сцена на 19 — последний слот ещё есть.
    const targetAlmost = planAdjacentDoorLinks([
      scene(A, 0, 0, [RIGHT_DOOR], { portals: [FORWARD] }),
      scene(B, 8, 0, [LEFT_DOOR], { portals: fillPortals(19) }),
    ]);
    expect(targetAlmost.skipped).toEqual([]);
    expect(targetAlmost.links).toHaveLength(1);
    expect(targetAlmost.links[0].mode).toBe('complete');

    // Исходная сцена на пределе (20 вместе с прямым), но добавляем не в неё.
    const sourceFull = planAdjacentDoorLinks([
      scene(A, 0, 0, [RIGHT_DOOR], {
        portals: [FORWARD, ...fillPortals(19)],
      }),
      scene(B, 8, 0, [LEFT_DOOR]),
    ]);
    expect(sourceFull.skipped).toEqual([]);
    expect(sourceFull.links).toHaveLength(1);
    expect(sourceFull.links[0].mode).toBe('complete');
  });

  it('доделывание не расходует слот исходной сцены для следующей пары', () => {
    const plan = planAdjacentDoorLinks([
      scene(A, 0, 0, [RIGHT_DOOR, rectDoor('sp_AAAAAAAAA5', 3, 5, 2, 1)], {
        portals: [FORWARD, ...fillPortals(18)],
      }),
      scene(B, 8, 0, [LEFT_DOOR]),
      scene(D, 0, 6, [rectDoor('sp_AAAAAAAAA6', 3, 0, 2, 1)]),
    ]);
    // A: 19 порталов (18 заполнителей + прямой); доделывание A–B не тратит
    // слот A, поэтому новая пара A–D ещё помещается.
    expect(
      plan.links.map((link) => [
        link.sourceSceneId,
        link.targetSceneId,
        link.mode,
      ]),
    ).toEqual([
      [A, B, 'complete'],
      [A, D, 'pair'],
    ]);
    expect(plan.skipped).toEqual([]);
  });
});
