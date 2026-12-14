import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { newUid } from '@/lib/ids';
import { archiveParty, deleteParty, readPartyRecord } from '@/lib/parties';
import {
  getPartyDir,
  getPartyFile,
  getPartyTrashDir,
  movePath,
} from '@/lib/storage';
import { newPartyId } from '@/lib/storage/shared';
import {
  cleanupExpiredTrash,
  createPartyTrashMeta,
  parseTrashMeta,
  readTrashMeta,
  TRASH_RETENTION_DAYS,
} from '@/lib/trash';

import { readJson, removeDir, useTempDataDir } from '@tests/support';
import { createPartyWithPlayer } from '@tests/support/party-fixtures';

/**
 * Корзина столов: метка `kind: 'party'`, срок 14 дней, автоочистка только по
 * валидной метке и ручное восстановление каталога обратно в `data/parties`.
 * Архив стола (`archivedAt`) живёт в `data/parties` и очисткой не трогается.
 * Тесты работают только во временном data-dir.
 */

const RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

interface RawPartyMeta {
  version?: unknown;
  kind?: unknown;
  partyId?: unknown;
  name?: unknown;
  ownerUid?: unknown;
  reason?: unknown;
  deletedAt?: unknown;
  expiresAt?: unknown;
}

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

async function createParty(ownerUid: string, name = 'Стол') {
  return createPartyWithPlayer({ ownerUid, playerUid: newUid(), name });
}

function trashEntries(): string[] {
  try {
    return fs.readdirSync(getPartyTrashDir());
  } catch {
    return [];
  }
}

function readRawMeta(dirName: string): RawPartyMeta {
  return readJson<RawPartyMeta>(
    path.join(getPartyTrashDir(), dirName, 'meta.json'),
  );
}

describe('deleteParty и метаданные корзины', () => {
  it('переносит каталог в .trash/parties и пишет kind/version/expiresAt', async () => {
    const ownerUid = newUid();
    const party = await createParty(ownerUid, 'Поход');

    const result = await deleteParty(party.id, ownerUid);
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;

    expect(await readPartyRecord(party.id)).toBeNull();
    expect(getPartyDir(party.id)).not.toBeNull();

    const entries = trashEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0].startsWith(party.id)).toBe(true);

    const meta = readRawMeta(entries[0]);
    expect(meta).toMatchObject({
      version: 1,
      kind: 'party',
      partyId: party.id,
      name: 'Поход',
      ownerUid,
    });
    expect(meta.deletedAt).toBe(result.deletedAt);
    expect(
      Date.parse(String(meta.expiresAt)) - Date.parse(String(meta.deletedAt)),
    ).toBe(RETENTION_MS);
    // Стол лежит в тени целиком, а не одним файлом.
    expect(
      fs.existsSync(path.join(getPartyTrashDir(), entries[0], 'party.json')),
    ).toBe(true);

    // Идемпотентность повторного DELETE: каталога в data/parties уже нет.
    const again = await deleteParty(party.id, ownerUid);
    expect(again).toMatchObject({ ok: false, status: 404 });
  });

  it('при EEXIST от rename берёт новый суффикс и не теряет стол', async () => {
    const ownerUid = newUid();
    const party = await createParty(ownerUid, 'Гонка имён');

    // Первый rename (перемещение каталога в корзину) падает EEXIST: так ведёт
    // себя ФС, когда тень с тем же timestamp уже есть. movePath обязан
    // пробросить код, а deleteParty — повторить с новым суффиксом.
    const originalRename = fsp.rename.bind(fsp) as typeof fsp.rename;
    let renameCalls = 0;
    const renameSpy = vi.spyOn(fsp, 'rename').mockImplementation((async (
      from: unknown,
      to: unknown,
    ) => {
      renameCalls += 1;
      if (renameCalls === 1) {
        throw Object.assign(new Error('EEXIST: file already exists'), {
          code: 'EEXIST',
        });
      }
      return (originalRename as (...args: unknown[]) => unknown)(from, to);
    }) as typeof fsp.rename);

    let result: Awaited<ReturnType<typeof deleteParty>>;
    try {
      result = await deleteParty(party.id, ownerUid);
    } finally {
      renameSpy.mockRestore();
    }

    expect(result).toMatchObject({ ok: true });
    expect(renameCalls).toBeGreaterThanOrEqual(2);
    const entries = trashEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0].startsWith(`${party.id}-`)).toBe(true);
    expect(readRawMeta(entries[0])).toMatchObject({
      kind: 'party',
      partyId: party.id,
    });
    expect(
      fs.existsSync(path.join(getPartyTrashDir(), entries[0], 'party.json')),
    ).toBe(true);
  });

  it('parseTrashMeta принимает party и отвергает небезопасный partyId', () => {
    const partyId = newPartyId();
    const meta = createPartyTrashMeta(partyId, {
      name: 'Стол',
      ownerUid: newUid(),
      reason: 'account_deleted',
      now: Date.UTC(2026, 4, 12, 18, 0, 0),
    });

    expect(parseTrashMeta(meta)).toEqual(meta);
    expect(parseTrashMeta({ ...meta, partyId: '../../etc/passwd' })).toBeNull();
    expect(parseTrashMeta({ ...meta, partyId: 'p_short' })).toBeNull();
    expect(parseTrashMeta({ ...meta, version: 2 })).toBeNull();
    expect(parseTrashMeta({ ...meta, expiresAt: 'not-a-date' })).toBeNull();
    // Необязательные подсказки оператору отбрасываются, если битые.
    const stripped = parseTrashMeta({
      ...meta,
      ownerUid: 'not-a-uid',
      name: 42,
    });
    expect(stripped).toMatchObject({ kind: 'party', partyId });
    expect(stripped).not.toHaveProperty('ownerUid');
    expect(stripped).not.toHaveProperty('name');
  });
});

