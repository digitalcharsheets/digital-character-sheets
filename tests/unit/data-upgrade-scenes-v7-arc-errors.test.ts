import { describe, it } from 'vitest';

import {
  BASELINE_SCENE_ID,
  makeSceneV7,
} from '@tests/support/data-upgrade-fixtures';
import { setupSceneMigrationHarness } from '@tests/support/data-upgrade-harness';
import {
  expectSceneRefused,
  sceneWithV7Primitives,
} from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Битый v7 `arc` (радиусы, углы, closed/width, сетка, points/holes, groupId) и
 * локальные инварианты порталов v7 (locationId, самоцель, шаг 0.5, подпись).
 * Ошибка — без записи и без `.bak`.
 */

const harness = setupSceneMigrationHarness();

function arcV7(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'sp_0000000012',
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    cx: 12,
    cy: 8,
    rx: 4,
    ry: 3,
    start: 20,
    end: 200,
    closed: false,
    width: 0.5,
    ...overrides,
  };
}

describe('v7: arc и локальные инварианты порталов', () => {
  it.each([
    ['нет cx', arcV7({ cx: undefined }), 'arc.cx должен быть числом'],
    ['rx NaN', arcV7({ rx: Number.NaN }), 'arc.rx должен быть числом'],
    ['rx=0', arcV7({ rx: 0 }), 'arc.rx/ry должны быть > 0'],
    ['ry<0', arcV7({ ry: -1 }), 'arc.rx/ry должны быть > 0'],
    [
      'start=360',
      arcV7({ start: 360, end: 400 }),
      'arc.start вне диапазона [0, 360)',
    ],
    ['start<0', arcV7({ start: -1 }), 'arc.start вне диапазона [0, 360)'],
    [
      'end=start',
      arcV7({ start: 20, end: 20 }),
      'arc.end должен быть больше start',
    ],
    [
      'end>=start+360',
      arcV7({ start: 20, end: 380 }),
      'arc.end должен быть больше start',
    ],
    [
      'closed не булев',
      arcV7({ closed: 'yes' }),
      'arc.closed должен быть булевым',
    ],
    ['closed+width', arcV7({ closed: true }), 'width недопустим у closed arc'],
    ['open width 0', arcV7({ width: 0 }), 'arc.width вне диапазона'],
    ['open width 3', arcV7({ width: 3 }), 'arc.width вне диапазона'],
    ['выходит за сетку', arcV7({ cx: 23 }), 'arc выходит за сетку'],
    [
      'points у arc',
      arcV7({ points: [] }),
      'points/holes не поддерживаются у arc',
    ],
    [
      'holes у arc',
      arcV7({ holes: [] }),
      'points/holes не поддерживаются у arc',
    ],
    ['битый groupId', arcV7({ groupId: 'bad' }), 'groupId невалиден'],
  ] as Array<[string, Record<string, unknown>, string]>)(
    'v7 arc (%s) — ошибка «сцена v7 невалидна»',
    (_label, primitive, expected) => {
      expectSceneRefused(harness, sceneWithV7Primitives([primitive]), expected);
    },
  );

  it('v7: порталы без locationId, в саму сцену, не по шагу 0.5 и с пустой подписью', () => {
    const portalAt = (overrides: Record<string, unknown> = {}) => [
      {
        id: 'po_0000000001',
        targetSceneId: 'sc_0000000002',
        x: 2,
        y: 2,
        label: 'Выход',
        ...overrides,
      },
    ];
    expectSceneRefused(
      harness,
      {
        ...makeSceneV7({ locationId: undefined, portals: portalAt() }),
        primitives: [],
      },
      'portals допустимы только у сцены с locationId',
    );
    expectSceneRefused(
      harness,
      {
        ...makeSceneV7({
          id: BASELINE_SCENE_ID,
          locationId: 'loc_0000000001',
          portals: portalAt({ targetSceneId: BASELINE_SCENE_ID }),
        }),
        primitives: [],
      },
      'портал ведёт в саму сцену',
    );
    expectSceneRefused(
      harness,
      {
        ...makeSceneV7({
          locationId: 'loc_0000000001',
          portals: portalAt({ x: 1.3 }),
        }),
        primitives: [],
      },
      'x вне сетки или не по шагу 0.5',
    );
    expectSceneRefused(
      harness,
      {
        ...makeSceneV7({
          locationId: 'loc_0000000001',
          portals: portalAt({ label: '   ' }),
        }),
        primitives: [],
      },
      'label пуст',
    );
  });
});
