import { describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import { normalizePartyRecord } from '@/lib/parties/record';

import {
  makeChapter,
  makeLocation,
  makePartyV3,
  makeSceneV4,
  makeSceneV11,
  PARTY_ID,
  PARTY_SCENE_ID,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
  snapshotTree,
} from '@tests/support/data-upgrade-fixtures';
import {
  expectNoopApply,
  expectRejectedApply,
  setupUpgradeHarness,
} from '@tests/support/data-upgrade-harness';

/**
 * Стол v3 → v4: локации получают обязательный холст `cols`/`rows` по bbox
 * размещённых сцен (`max(48,bbox)` × `max(32,bbox)`, пустая — 48×32),
 * `rev+1`, `updatedAt`, `.bak`; bbox > 480, пропавшая сцена или невалидная
 * сетка — fail-closed. Сцены v4/v11 при этом не ломаются: v4 мигрирует 4→11,
 * v11 остаётся no-op.
 */

const { workspace, args, partyFile, seedParty, seedScene } =
  setupUpgradeHarness();

const SCENE_3 = 'sc_0000000003';
const SCENE_4 = 'sc_0000000004';

function withoutCanvas(
  location: Record<string, unknown>,
): Record<string, unknown> {
  const { cols: _cols, rows: _rows, ...rest } = location;
  return rest;
}

function chapter() {
  return makeChapter('Подземелье', 0);
}

function sceneAt(
  id: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ...makeSceneV11({
      id,
      locationId: 'loc_0000000001',
      portals: undefined,
    }),
    ...overrides,
  };
}