describe('очистка .trash/parties', () => {
  it('удаляет просроченную тень стола и не трогает свежую', async () => {
    const oldParty = await createParty(newUid(), 'Старый');
    const freshParty = await createParty(newUid(), 'Свежий');
    expect((await deleteParty(oldParty.id, oldParty.ownerUid)).ok).toBe(true);
    expect((await deleteParty(freshParty.id, freshParty.ownerUid)).ok).toBe(
      true,
    );

    const entries = trashEntries();
    const oldDir = entries.find((name) => name.startsWith(oldParty.id));
    const freshDir = entries.find((name) => name.startsWith(freshParty.id));
    expect(oldDir).toBeTruthy();
    expect(freshDir).toBeTruthy();

    // Просроченность задаётся меткой, а не mtime каталога.
    const oldMeta = readRawMeta(oldDir!);
    fs.writeFileSync(
      path.join(getPartyTrashDir(), oldDir!, 'meta.json'),
      JSON.stringify({
        ...oldMeta,
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      }),
    );

    const report = await cleanupExpiredTrash({ force: true });

    expect(report.parties).toBe(1);
    expect(report.errors).toEqual([]);
    expect(trashEntries()).toEqual([freshDir!]);
  });

  it('не удаляет каталог без meta.json', async () => {
    const ownerUid = newUid();
    const party = await createParty(ownerUid);
    expect((await deleteParty(party.id, ownerUid)).ok).toBe(true);

    const [entry] = trashEntries();
    fs.unlinkSync(path.join(getPartyTrashDir(), entry, 'meta.json'));

    const report = await cleanupExpiredTrash({
      force: true,
      now: Date.now() + RETENTION_MS * 10,
    });

    expect(report.parties).toBe(0);
    expect(trashEntries()).toEqual([entry]);
    // Восстановление оператором по такому каталогу станет возможно вручную.
    expect(
      await readTrashMeta(path.join(getPartyTrashDir(), entry, 'meta.json')),
    ).toBeNull();
  });

  it('не удаляет архив стола: архив живёт в data/parties, а не в корзине', async () => {
    const ownerUid = newUid();
    const party = await createParty(ownerUid);
    const archived = await archiveParty(party.id, ownerUid);
    expect(archived.ok).toBe(true);

    const report = await cleanupExpiredTrash({
      force: true,
      now: Date.now() + RETENTION_MS * 365,
    });

    expect(report.parties).toBe(0);
    const record = await readPartyRecord(party.id);
    expect(record).not.toBeNull();
    expect(record!.archivedAt).toBeTruthy();
    expect(fs.existsSync(getPartyFile(party.id)!)).toBe(true);
  });
});

describe('восстановление оператором', () => {
  it('fixture: каталог возвращён в data/parties, стол читается с теми же archivedAt/rev', async () => {
    const ownerUid = newUid();
    const party = await createParty(ownerUid, 'Возврат');
    expect((await archiveParty(party.id, ownerUid)).ok).toBe(true);
    const before = (await readPartyRecord(party.id))!;
    expect(before.archivedAt).toBeTruthy();
    expect(before.rev).toBeGreaterThan(1);

    expect((await deleteParty(party.id, ownerUid)).ok).toBe(true);
    expect(await readPartyRecord(party.id)).toBeNull();

    // Операторский restore-party делает ровно это: EXDEV-безопасный move +
    // удаление meta.json.
    const [entry] = trashEntries();
    const destination = getPartyDir(party.id)!;
    await movePath(path.join(getPartyTrashDir(), entry), destination);
    fs.unlinkSync(path.join(destination, 'meta.json'));

    const restored = await readPartyRecord(party.id);
    expect(restored).not.toBeNull();
    expect(restored!.rev).toBe(before.rev);
    expect(restored!.archivedAt).toBe(before.archivedAt);
    expect(restored!.name).toBe(before.name);
    expect(restored!.members).toHaveLength(before.members.length);
  });
});
