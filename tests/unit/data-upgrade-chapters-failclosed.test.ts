import { describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';

import {
  makeChapter,
  makePartyV1,
  makePartyV2,
  makePartyV3,
  makeSceneV2,
  makeSceneV3,
  makeSceneV4,
  makeSceneV5,
  makeSceneV6,
  makeSceneV7,
  makeSceneV9,
  makeSceneV11,
  PARTY_ID,
  PARTY_SCENE_ID,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
  snapshotTree,
  TRASH_PARTY_ID,
} from '@tests/support/data-upgrade-fixtures';
import {
  expectRejectedApply,
  setupUpgradeHarness,
} from '@tests/support/data-upgrade-harness';

/**
 * Несогласованное состояние и fail-closed: сцены v4–v11 при столе v1/v2, сцена
 * v3 без главы или с неоднозначным именем, лимит глав, лишний `folder` в v4/v5 —
 * ошибка без планирования, записи и `.bak`.
 */

const { workspace, args, sceneFile, seedParty, seedScene } =
  setupUpgradeHarness();

describe('несогласованное состояние и fail-closed', () => {
  it('party v1/v2 + сцены v4–v11 — ошибка, ничего не планируется и не пишется', () => {
    seedParty(
      makePartyV2({
        id: PARTY_ID,
        ownerUid: newUid(),
        sceneOrder: [PARTY_SCENE_ID, SECOND_SCENE_ID],
      }),
    );
    seedParty(
      makePartyV1({
        id: TRASH_PARTY_ID,
        ownerUid: newUid(),
        invite: 'none',
        display: 'none',
        sceneOrder: [PARTY_SCENE_ID, SECOND_SCENE_ID],
      }),
      TRASH_PARTY_ID,
    );
    seedScene(makeSceneV4({ id: PARTY_SCENE_ID }), PARTY_SCENE_ID, PARTY_ID);
    seedScene(makeSceneV5({ id: SECOND_SCENE_ID }), SECOND_SCENE_ID, PARTY_ID);
    seedScene(
      makeSceneV6({ id: PARTY_SCENE_ID }),
      PARTY_SCENE_ID,
      TRASH_PARTY_ID,
    );
    seedScene(
      makeSceneV7({
        id: SECOND_SCENE_ID,
        locationId: undefined,
        portals: undefined,
      }),
      SECOND_SCENE_ID,
      TRASH_PARTY_ID,
    );
    seedScene(
      makeSceneV9({
        id: 'sc_0000000004',
        locationId: undefined,
        portals: undefined,
      }),
      'sc_0000000004',
      TRASH_PARTY_ID,
    );
    seedScene(
      makeSceneV11({
        id: 'sc_0000000005',
        locationId: undefined,
        portals: undefined,
      }),
      'sc_0000000005',
      TRASH_PARTY_ID,
    );
    const before = snapshotTree(workspace.root);

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(1);
    expect(dry.json.changes).toEqual([]);
    expect(
      (dry.json.errors as Array<{ path: string; message: string }>).map(
        (error) => error.path,
      ),
    ).toEqual([
      `parties/${PARTY_ID}/party.json`,
      `parties/${TRASH_PARTY_ID}/party.json`,
    ]);
    for (const error of dry.json.errors as Array<{ message: string }>) {
      expect(error.message).toContain('несогласованное состояние');
      expect(error.message).toContain('сцены v4/v5/v6/v7/v8/v9/v10/v11');
    }

    expectRejectedApply(args('--apply'), workspace.root, before);
  });

  it('party v3 + сцена v3 без главы для папки — fail-closed, без записи', () => {
    seedParty(
      makePartyV3({
        ownerUid: newUid(),
        chapters: [makeChapter('Другая глава', 0)],
        sceneOrder: [SECOND_SCENE_ID],
      }),
    );
    seedScene(
      makeSceneV3({ id: SECOND_SCENE_ID, folder: 'Подземелье' }),
      SECOND_SCENE_ID,
    );
    const before = snapshotTree(workspace.root);

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(1);
    expect(dry.json.changes).toEqual([]);
    expect(dry.json.errors).toHaveLength(1);
    expect(dry.json.errors[0].path).toBe(
      `parties/${PARTY_ID}/scenes/${SECOND_SCENE_ID}.json`,
    );
    expect(dry.json.errors[0].message).toContain('не найдена глава');
    expect(dry.json.errors[0].message).toContain('fail-closed');

    expectRejectedApply(args('--apply'), workspace.root, before);
    expect(readJsonFile(sceneFile(SECOND_SCENE_ID)).v).toBe(3);
  });

  it('party v3 + несколько глав с одним именем — неоднозначность fail-closed', () => {
    seedParty(
      makePartyV3({
        ownerUid: newUid(),
        chapters: [
          makeChapter('Подземелье', 0, { id: 'ch_0000000001' }),
          makeChapter('Подземелье', 1, { id: 'ch_0000000002' }),
        ],
        sceneOrder: [SECOND_SCENE_ID],
      }),
    );
    seedScene(
      makeSceneV3({ id: SECOND_SCENE_ID, folder: 'Подземелье' }),
      SECOND_SCENE_ID,
    );
    const before = snapshotTree(workspace.root);

    const applied = expectRejectedApply(
      args('--apply'),
      workspace.root,
      before,
    );
    expect(applied.json.errors[0].message).toContain('неоднозначно');
    expect(applied.json.errors[0].message).toContain('fail-closed');
  });

  it('больше 50 уникальных папок — ошибка лимита глав, без записи', () => {
    const sceneIds = Array.from(
      { length: 51 },
      (_, index) => `sc_${String(index + 1).padStart(10, '0')}`,
    );
    seedParty(
      makePartyV2({
        ownerUid: newUid(),
        activeSceneId: sceneIds[0],
        sceneOrder: sceneIds,
      }),
    );
    for (const [index, id] of sceneIds.entries()) {
      seedScene(makeSceneV2({ id, folder: `Глава ${index + 1}` }), id);
    }
    const before = snapshotTree(workspace.root);

    const applied = expectRejectedApply(
      args('--apply'),
      workspace.root,
      before,
    );
    expect(applied.json.changes).toEqual([]);
    expect(applied.json.errors).toHaveLength(1);
    expect(applied.json.errors[0]).toMatchObject({
      path: `parties/${PARTY_ID}/party.json`,
    });
    expect(applied.json.errors[0].message).toContain('глав больше лимита 50');
  });

  it('party v3 + сцена v5 + лишний folder — ошибка, файл не переписывается', () => {
    seedParty(
      makePartyV3({
        ownerUid: newUid(),
        chapters: [makeChapter('Подземелье', 0)],
        sceneOrder: [SECOND_SCENE_ID],
      }),
    );
    seedScene(
      { ...makeSceneV5({ id: SECOND_SCENE_ID }), folder: 'Подземелье' },
      SECOND_SCENE_ID,
    );
    const before = snapshotTree(workspace.root);

    const applied = expectRejectedApply(
      args('--apply'),
      workspace.root,
      before,
    );
    expect(applied.json.changes).toEqual([]);
    expect(applied.json.errors[0].path).toBe(
      `parties/${PARTY_ID}/scenes/${SECOND_SCENE_ID}.json`,
    );
    expect(applied.json.errors[0].message).toContain(
      'folder не поддерживается',
    );
  });
});
