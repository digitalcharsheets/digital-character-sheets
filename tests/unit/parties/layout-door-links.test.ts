import { describe, expect, it } from 'vitest';

import {
  planAdjacentDoorLinks,
  type DoorLinkPlan,
  type DoorLinkSkipReason,
} from '@/lib/parties/layout-door-links';
import { SCENE_LIMITS, type ScenePortal } from '@/lib/scene';

import {
  DOOR_LINK_A as A,
  DOOR_LINK_B as B,
  DOOR_LINK_C as C,
  DOOR_LINK_D as D,
  doorLinkFillPortals as fillPortals,
  DOOR_LINK_LEFT_DOOR as LEFT_DOOR,
  doorLinkSignature as linkSignature,
  doorLinkPolyline as polylineDoor,
  DOOR_LINK_PORTAL_ID as PORTAL_ID,
  doorLinkRect as rectDoor,
  DOOR_LINK_RIGHT_DOOR as RIGHT_DOOR,
  doorLinkScene as scene,
  doorLinkTouchingPair as touchingPair,
  DOOR_LINK_Z as Z,
} from '@tests/support/door-links-fixtures';

/**
 * Авто-связь соседних дверей: соседство (касание/зазор 1/зазор >1), двери
 * любой формы у общей стороны, сопоставление ближайших дверей с допуском и
 * тай-брейком, пропуск ручных/уже связанных пар и пар без дверей, лимит 20 с
 * учётом запланированного, идемпотентность и детерминированный порядок.
 * Доделывание обратной стороны после частичного сбоя — в
 * `layout-door-links-complete.test.ts`.
 */

function expectSkipped(
  plan: DoorLinkPlan,
  reason: DoorLinkSkipReason,
  target: string = B,
): void {
  expect(plan.links).toEqual([]);
  expect(plan.skipped).toEqual([
    { sourceSceneId: A, targetSceneId: target, reason },
  ]);
}

describe('planAdjacentDoorLinks: соседство и точки порталов', () => {
  it('касание стороной: взаимные порталы в дверях, без label, id po_…', () => {
    const scenes = touchingPair();
    const snapshot = structuredClone(scenes);
    const plan = planAdjacentDoorLinks(scenes);

    expect(plan.skipped).toEqual([]);
    expect(plan.links).toHaveLength(1);
    const [link] = plan.links;
    expect(link.sourceSceneId).toBe(A);
    expect(link.targetSceneId).toBe(B);
    expect(link.portal).toEqual({
      id: link.portal.id,
      targetSceneId: B,
      x: 7.5,
      y: 3,
    });
    expect(link.reversePortal).toEqual({
      id: link.reversePortal.id,
      targetSceneId: A,
      x: 0.5,
      y: 3,
    });
    expect(link.portal.id).toMatch(PORTAL_ID);
    expect(link.reversePortal.id).toMatch(PORTAL_ID);
    expect(link.portal.id).not.toBe(link.reversePortal.id);
    expect('label' in link.portal).toBe(false);
    expect('label' in link.reversePortal).toBe(false);
    // План не мутирует вход: применять его будет UI, а не чистая функция.
    expect(scenes).toEqual(snapshot);
  });

  it('зазор 1 клетка связывает, зазор 2 — уже не соседи и в отчёт не идут', () => {
    const gapOne = [scene(A, 0, 0, [RIGHT_DOOR]), scene(B, 9, 0, [LEFT_DOOR])];
    expect(linkSignature(planAdjacentDoorLinks(gapOne))).toEqual([
      [A, B, 7.5, 3, 0.5, 3],
    ]);

    const gapTwo = [scene(A, 0, 0, [RIGHT_DOOR]), scene(B, 10, 0, [LEFT_DOOR])];
    expect(planAdjacentDoorLinks(gapTwo)).toEqual({ links: [], skipped: [] });
  });

  it('перекрытие по другой оси обязательно; дверь вне общей части стороны не годится', () => {
    const corner = [scene(A, 0, 0, [RIGHT_DOOR]), scene(B, 8, 6, [LEFT_DOOR])];
    expect(planAdjacentDoorLinks(corner)).toEqual({ links: [], skipped: [] });

    // Перекрытие по Y — [4,6], а дверь A на y=1 вне общей стороны.
    const partial = [
      scene(A, 0, 0, [rectDoor('sp_AAAAAAAAA3', 7, 0)]),
      scene(B, 8, 4, [rectDoor('sp_AAAAAAAAA4', 0, 0)]),
    ];
    expectSkipped(planAdjacentDoorLinks(partial), 'no-door');
  });

  it('вертикальные соседи связываются сверху вниз, в том числе с зазором 1', () => {
    const top = rectDoor('sp_AAAAAAAAA5', 3, 5, 2, 1);
    const bottom = rectDoor('sp_AAAAAAAAA6', 3, 0, 2, 1);
    const touching = [scene(A, 0, 0, [top]), scene(B, 0, 6, [bottom])];
    expect(linkSignature(planAdjacentDoorLinks(touching))).toEqual([
      [A, B, 4, 5.5, 4, 0.5],
    ]);

    // Зазор 1 клетка: точка двери B остаётся в локальной сетке своей сцены.
    const gapOne = [scene(A, 0, 0, [top]), scene(B, 0, 7, [bottom])];
    expect(linkSignature(planAdjacentDoorLinks(gapOne))).toEqual([
      [A, B, 4, 5.5, 4, 0.5],
    ]);
  });

  it('каноническое направление: слева → направо независимо от порядка входа', () => {
    const plan = planAdjacentDoorLinks([
      scene(B, 8, 0, [LEFT_DOOR]),
      scene(A, 0, 0, [RIGHT_DOOR]),
    ]);
    expect(linkSignature(plan)).toEqual([[A, B, 7.5, 3, 0.5, 3]]);
  });
});

