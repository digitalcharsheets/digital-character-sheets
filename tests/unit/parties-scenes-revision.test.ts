import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  deletePartyScene,
  getPartyScene,
  readPartyRecord,
  reorderPartyScenes,
  setPartyActiveScene,
  updatePartyScene,
} from '@/lib/parties';
import { getPartyFile } from '@/lib/storage';

import { installLayoutTest } from '@tests/support/layout-service';
import {
  expectSceneError,
  makeShape,
  makeToken,
} from '@tests/support/party-scenes';

/**
 * Ревизии сцены и стола: `scenesRev` — структурная ревизия набора/раскладки.
 * Контентный PATCH двигает только `scene.rev`, не пишет `party.json` и не
 * ломает `If-Match` раскладки; структурные операции и auto-fit его двигают.
 */

const t = installLayoutTest();

const CONTENT_PATCHES: Array<{ label: string; body: Record<string, unknown> }> =
  [
    { label: 'name', body: { name: 'Новое имя' } },
    { label: 'texture', body: { texture: 'soft' } },
    { label: 'primitives', body: { primitives: [makeShape('sp_0123456789')] } },
    { label: 'tokens', body: { tokens: [makeToken('tk_0123456789')] } },
    {
      label: 'initiative',
      body: {
        initiative: { enabled: true, round: 1, turnTokenId: null, entries: [] },
      },
    },
    { label: 'visibleToPlayers', body: { visibleToPlayers: true } },
    {
      label: 'grid',
      body: { grid: { cols: 16, rows: 12, unit: 'm', size: 1 } },
    },
    { label: 'background', body: { background: 'paper' } },
  ];

describe('scenesRev: контентная правка', () => {
  it('не двигает scenesRev, не пишет party.json и оставляет scene.rev', async () => {
    const scene = await t.addScene('Мост');
    const before = await t.fresh();
    const partyFile = getPartyFile(before.id)!;
    const rawParty = fs.readFileSync(partyFile, 'utf8');

    for (const patch of CONTENT_PATCHES) {
      const current = await getPartyScene(before, t.gmUid, scene.id);
      const saved = await updatePartyScene(
        before,
        t.gmUid,
        scene.id,
        patch.body,
        current.rev,
      );
      expect(saved.rev, patch.label).toBe(current.rev + 1);
      const after = await t.fresh();
      expect(after.scenesRev, patch.label).toBe(before.scenesRev);
      expect(after.rev, patch.label).toBe(before.rev);
      expect(after.updatedAt, patch.label).toBe(before.updatedAt);
      expect(fs.readFileSync(partyFile, 'utf8'), patch.label).toBe(rawParty);
    }
  });

  it('старый If-Match сцены даёт 409, новый проходит', async () => {
    const scene = await t.addScene('Мост');
    const saved = await updatePartyScene(
      await t.fresh(),
      t.gmUid,
      scene.id,
      { name: 'Мост (вечер)' },
      1,
    );
    const stale = await expectSceneError(
      updatePartyScene(
        await t.fresh(),
        t.gmUid,
        scene.id,
        { name: 'Старое' },
        1,
      ),
    );
    expect(stale).toMatchObject({ status: 409, reason: 'rev_mismatch' });
    const next = await updatePartyScene(
      await t.fresh(),
      t.gmUid,
      scene.id,
      { name: 'Мост (ночь)' },
      saved.rev,
    );
    expect(next.name).toBe('Мост (ночь)');
  });

  it('токены в локации не ломают If-Match раскладки', async () => {
    const { scene } = await t.seedLayout();
    const before = await t.fresh();
    const current = await getPartyScene(before, t.gmUid, scene.id);
    await updatePartyScene(
      before,
      t.gmUid,
      scene.id,
      { tokens: [makeToken('tk_0123456789')] },
      current.rev,
    );
    const afterMove = await t.fresh();
    expect(afterMove.scenesRev).toBe(before.scenesRev);

    const chapter = await t.createChapter(
      { name: 'После движения' },
      { expectedScenesRev: before.scenesRev },
    );
    expect(chapter.scenesRev).toBe(before.scenesRev + 1);
  });

  it('старые данные без scenesRev читаются без миграции', async () => {
    const scene = await t.addScene('Старый стол');
    const partyFile = getPartyFile(t.party.id)!;
    const raw = JSON.parse(fs.readFileSync(partyFile, 'utf8')) as Record<
      string,
      unknown
    >;
    delete raw.scenesRev;
    fs.writeFileSync(partyFile, JSON.stringify(raw));

    const legacy = (await readPartyRecord(t.party.id))!;
    expect(legacy.scenesRev).toBe(0);
    const saved = await updatePartyScene(
      legacy,
      t.gmUid,
      scene.id,
      { name: 'Старый стол (правка)' },
      1,
    );
    expect(saved.rev).toBe(2);
    expect((await readPartyRecord(t.party.id))!.scenesRev).toBe(0);
  });
});

describe('scenesRev: структурные операции', () => {
  it('create/order/active/delete двигают scenesRev', async () => {
    const first = await t.addScene('A');
    const second = await t.addScene('B');
    let party = await t.fresh();
    const afterCreate = party.scenesRev;
    expect(afterCreate).toBe(2);

    await setPartyActiveScene(party, t.gmUid, second.id);
    party = await t.fresh();
    expect(party.scenesRev).toBe(afterCreate + 1);

    await reorderPartyScenes(party, t.gmUid, [second.id, first.id]);
    party = await t.fresh();
    expect(party.scenesRev).toBe(afterCreate + 2);

    await deletePartyScene(party, t.gmUid, first.id);
    party = await t.fresh();
    expect(party.scenesRev).toBe(afterCreate + 3);
    expect(party.sceneOrder).toEqual([second.id]);
  });

  it('главы, локации, размещение и auto-fit двигают scenesRev', async () => {
    const chapter = await t.addChapter('Глава');
    let party = await t.fresh();
    expect(party.scenesRev).toBe(1);
    const location = await t.addLocation(chapter.id, 'Зал');
    party = await t.fresh();
    expect(party.scenesRev).toBe(2);

    const scene = await t.addScene('Мост', {
      grid: { cols: 8, rows: 8, unit: 'm', size: 1 },
    });
    await t.placeScene(scene.id, {
      kind: 'location',
      locationId: location.id,
      x: 40,
      y: 20,
    });
    party = await t.fresh();
    const placedRev = party.scenesRev;

    const current = await getPartyScene(party, t.gmUid, scene.id);
    await updatePartyScene(
      party,
      t.gmUid,
      scene.id,
      { grid: { cols: 24, rows: 24, unit: 'm', size: 1 } },
      current.rev,
    );
    const fitted = await t.fresh();
    expect(fitted.scenesRev).toBe(placedRev + 1);
    expect(
      fitted.locations.find((item) => item.id === location.id)!.cols,
    ).toBeGreaterThan(48);
  });
});
