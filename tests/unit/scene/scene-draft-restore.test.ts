import { describe, expect, it } from 'vitest';

import { restoreSceneDraft } from '@/components/scene/scene-draft-upgrade';
import type { ScenePathPrimitive } from '@/lib/scene';

import {
  cubic,
  line,
  openContour,
  pt,
  testArc,
  testToken,
  v6Path,
} from '@tests/support/curve-validation-shapes';
import {
  DRAFT_BASE as BASE,
  draftV,
  dropped,
  LEGACY_RECT,
  MATRIX_RECT,
  noTexture,
  noVersion,
  OFF_GRID_ARC,
  OFF_GRID_PATH,
  DRAFT_PARTY as PARTY,
  restored,
  SERVER_UPDATED_AT,
} from '@tests/support/scene-draft-fixtures';

/**
 * Восстановление черновика сцены через upgrade-цепочку и применимость к
 * серверной ревизии: v5–v8→v10, v9→v10, текущий v10, будущий v11,
 * `legacy`-геометрия без снапа, `matrix`/`texture`/токен-группы не теряются
 * молча. Хранилище в памяти и исходы `restored`/`dropped` — в
 * `tests/support/scene-draft-fixtures.ts`.
 */

describe('restoreSceneDraft: upgrade и применимость', () => {
  it('v10: применяются правки, token.groupId сохраняется, черновик расходуется', () => {
    const outcome = restored(
      draftV(10, {
        name: 'Draft v10',
        texture: 'soft',
        rev: 1,
        tokens: [
          testToken({ id: 'tk_AAAAAAAAAA', groupId: 'grp_AAAAAAAAAA' }),
          testToken({ id: 'tk_BBBBBBBBBB', groupId: 'grp_AAAAAAAAAA' }),
        ],
      }),
    );
    expect(outcome.upgradedFrom).toBeNull();
    expect(outcome.scene).toMatchObject({
      v: 10,
      texture: 'soft',
      name: 'Draft v10',
      rev: 1,
    });
    expect(outcome.scene.tokens.map((token) => token.groupId)).toEqual([
      'grp_AAAAAAAAAA',
      'grp_AAAAAAAAAA',
    ]);
  });

  it('v9 → v10: тождественный upgrade, texture и правки целы', () => {
    const outcome = restored(
      draftV(9, { name: 'Draft v9', texture: 'soft', rev: 1 }),
    );
    expect(outcome.upgradedFrom).toBe(9);
    expect(outcome.scene).toMatchObject({
      v: 10,
      texture: 'soft',
      name: 'Draft v9',
      rev: 1,
    });
  });

  it.each([
    [5, 5],
    [6, 6],
    [7, 7],
    [8, 8],
    [9, 9],
  ])('v%i → v10: upgradedFrom и texture off', (version, expectedFrom) => {
    const outcome = restored(draftV(version, { name: `Draft v${version}` }));
    expect(outcome).toMatchObject({ upgradedFrom: expectedFrom });
    expect(outcome.scene).toMatchObject({
      v: 10,
      texture: 'off',
      name: `Draft v${version}`,
    });
  });

  it('v6: path конвертируется в контуры, v8: matrix сохраняется', () => {
    const v6 = restored(draftV(6, { primitives: [v6Path({ width: 0.5 })] }));
    const path = v6.scene.primitives[0] as ScenePathPrimitive;
    expect(path.contours[0].segments).toHaveLength(2);
    expect(v6.scene.primitives[0]).not.toHaveProperty('points');

    const v8 = restored(
      draftV(8, { primitives: [MATRIX_RECT], tokens: [testToken()] }),
    );
    expect(v8.scene.primitives[0].matrix).toEqual([1, 0, 0, 1, 0.5, 0.5]);
  });

  it('legacy-геометрия не снапится: off-grid arc/path и rect', () => {
    const arc = testArc({
      cx: 8.5,
      cy: 8.25,
      rx: 3.1,
      ry: 2.9,
      start: 10.5,
      end: 200.25,
    });
    const path = {
      ...OFF_GRID_PATH,
      contours: [
        openContour(
          [line(4.37, 2.63), cubic(5.14, 1.27, 6.83, 1.91, 7.29, 2.44)],
          pt(1.23, 1.47),
        ),
      ],
    };
    const outcome = restored(
      draftV(7, { primitives: [arc, path, LEGACY_RECT] }),
    );
    expect(outcome.scene.primitives[0]).toMatchObject({
      kind: 'arc',
      cx: 8.5,
      cy: 8.25,
      rx: 3.1,
      ry: 2.9,
    });
    const migrated = outcome.scene.primitives[1] as ScenePathPrimitive;
    expect(migrated.contours[0].start).toEqual(pt(1.23, 1.47));
    expect(migrated.contours[0].segments[0]).toEqual(line(4.37, 2.63));
    expect(migrated.contours[0].segments[1]).toEqual(
      cubic(5.14, 1.27, 6.83, 1.91, 7.29, 2.44),
    );
    expect(outcome.scene.primitives[2]).toMatchObject({ kind: 'rect', x: 1.3 });
  });

  it('off-grid arc/path из общей фикстуры тоже читаются без снапа', () => {
    const outcome = restored(
      draftV(7, { primitives: [OFF_GRID_ARC, OFF_GRID_PATH] }),
    );
    expect(outcome.scene.primitives[0]).toMatchObject({
      kind: 'arc',
      cx: 8.5,
      cy: 8.25,
      rx: 3.1,
      ry: 2.9,
    });
    const [contour] = (outcome.scene.primitives[1] as ScenePathPrimitive)
      .contours;
    expect(contour.segments[2]).toMatchObject({ type: 'A', rx: 1.13 });
  });

  it('id/rev/updatedAt берутся у серверной сцены', () => {
    const record = {
      ...BASE,
      rev: 1,
      updatedAt: SERVER_UPDATED_AT,
    };
    const outcome = restored(
      draftV(8, { name: 'Draft', updatedAt: '2026-12-10T00:00:00.000Z' }),
      record,
    );
    expect(outcome.scene).toMatchObject({
      id: BASE.id,
      rev: 1,
      updatedAt: record.updatedAt,
      name: 'Draft',
    });
  });

  it.each([
    ['rev mismatch', draftV(10, { rev: 2 })],
    ['rev mismatch в v7', draftV(7, { rev: 9 })],
  ])('%s → outdated и сброс', (_name, draft) => {
    dropped(draft, 'outdated');
  });

  it('id mismatch → outdated: черновик чужой сцены не применяется', () => {
    dropped(draftV(10, { id: 'sc_BBBBBBBBBB', rev: 1 }), 'outdated');
  });

  it.each([
    ['битый JSON', '{не json'],
    ['нет v', noVersion()],
    ['v строкой', draftV(10, { v: '10' })],
    ['v10 с чужим texture', draftV(10, { texture: 'neon' })],
    ['v10 без texture', noTexture()],
    ['v9 с чужим texture', draftV(9, { texture: 'neon' })],
    ['v9 без texture', noTexture(9)],
    [
      'v9 с token.groupId',
      draftV(9, {
        tokens: [
          testToken({ groupId: 'grp_AAAAAAAAAA' }),
          testToken({ id: 'tk_BBBBBBBBBB', groupId: 'grp_AAAAAAAAAA' }),
        ],
      }),
    ],
    ['v10 с matrix на сцене', draftV(10, { matrix: [1, 0, 0, 1, 0, 0] })],
    [
      'v7 с matrix',
      draftV(7, { primitives: [{ ...testArc(), matrix: [1, 0, 0, 1, 0, 0] }] }),
    ],
    ['v8 с texture', draftV(8, { texture: 'soft' })],
    ['v6 с texture', draftV(6, { texture: 'off' })],
  ])('%s → corrupt и сброс', (_name, draft) => {
    dropped(draft, 'corrupt');
  });

  it('v4 → unsupported, v11 → future; запись сброшена', () => {
    dropped(draftV(4), 'unsupported');
    dropped(draftV(11), 'future');
  });

  it('без хранилища восстановление считает, что черновика нет', () => {
    expect(restoreSceneDraft(PARTY, BASE.id, BASE, null)).toEqual({
      status: 'empty',
    });
  });
});