describe('planAdjacentDoorLinks: отбор и сопоставление дверей', () => {
  it('нет дверей или дверь вдали от границы — no-door; клетка от стороны ещё граница', () => {
    expectSkipped(
      planAdjacentDoorLinks([scene(A, 0, 0, []), scene(B, 8, 0, [LEFT_DOOR])]),
      'no-door',
    );
    // Дверь A в середине зала: до правой стороны 4 клетки.
    expectSkipped(
      planAdjacentDoorLinks([
        scene(A, 0, 0, [rectDoor('sp_AAAAAAAAA7', 3, 2)]),
        scene(B, 8, 0, [LEFT_DOOR]),
      ]),
      'no-door',
    );
    // Габарит в клетке от стороны: ещё граница, портал в точке центра двери.
    const atOne = planAdjacentDoorLinks([
      scene(A, 0, 0, [rectDoor('sp_AAAAAAAAA8', 6, 2)]),
      scene(B, 8, 0, [LEFT_DOOR]),
    ]);
    expect(linkSignature(atOne)).toEqual([[A, B, 6.5, 3, 0.5, 3]]);
    // Дальше клетки — уже не граница.
    expectSkipped(
      planAdjacentDoorLinks([
        scene(A, 0, 0, [rectDoor('sp_AAAAAAAAA9', 5.5, 2)]),
        scene(B, 8, 0, [LEFT_DOOR]),
      ]),
      'no-door',
    );
  });

  it('несколько дверей: одна лучшая пара — ближайшая, при равенстве меньшая координата', () => {
    const nearest = planAdjacentDoorLinks([
      scene(A, 0, 0, [
        rectDoor('sp_AAAAAAAA11', 7, 1),
        rectDoor('sp_AAAAAAAA12', 7, 2.5),
      ]),
      scene(B, 8, 0, [
        rectDoor('sp_AAAAAAAA13', 0, 2),
        rectDoor('sp_AAAAAAAA14', 0, 4),
      ]),
    ]);
    // Центры A: y=2 и y=3.5; центры B: y=3 и y=5. Ближайшая пара 3.5/3.
    expect(linkSignature(nearest)).toEqual([[A, B, 7.5, 3.5, 0.5, 3]]);

    const tie = planAdjacentDoorLinks([
      scene(A, 0, 0, [
        rectDoor('sp_AAAAAAAA15', 7, 1),
        rectDoor('sp_AAAAAAAA16', 7, 2),
      ]),
      scene(B, 8, 0, [
        rectDoor('sp_AAAAAAAA17', 0, 1),
        rectDoor('sp_AAAAAAAA18', 0, 2),
      ]),
    ]);
    // Обе пары на расстоянии 0: берём меньшую координату вдоль стороны (y=2).
    expect(linkSignature(tie)).toEqual([[A, B, 7.5, 2, 0.5, 2]]);
  });

  it('допуск вдоль стороны: разница 1 клетка связывает, больше — no-match', () => {
    const within = planAdjacentDoorLinks([
      scene(A, 0, 0, [rectDoor('sp_AAAAAAAA21', 7, 1)]),
      scene(B, 8, 0, [rectDoor('sp_AAAAAAAA22', 0, 2)]),
    ]);
    // Центры y=2 и y=3: ровно клетка допуска.
    expect(linkSignature(within)).toEqual([[A, B, 7.5, 2, 0.5, 3]]);

    const beyond = planAdjacentDoorLinks([
      scene(A, 0, 0, [rectDoor('sp_AAAAAAAA23', 7, 1)]),
      scene(B, 8, 0, [rectDoor('sp_AAAAAAAA24', 0, 2.5)]),
    ]);
    expectSkipped(beyond, 'no-match');
  });
});