describe('party v3 → v4: холст локаций по bbox', () => {
  it('считает cols/rows по размещённым сценам, пустая локация — 48×32', () => {
    const ch = chapter();
    const party = makePartyV3({
      ownerUid: newUid(),
      chapters: [ch],
      locations: [
        // 24×16 в (0,0) + 24×24 в (48,0) → bbox 72×24 → 72×32.
        withoutCanvas(
          makeLocation(ch.id, {
            id: 'loc_0000000001',
            scenes: [
              { sceneId: PARTY_SCENE_ID, x: 0, y: 0 },
              { sceneId: SECOND_SCENE_ID, x: 48, y: 0 },
            ],
          }),
        ),
        // 24×16 в (20,20) → bbox 44×36 → cols остаётся дефолтным 48, rows растёт до 36.
        withoutCanvas(
          makeLocation(ch.id, {
            id: 'loc_0000000002',
            name: 'Малый зал',
            order: 1,
            scenes: [{ sceneId: SCENE_3, x: 20, y: 20 }],
          }),
        ),
        // Пустая локация → дефолт 48×32.
        withoutCanvas(
          makeLocation(ch.id, {
            id: 'loc_0000000003',
            name: 'Пустая',
            order: 2,
            scenes: [],
          }),
        ),
      ],
      sceneOrder: [PARTY_SCENE_ID, SECOND_SCENE_ID, SCENE_3],
      activeSceneId: PARTY_SCENE_ID,
      rev: 11,
    });
    seedParty(party);
    seedScene(
      sceneAt(PARTY_SCENE_ID, {
        grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
        locationId: 'loc_0000000001',
      }),
      PARTY_SCENE_ID,
    );
    seedScene(
      sceneAt(SECOND_SCENE_ID, {
        grid: { cols: 24, rows: 24, unit: 'ft', size: 5 },
        locationId: 'loc_0000000001',
      }),
      SECOND_SCENE_ID,
    );
    seedScene(
      sceneAt(SCENE_3, {
        grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
        locationId: 'loc_0000000002',
      }),
      SCENE_3,
    );
    const original = readJsonFile<Record<string, any>>(partyFile());
    const scenesBefore = [PARTY_SCENE_ID, SECOND_SCENE_ID, SCENE_3].map((id) =>
      readJsonFile<Record<string, any>>(
        `${partyFile().replace(/party\.json$/, '')}scenes/${id}.json`,
      ),
    );

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(2);
    expect(dry.json.changes).toHaveLength(1);
    expect(dry.json.changes[0]).toMatchObject({
      kind: 'party',
      fromVersion: 3,
      toVersion: 4,
      details: {
        removedFields: [],
        invite: 'untouched',
        display: 'untouched',
        revFrom: 11,
        revTo: 12,
        chaptersCreated: 0,
        chaptersTotal: 1,
        locationsTotal: 3,
        locationsResized: 3,
      },
    });

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.changes).toHaveLength(1);
    const stored = readJsonFile<Record<string, any>>(partyFile());
    expect(stored.v).toBe(4);
    expect(stored.rev).toBe(12);
    expect(Date.parse(stored.updatedAt)).toBeGreaterThan(
      Date.parse(original.updatedAt),
    );
    expect(
      stored.locations.map((item: Record<string, unknown>) => [
        item.id,
        item.cols,
        item.rows,
      ]),
    ).toEqual([
      ['loc_0000000001', 72, 32],
      ['loc_0000000002', 48, 36],
      ['loc_0000000003', 48, 32],
    ]);
    // Остальные поля стола и сцены не тронуты.
    expect(stored.chapters).toEqual(original.chapters);
    expect(stored.members).toEqual(original.members);
    expect(stored.invite).toEqual(original.invite);
    expect(normalizePartyRecord(stored)).not.toBeNull();
    expect(readJsonFile(`${partyFile()}.bak`)).toEqual(original);
    for (const [index, id] of [
      PARTY_SCENE_ID,
      SECOND_SCENE_ID,
      SCENE_3,
    ].entries()) {
      expect(
        readJsonFile<Record<string, any>>(
          `${partyFile().replace(/party\.json$/, '')}scenes/${id}.json`,
        ),
      ).toEqual(scenesBefore[index]);
    }

    // Повтор — no-op: v4 с холстом уже целевой.
    const afterApply = snapshotTree(workspace.root);
    expectNoopApply(args('--apply'), workspace.root, afterApply);
  });

  it('v3 с локацией и сценой v4: стол получает холст, сцена мигрирует 4→11', () => {
    const ch = chapter();
    seedParty(
      makePartyV3({
        ownerUid: newUid(),
        chapters: [ch],
        locations: [
          withoutCanvas(
            makeLocation(ch.id, {
              id: 'loc_0000000001',
              scenes: [{ sceneId: SECOND_SCENE_ID, x: 30, y: 0 }],
            }),
          ),
        ],
        sceneOrder: [SECOND_SCENE_ID],
        activeSceneId: SECOND_SCENE_ID,
      }),
    );
    seedScene(
      makeSceneV4({ id: SECOND_SCENE_ID, locationId: 'loc_0000000001' }),
      SECOND_SCENE_ID,
    );
    const originalScene = readJsonFile<Record<string, any>>(
      `${partyFile().replace(/party\.json$/, '')}scenes/${SECOND_SCENE_ID}.json`,
    );

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(
      (applied.json.changes as Array<{ kind: string }>).map((c) => c.kind),
    ).toEqual(['party', 'scene']);
    const stored = readJsonFile<Record<string, any>>(partyFile());
    expect(stored.v).toBe(4);
    // Сцена 24×16 в (30,0) → bbox 54×16 → cols 54, rows 32.
    expect(stored.locations[0]).toMatchObject({ cols: 54, rows: 32 });
    const scene = readJsonFile<Record<string, any>>(
      `${partyFile().replace(/party\.json$/, '')}scenes/${SECOND_SCENE_ID}.json`,
    );
    expect(scene.v).toBe(11);
    expect(scene.rev).toBe(originalScene.rev + 1);
    expect(scene.locationId).toBe('loc_0000000001');
  });

  it('bbox больше 480 — fail-closed, без записи и без .bak', () => {
    const ch = chapter();
    seedParty(
      makePartyV3({
        ownerUid: newUid(),
        chapters: [ch],
        locations: [
          withoutCanvas(
            makeLocation(ch.id, {
              id: 'loc_0000000001',
              scenes: [{ sceneId: SECOND_SCENE_ID, x: 470, y: 0 }],
            }),
          ),
        ],
        sceneOrder: [SECOND_SCENE_ID],
        activeSceneId: SECOND_SCENE_ID,
      }),
    );
    seedScene(sceneAt(SECOND_SCENE_ID), SECOND_SCENE_ID);
    const before = snapshotTree(workspace.root);

    const applied = expectRejectedApply(
      args('--apply'),
      workspace.root,
      before,
    );
    expect(applied.json.changes).toEqual([]);
    expect(applied.json.errors[0].path).toBe(`parties/${PARTY_ID}/party.json`);
    expect(applied.json.errors[0].message).toContain('bbox');
    expect(applied.json.errors[0].message).toContain('480');
    expect(applied.json.errors[0].message).toContain('fail-closed');
  });

  it('расстановка ссылается на пропавшую сцену — fail-closed, без записи', () => {
    const ch = chapter();
    seedParty(
      makePartyV3({
        ownerUid: newUid(),
        chapters: [ch],
        locations: [
          withoutCanvas(
            makeLocation(ch.id, {
              id: 'loc_0000000001',
              scenes: [{ sceneId: SCENE_4, x: 0, y: 0 }],
            }),
          ),
        ],
        sceneOrder: [SCENE_4],
        activeSceneId: SCENE_4,
      }),
    );
    const before = snapshotTree(workspace.root);

    const applied = expectRejectedApply(
      args('--apply'),
      workspace.root,
      before,
    );
    expect(applied.json.changes).toEqual([]);
    expect(applied.json.errors[0].message).toContain('не найдена среди сцен');
  });

  it('v3 с локацией и сценой v3 — несогласованное состояние (fail-closed)', () => {
    const ch = chapter();
    seedParty(
      makePartyV3({
        ownerUid: newUid(),
        chapters: [ch],
        locations: [
          withoutCanvas(
            makeLocation(ch.id, {
              id: 'loc_0000000001',
              scenes: [{ sceneId: SECOND_SCENE_ID, x: 0, y: 0 }],
            }),
          ),
        ],
        sceneOrder: [SECOND_SCENE_ID],
        activeSceneId: SECOND_SCENE_ID,
      }),
    );
    seedScene(
      { ...makeSceneV4({ id: SECOND_SCENE_ID }), v: 3, folder: 'Подземелье' },
      SECOND_SCENE_ID,
    );
    const before = snapshotTree(workspace.root);
    const applied = expectRejectedApply(
      args('--apply'),
      workspace.root,
      before,
    );
    expect(applied.json.errors[0].message).toContain(
      'несогласованное состояние',
    );
  });
});
