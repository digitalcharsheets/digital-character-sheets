import { describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import { normalizePartyRecord } from '@/lib/parties/record';
import { normalizeSceneRecord } from '@/lib/scene';

import {
  chapterIdForFolder,
  FIXED_CREATED,
  makePartyV1,
  makePartyV2,
  makeSceneV1,
  makeSceneV2,
  makeSceneV3,
  PARTY_ID,
  PARTY_SCENE_ID,
  readJsonFile,
  runUpgrade,
  runUpgradeJson,
  SECOND_SCENE_ID,
  snapshotTree,
} from '@tests/support/data-upgrade-fixtures';
import { setupUpgradeHarness } from '@tests/support/data-upgrade-harness';

/**
 * Главы из `folder` и совместное планирование стола со сценами: уникальные
 * trim-значения, порядок по первому появлению (`sceneOrder`, затем
 * `createdAt`/id), детерминированные id, пустые папки и сцены без папки,
 * сохранение id/activeSceneId/sceneOrder/scenesRev, `.bak` и идемпотентность.
 * Частичный сбой и повтор — в `data-upgrade-chapters-resume.test.ts`,
 * несогласованное состояние и fail-closed — в `data-upgrade-chapters-failclosed.test.ts`.
 */

const { workspace, args, partyFile, sceneFile, seedParty, seedScene } =
  setupUpgradeHarness();

const SCENE_4 = 'sc_0000000004';
const SCENE_5 = 'sc_0000000005';
const SCENE_6 = 'sc_0000000006';
const SCENE_7 = 'sc_0000000007';
const SCENE_8 = 'sc_0000000008';

const chapterA = () => chapterIdForFolder(PARTY_ID, 'Глава A');
const chapterB = () => chapterIdForFolder(PARTY_ID, 'Глава B');
const chapterC = () => chapterIdForFolder(PARTY_ID, 'Глава C');

describe('главы из папок: v1 → v4 и сцены → v9', () => {
  it('несколько папок: trim/повтор/пустые, порядок sceneOrder, id/active/order/rev сохранены', () => {
    const ownerUid = newUid();
    const playerUid = newUid();
    const sceneOrder = [
      SCENE_6,
      SECOND_SCENE_ID,
      PARTY_SCENE_ID,
      SCENE_4,
      SCENE_5,
      SCENE_7,
      SCENE_8,
    ];
    const party = makePartyV1({
      ownerUid,
      playerUid,
      invite: 'derived',
      display: 'derived',
      rev: 7,
      scenesRev: 9,
      activeSceneId: SECOND_SCENE_ID,
      sceneOrder,
    });
    seedParty(party);
    const originals = new Map<string, Record<string, unknown>>();
    const seed = (scene: Record<string, unknown>, id: string) => {
      seedScene(scene, id);
      originals.set(id, readJsonFile<Record<string, unknown>>(sceneFile(id)));
    };
    // SCENE_6 — первая в sceneOrder, но без папки (пустая строка).
    seed(makeSceneV2({ id: SCENE_6, folder: '' }), SCENE_6);
    // SECOND_SCENE_ID — первая папка в порядке сцен: «Глава A» (trim).
    seed(
      makeSceneV2({ id: SECOND_SCENE_ID, folder: '  Глава A  ' }),
      SECOND_SCENE_ID,
    );
    seed(
      makeSceneV2({ id: PARTY_SCENE_ID, folder: 'Глава B' }),
      PARTY_SCENE_ID,
    );
    // Повтор папки после trim — та же глава.
    seed(makeSceneV2({ id: SCENE_4, folder: 'Глава B' }), SCENE_4);
    // Пробельная папка — без главы.
    seed(makeSceneV2({ id: SCENE_5, folder: '   ' }), SCENE_5);
    // v1-сцена с папкой проходит цепочку v1 → v9.
    seed(makeSceneV1({ id: SCENE_7, folder: 'Глава C' }), SCENE_7);
    // v1-сцена без папки — без главы.
    seed(makeSceneV1({ id: SCENE_8 }), SCENE_8);
    const partyOriginal = readJsonFile<Record<string, any>>(partyFile());

    // dry-run человеку: describeChange показывает главы и папку → главу.
    const beforeDry = snapshotTree(workspace.root);
    const dryHuman = runUpgrade(args('--dry-run'));
    expect(dryHuman.status).toBe(2);
    expect(dryHuman.stdout).toContain('DRY-RUN');
    expect(dryHuman.stdout).toContain('1 → 4');
    expect(dryHuman.stdout).toContain('глав создано 3');
    expect(dryHuman.stdout).toContain('папка → глава');
    expect(dryHuman.stdout).toContain('без главы');
    expect(snapshotTree(workspace.root)).toEqual(beforeDry);

    // dry-run JSON: те же детерминированные id, что и при apply; ничего не пишется.
    const dryBefore = snapshotTree(workspace.root);
    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(2);
    expect(dry.json.ok).toBe(true);
    expect(dry.json.changes[0]).toMatchObject({ kind: 'party' });
    const dryScenes = dry.json.changes.filter(
      (change: { kind: string }) => change.kind === 'scene',
    );
    expect(dryScenes).toHaveLength(7);
    const dryById = new Map(
      dryScenes.map((change: Record<string, any>) => [
        change.path,
        change.details.chapterId,
      ]),
    );
    expect(
      dryById.get(`parties/${PARTY_ID}/scenes/${SECOND_SCENE_ID}.json`),
    ).toBe(chapterA());
    expect(
      dryById.get(`parties/${PARTY_ID}/scenes/${PARTY_SCENE_ID}.json`),
    ).toBe(chapterB());
    expect(dryById.get(`parties/${PARTY_ID}/scenes/${SCENE_7}.json`)).toBe(
      chapterC(),
    );
    expect(
      dryById.get(`parties/${PARTY_ID}/scenes/${SCENE_6}.json`),
    ).toBeUndefined();
    expect(snapshotTree(workspace.root)).toEqual(dryBefore);

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.errors).toEqual([]);
    expect(
      (applied.json.changes as Array<{ kind: string }>).map(
        (change) => change.kind,
      ),
    ).toEqual([
      'party',
      'scene',
      'scene',
      'scene',
      'scene',
      'scene',
      'scene',
      'scene',
    ]);
    expect(applied.json.counts).toMatchObject({
      chaptersCreated: 3,
      scenesMigrated: 7,
      parties: { scanned: 1, changed: 1, unchanged: 0 },
      scenes: { scanned: 7, changed: 7, unchanged: 0 },
    });

    const storedParty = readJsonFile<Record<string, any>>(partyFile());
    expect(storedParty.v).toBe(4);
    expect(storedParty.rev).toBe(8);
    expect(Date.parse(storedParty.updatedAt)).toBeGreaterThan(
      Date.parse(partyOriginal.updatedAt),
    );
    expect(storedParty.chapters.map((ch: any) => ch.name)).toEqual([
      'Глава A',
      'Глава B',
      'Глава C',
    ]);
    expect(storedParty.chapters.map((ch: any) => ch.order)).toEqual([0, 1, 2]);
    expect(storedParty.chapters.map((ch: any) => ch.id)).toEqual([
      chapterA(),
      chapterB(),
      chapterC(),
    ]);
    expect(storedParty.locations).toEqual([]);
    expect(storedParty.activeSceneId).toBe(SECOND_SCENE_ID);
    expect(storedParty.sceneOrder).toEqual(sceneOrder);
    expect(storedParty.scenesRev).toBe(9);
    expect(storedParty.members).toEqual(partyOriginal.members);
    expect(storedParty.grants).toEqual(partyOriginal.grants);
    expect(storedParty.settings).toEqual(partyOriginal.settings);
    expect(storedParty.invite).toEqual(partyOriginal.invite);
    expect(storedParty.display).toEqual(partyOriginal.display);
    expect(storedParty.initiative).toBeUndefined();
    expect(normalizePartyRecord(storedParty)).not.toBeNull();
    expect(readJsonFile(`${partyFile()}.bak`)).toEqual(partyOriginal);

    const expectScene = (id: string, chapterId: string | undefined) => {
      const stored = readJsonFile<Record<string, any>>(sceneFile(id));
      const original = originals.get(id)!;
      expect(stored.v).toBe(10);
      expect(stored.id).toBe(id);
      expect(stored.rev).toBe((original.rev as number) + 1);
      expect(stored.createdAt).toBe(original.createdAt);
      expect(Date.parse(stored.updatedAt)).toBeGreaterThan(
        Date.parse(original.updatedAt as string),
      );
      expect(stored.folder).toBeUndefined();
      expect(stored.chapterId).toBe(chapterId);
      expect(normalizeSceneRecord(stored)?.v).toBe(10);
      expect(readJsonFile(`${sceneFile(id)}.bak`)).toEqual(original);
    };
    expectScene(SECOND_SCENE_ID, chapterA());
    expectScene(PARTY_SCENE_ID, chapterB());
    expectScene(SCENE_4, chapterB());
    expectScene(SCENE_6, undefined);
    expectScene(SCENE_5, undefined);
    expectScene(SCENE_8, undefined);
    const storedV1 = readJsonFile<Record<string, any>>(sceneFile(SCENE_7));
    expect(storedV1.v).toBe(10);
    expect(storedV1.chapterId).toBe(chapterC());
    expect(storedV1.primitives[0].kind).toBe('polygon');
    expect(storedV1.rev).toBe(4);
    expect(storedV1.folder).toBeUndefined();
    expect(readJsonFile(`${sceneFile(SCENE_7)}.bak`)).toEqual(
      originals.get(SCENE_7),
    );

    // Повторный запуск: всё уже на цели, файлы и .bak не меняются.
    const afterApply = snapshotTree(workspace.root);
    const second = runUpgradeJson(args('--apply'));
    expect(second.status).toBe(0);
    expect(second.json.changes).toEqual([]);
    expect(second.json.backup).toBeNull();
    expect(second.json.counts.chaptersCreated).toBe(0);
    expect(second.json.counts.scenesMigrated).toBe(0);
    expect(snapshotTree(workspace.root)).toEqual(afterApply);
    expect(second.json.noops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'party', version: 4 }),
        expect.objectContaining({ kind: 'scene', version: 10 }),
      ]),
    );
  });

  it('порядок глав вне sceneOrder — по createdAt, затем id', () => {
    seedParty(
      makePartyV2({
        ownerUid: newUid(),
        sceneOrder: [PARTY_SCENE_ID],
        activeSceneId: PARTY_SCENE_ID,
      }),
    );
    seedScene(
      makeSceneV2({
        id: PARTY_SCENE_ID,
        folder: 'Первая',
        createdAt: FIXED_CREATED,
      }),
      PARTY_SCENE_ID,
    );
    // Вне sceneOrder: SCENE_3 (2 января) раньше SCENE_2 (3 января), SCENE_4 с
    // тем же createdAt, что SCENE_3, идёт после неё по id.
    seedScene(
      makeSceneV2({
        id: SECOND_SCENE_ID,
        folder: 'Третья',
        createdAt: '2026-01-03T00:00:00.000Z',
      }),
      SECOND_SCENE_ID,
    );
    seedScene(
      makeSceneV2({
        id: 'sc_0000000003',
        folder: 'Вторая',
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
      'sc_0000000003',
    );
    seedScene(
      makeSceneV2({
        id: SCENE_4,
        folder: 'Вторая-2',
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
      SCENE_4,
    );

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    const party = readJsonFile<Record<string, any>>(partyFile());
    expect(party.chapters.map((ch: any) => ch.name)).toEqual([
      'Первая',
      'Вторая',
      'Вторая-2',
      'Третья',
    ]);
    expect(party.chapters.map((ch: any) => ch.order)).toEqual([0, 1, 2, 3]);
    expect(party.sceneOrder).toEqual([PARTY_SCENE_ID]);
  });
});

describe('v2 → v4 и сцены v3 → v9 (0.51)', () => {
  it('ключ не нужен: invite/display v2 не пересчитываются, глава из папки v3-сцены', () => {
    seedParty(
      makePartyV2({
        ownerUid: newUid(),
        invite: 'random',
        display: 'random',
        sceneOrder: ['sc_0000000003'],
      }),
    );
    const originalParty = readJsonFile<Record<string, any>>(partyFile());
    seedScene(
      makeSceneV3({ id: 'sc_0000000003', folder: 'Подземелье' }),
      'sc_0000000003',
    );
    const originalScene = readJsonFile<Record<string, any>>(
      sceneFile('sc_0000000003'),
    );

    const run = runUpgradeJson(args('--apply', false));
    expect(run.status).toBe(0);
    expect(run.json.inviteKey.source).toBe('none');
    const partyChange = run.json.changes.find(
      (change: { kind: string }) => change.kind === 'party',
    );
    expect(partyChange).toMatchObject({
      fromVersion: 2,
      toVersion: 4,
      applied: true,
    });
    expect(partyChange.details).toMatchObject({
      removedFields: [],
      invite: 'untouched',
      display: 'untouched',
      revFrom: 7,
      revTo: 8,
      chaptersCreated: 1,
      chaptersTotal: 1,
    });
    const sceneChange = run.json.changes.find(
      (change: { kind: string }) => change.kind === 'scene',
    );
    expect(sceneChange).toMatchObject({
      fromVersion: 3,
      toVersion: 10,
      applied: true,
    });
    expect(sceneChange.details.chapterId).toBe(
      chapterIdForFolder(PARTY_ID, 'Подземелье'),
    );

    const party = readJsonFile<Record<string, any>>(partyFile());
    expect(party.v).toBe(4);
    expect(party.rev).toBe(8);
    expect(party.chapters).toHaveLength(1);
    expect(party.chapters[0]).toMatchObject({
      name: 'Подземелье',
      order: 0,
      id: chapterIdForFolder(PARTY_ID, 'Подземелье'),
    });
    expect(party.locations).toEqual([]);
    // Записи v2 сохранены как есть: ключ для них не требовался и не сверялся.
    expect(party.invite).toEqual(originalParty.invite);
    expect(party.display).toEqual(originalParty.display);
    expect(readJsonFile(`${partyFile()}.bak`)).toEqual(originalParty);

    const scene = readJsonFile<Record<string, any>>(sceneFile('sc_0000000003'));
    expect(scene.v).toBe(10);
    expect(scene.rev).toBe(originalScene.rev + 1);
    expect(scene.folder).toBeUndefined();
    expect(scene.chapterId).toBe(chapterIdForFolder(PARTY_ID, 'Подземелье'));
    expect(readJsonFile(`${sceneFile('sc_0000000003')}.bak`)).toEqual(
      originalScene,
    );

    const second = runUpgradeJson(args('--apply', false));
    expect(second.status).toBe(0);
    expect(second.json.changes).toEqual([]);
  });
});