describe('planAdjacentDoorLinks: порталы, лимит и идемпотентность', () => {
  it('ручной/несовпадающий портал в любую сторону — already-linked и не трогается', () => {
    const manual: ScenePortal = {
      id: 'po_AAAAAAAAAA',
      targetSceneId: B,
      x: 2,
      y: 2,
      label: 'Old door',
    };
    const forward = planAdjacentDoorLinks([
      scene(A, 0, 0, [RIGHT_DOOR], { portals: [manual] }),
      scene(B, 8, 0, [LEFT_DOOR]),
    ]);
    expectSkipped(forward, 'already-linked');

    const backward = planAdjacentDoorLinks([
      scene(A, 0, 0, [RIGHT_DOOR]),
      scene(B, 8, 0, [LEFT_DOOR], {
        portals: [{ id: 'po_BBBBBBBBBB', targetSceneId: A, x: 1, y: 1 }],
      }),
    ]);
    expectSkipped(backward, 'already-linked');
  });

  it('ручной портал в несоседнюю сцену паре не мешает', () => {
    const plan = planAdjacentDoorLinks([
      scene(A, 0, 0, [RIGHT_DOOR], {
        portals: [{ id: 'po_CCCCCCCCCC', targetSceneId: Z, x: 2, y: 2 }],
      }),
      scene(B, 8, 0, [LEFT_DOOR]),
      scene(Z, 24, 0),
    ]);
    expect(plan.skipped).toEqual([]);
    expect(linkSignature(plan)).toEqual([[A, B, 7.5, 3, 0.5, 3]]);
  });

  it('лимит 20: 19 — можно, 20 — limit; запланированные пары расходуют запас', () => {
    expect(SCENE_LIMITS.portalsPerScene).toBe(20);
    const nineteen = planAdjacentDoorLinks([
      scene(A, 0, 0, [RIGHT_DOOR], { portals: fillPortals(19) }),
      scene(B, 8, 0, [LEFT_DOOR]),
    ]);
    expect(nineteen.links).toHaveLength(1);
    expectSkipped(
      planAdjacentDoorLinks([
        scene(A, 0, 0, [RIGHT_DOOR], { portals: fillPortals(20) }),
        scene(B, 8, 0, [LEFT_DOOR]),
      ]),
      'limit',
    );
    expectSkipped(
      planAdjacentDoorLinks([
        scene(A, 0, 0, [RIGHT_DOOR]),
        scene(B, 8, 0, [LEFT_DOOR], { portals: fillPortals(20) }),
      ]),
      'limit',
    );

    // A с 19 порталами соседствует с B (справа) и D (снизу): первая пара
    // занимает последний слот, вторая уходит в отчёт как limit.
    const plan = planAdjacentDoorLinks([
      scene(A, 0, 0, [RIGHT_DOOR, rectDoor('sp_AAAAAAAA41', 3, 5, 2, 1)], {
        portals: fillPortals(19),
      }),
      scene(B, 8, 0, [LEFT_DOOR]),
      scene(D, 0, 6, [rectDoor('sp_AAAAAAAA42', 3, 0, 2, 1)]),
    ]);
    expect(linkSignature(plan)).toEqual([[A, B, 7.5, 3, 0.5, 3]]);
    expect(plan.skipped).toEqual([
      { sourceSceneId: A, targetSceneId: D, reason: 'limit' },
    ]);
  });

  it('идемпотентность: повторный план на созданных порталах пуст', () => {
    const first = planAdjacentDoorLinks(touchingPair());
    expect(first.links).toHaveLength(1);
    const [link] = first.links;
    const second = planAdjacentDoorLinks([
      scene(A, 0, 0, [RIGHT_DOOR], { portals: [link.portal] }),
      scene(B, 8, 0, [LEFT_DOOR], { portals: [link.reversePortal] }),
    ]);
    expectSkipped(second, 'already-linked');
  });
});

describe('planAdjacentDoorLinks: детерминированный порядок', () => {
  it('порядок пар пространственный и не зависит от порядка сцен во входе', () => {
    const bottomPolyline = polylineDoor('sp_AAAAAAAA51', [
      { x: 4, y: 6 },
      { x: 4, y: 5 },
    ]);
    const topPolyline = polylineDoor('sp_AAAAAAAA52', [
      { x: 4, y: 0 },
      { x: 4, y: 1 },
    ]);
    const scenes = [
      scene(A, 0, 0, [RIGHT_DOOR, bottomPolyline]),
      scene(B, 8, 0, [LEFT_DOOR]),
      scene(C, 0, 6, [topPolyline]),
    ];
    const forward = planAdjacentDoorLinks(scenes);
    const reversed = planAdjacentDoorLinks([...scenes].reverse());
    // Сначала горизонтальная пара A→B (y=0), затем вертикальная A→C (y=6).
    expect(linkSignature(forward)).toEqual([
      [A, B, 7.5, 3, 0.5, 3],
      [A, C, 4, 5.5, 4, 0.5],
    ]);
    expect(linkSignature(reversed)).toEqual(linkSignature(forward));
    expect(forward.skipped).toEqual([]);
    const ids = forward.links.flatMap((link) => [
      link.portal.id,
      link.reversePortal.id,
    ]);
    expect(new Set(ids).size).toBe(4);
    for (const id of ids) expect(id).toMatch(PORTAL_ID);
  });
});
