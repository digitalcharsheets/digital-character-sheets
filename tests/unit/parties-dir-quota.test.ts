import fs from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  assertPartyDirFits,
  deletePartyScene,
  getPartyScene,
  PARTY_LIMITS,
  partyDirBytes,
  updatePartyScene,
} from '@/lib/parties';
import { getPartyDir } from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';
import {
  createScene,
  newSceneParty,
  reloadParty,
  scenePath,
} from '@tests/support/party-scenes';

/**
 * Инкрементальный счётчик каталога стола: полный обход нужен только для
 * инициализации и сверки, а запись/удаление двигают его сами. Тесты
 * уменьшают лимит, чтобы приблизиться к границе без гигабайтных файлов;
 * после каждого теста лимит возвращается к настоящему.
 */
const LIMIT = 32 * 1024;
const REAL_LIMIT = PARTY_LIMITS.partyDirBytes;
const THRESHOLD = LIMIT * 0.9;

function setPartyDirLimit(limit: number): void {
  (PARTY_LIMITS as unknown as { partyDirBytes: number }).partyDirBytes = limit;
}

async function padSceneToTotal(
  partyId: string,
  sceneId: string,
  totalBytes: number,
): Promise<number> {
  const file = scenePath(partyId, sceneId);
  const total = await partyDirBytes(partyId);
  const raw = await fs.readFile(file, 'utf8');
  const sceneBytes = Buffer.byteLength(raw, 'utf8');
  const otherBytes = total - sceneBytes;
  const desired = totalBytes - otherBytes;
  await fs.writeFile(
    file,
    raw + ' '.repeat(Math.max(0, desired - sceneBytes)),
    'utf8',
  );
  return totalBytes;
}

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  setPartyDirLimit(LIMIT);
});

afterEach(() => {
  setPartyDirLimit(REAL_LIMIT);
  vi.restoreAllMocks();
  removeDir(dataDir);
});

describe('квота каталога стола: инкрементальный счётчик', () => {
  it('внешний файл учитывается при периодической сверке', async () => {
    const { gmUid, party } = await newSceneParty();
    await createScene(party, gmUid);
    const base = await partyDirBytes(party.id);
    expect(base).toBeLessThan(THRESHOLD);

    await assertPartyDirFits(party.id, 0, {
      nowMs: Date.now() + 10 * 60_000,
    });
    const external = path.join(getPartyDir(party.id)!, 'external.bin');
    await fs.writeFile(external, 'x'.repeat(LIMIT), 'utf8');

    // Счётчик ещё старый: внешний файл не виден до сверки.
    await expect(assertPartyDirFits(party.id, 0)).resolves.toBeUndefined();
    await expect(
      assertPartyDirFits(party.id, 0, { nowMs: Date.now() + 20 * 60_000 }),
    ).rejects.toMatchObject({ code: 'record_too_large' });

    await fs.unlink(external);
    await expect(
      assertPartyDirFits(party.id, 0, { nowMs: Date.now() + 30 * 60_000 }),
    ).resolves.toBeUndefined();
  });

  it('проверка у порога сверяется с диском и видит внешний файл', async () => {
    const { gmUid, party } = await newSceneParty();
    const { scene } = await createScene(party, gmUid);
    const base = await partyDirBytes(party.id);
    await assertPartyDirFits(party.id, 0, {
      nowMs: Date.now() + 10 * 60_000,
    });

    const external = path.join(getPartyDir(party.id)!, 'external.bin');
    await fs.writeFile(external, 'x'.repeat(LIMIT), 'utf8');
    const extra = Math.ceil(THRESHOLD - base + 1);
    expect(base + extra).toBeLessThanOrEqual(LIMIT);

    await expect(assertPartyDirFits(party.id, extra)).rejects.toMatchObject({
      code: 'record_too_large',
    });

    // API-запись при переполненном каталоге тоже не проходит.
    const current = await getPartyScene(
      await reloadParty(party.id),
      gmUid,
      scene.id,
    );
    await expect(
      updatePartyScene(
        await reloadParty(party.id),
        gmUid,
        scene.id,
        { tokens: [] },
        current.rev,
      ),
    ).rejects.toMatchObject({ code: 'record_too_large' });
  });

  it('runtime-запись уменьшает счётчик без полного обхода', async () => {
    const { gmUid, party } = await newSceneParty();
    const { scene } = await createScene(party, gmUid);
    const base = await partyDirBytes(party.id);
    await assertPartyDirFits(party.id, 0, {
      nowMs: Date.now() + 10 * 60_000,
    });

    const target = Math.floor(LIMIT * 0.95);
    expect(target).toBeGreaterThan(THRESHOLD);
    await padSceneToTotal(party.id, scene.id, target);
    await assertPartyDirFits(party.id, 0, {
      nowMs: Date.now() + 20 * 60_000,
    });

    const current = await getPartyScene(
      await reloadParty(party.id),
      gmUid,
      scene.id,
    );
    await updatePartyScene(
      await reloadParty(party.id),
      gmUid,
      scene.id,
      { tokens: [] },
      current.rev,
      { runtimeSave: true },
    );
    expect(await partyDirBytes(party.id)).toBeLessThan(THRESHOLD);

    const readdir = vi.spyOn(fs, 'readdir');
    await expect(assertPartyDirFits(party.id, 0)).resolves.toBeUndefined();
    expect(readdir).not.toHaveBeenCalled();
    expect(base).toBeGreaterThan(0);
  });

  it('удаление сцены уменьшает счётчик без полного обхода', async () => {
    const { gmUid, party } = await newSceneParty();
    const first = await createScene(party, gmUid, 'Первая');
    const second = await createScene(first.party, gmUid, 'Вторая');
    const base = await partyDirBytes(party.id);
    await assertPartyDirFits(party.id, 0, {
      nowMs: Date.now() + 10 * 60_000,
    });

    const target = Math.floor(LIMIT * 0.95);
    await padSceneToTotal(party.id, first.scene.id, target);
    await assertPartyDirFits(party.id, 0, {
      nowMs: Date.now() + 20 * 60_000,
    });

    await deletePartyScene(await reloadParty(party.id), gmUid, first.scene.id);
    expect(await partyDirBytes(party.id)).toBeLessThan(THRESHOLD);

    const readdir = vi.spyOn(fs, 'readdir');
    await expect(assertPartyDirFits(party.id, 0)).resolves.toBeUndefined();
    expect(readdir).not.toHaveBeenCalled();
    expect(second.scene.id).not.toBe(first.scene.id);
    expect(base).toBeGreaterThan(0);
  });
});
