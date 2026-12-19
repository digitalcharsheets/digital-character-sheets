import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  purgeTrashEntry,
  saveCharacterToServer,
  trashCharacterFromServer,
} from '@/lib/characters';
import { getInstanceConfig } from '@/lib/config';
import { newUid } from '@/lib/ids';
import { deleteParty, purgeTrashedParty } from '@/lib/parties';
import { getDataDir } from '@/lib/storage';
import {
  cleanupExpiredTrash,
  moveAccountToTrash,
  TRASH_RETENTION_DAYS,
} from '@/lib/trash';

import {
  makeCharacter,
  pluginIds,
  removeDir,
  useTempDataDir,
} from '@tests/support';
import {
  readDestructionActs,
  readDestructionJournal,
  testOperatorConfig,
  type DestructionActRecord,
  type DestructionJournalEntry,
} from '@tests/support/destruction-fixtures';
import { createPartyWithPlayer } from '@tests/support/party-fixtures';

/**
 * ─── LANDMARK: DESTRUCTION ACTS ────────────────────────────────────────────
 * Приказ Роскомнадзора № 179: уничтожение ПДн подтверждают акт и выгрузка из
 * журнала событий; оба хранятся три года. Проверяем, что акт и журнал пишутся
 * при всех путях реального удаления (автоочистка, чистка корзины
 * пользователем), что в них нет лишних ПДн и что записи старше трёх лет
 * удаляются.
 */

const RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const ACT_RETENTION_MS = 3 * 365 * 24 * 60 * 60 * 1000;

const OPERATOR = {
  publicName: 'DC Sheets Test',
  name: 'Иван Тестов',
  postalAddress: 'г. Тест, ул. Проверочная, 1',
  contactEmail: 'operator@example.org',
  registryNumber: 'TEST-REG-1',
};
const OPERATOR_CONFIG = testOperatorConfig(OPERATOR);

let dataDir: string;
let savedConfig: string | undefined;
let savedConfigPath: string | undefined;

function actsDir(): string {
  return path.join(getDataDir(), 'destruction', 'acts');
}

function journalFile(): string {
  return path.join(getDataDir(), 'destruction', 'journal.jsonl');
}

function readActs(): DestructionActRecord[] {
  return readDestructionActs(getDataDir());
}

function readJournal(): DestructionJournalEntry[] {
  return readDestructionJournal(getDataDir());
}

beforeEach(() => {
  dataDir = useTempDataDir();
  savedConfig = process.env.DCS_CONFIG;
  savedConfigPath = process.env.DCS_CONFIG_PATH;
  // Пустой путь к файлу конфига: тест не зависит от локального dcs.config.json.
  process.env.DCS_CONFIG_PATH = path.join(dataDir, 'no-config.json');
  process.env.DCS_CONFIG = JSON.stringify(OPERATOR_CONFIG);
  getInstanceConfig({ fresh: true });
});

afterEach(() => {
  if (savedConfig === undefined) delete process.env.DCS_CONFIG;
  else process.env.DCS_CONFIG = savedConfig;
  if (savedConfigPath === undefined) delete process.env.DCS_CONFIG_PATH;
  else process.env.DCS_CONFIG_PATH = savedConfigPath;
  getInstanceConfig({ fresh: true });
  removeDir(dataDir);
});

async function seedCharacter(name = 'Секретный Лист') {
  const uid = newUid();
  const character = makeCharacter(pluginIds()[0], {
    id: 'destruction-test-1',
    userId: uid,
    name,
  });
  await saveCharacterToServer(uid, character);
  return { uid, characterId: character.id as string };
}

describe('акт и журнал уничтожения: автоочистка корзины', () => {
  it('пишет по акту на лист, аккаунт и стол и не тащит в них содержимое', async () => {
    const { uid, characterId } = await seedCharacter();
    await trashCharacterFromServer(
      uid,
      characterId,
      Date.now() - RETENTION_MS - 1000,
    );

    const accountUid = newUid();
    await saveCharacterToServer(
      accountUid,
      makeCharacter(pluginIds()[0], {
        id: 'account-shadow-1',
        userId: accountUid,
        name: 'Секретный Лист Аккаунта',
      }),
    );
    expect(await moveAccountToTrash(accountUid)).not.toBeNull();

    const ownerUid = newUid();
    const party = await createPartyWithPlayer({
      ownerUid,
      playerUid: newUid(),
      name: 'Секретный Стол',
    });
    expect((await deleteParty(party.id, ownerUid)).ok).toBe(true);

    const now = Date.now() + RETENTION_MS * 2;
    const report = await cleanupExpiredTrash({ force: true, now });

    expect(report).toMatchObject({ characters: 1, accounts: 1, parties: 1 });
    expect(report.errors).toEqual([]);

    const acts = readActs();
    expect(acts).toHaveLength(3);
    expect(readJournal()).toHaveLength(3);

    const byKind = new Map(acts.map((act) => [act.subject.kind, act]));
    expect(byKind.get('character')?.subject).toEqual({
      kind: 'character',
      uid,
      objectId: characterId,
    });
    expect(byKind.get('account')?.subject).toEqual({
      kind: 'account',
      uid: accountUid,
      objectId: null,
    });
    expect(byKind.get('party')?.subject).toEqual({
      kind: 'party',
      uid: ownerUid,
      objectId: party.id,
    });

    const destroyedAt = new Date(now).toISOString();
    for (const act of acts) {
      expect(act).toMatchObject({
        version: 1,
        destroyedAt,
        retainUntil: new Date(now + ACT_RETENTION_MS).toISOString(),
        operator: OPERATOR_CONFIG.legal.operator,
        processor: null,
        informationSystem: 'DC Sheets Test',
        reason: 'retention_expired',
        performedBy: 'system',
        responsible: 'Иван Тестов',
        signature: null,
      });
      expect(act.id).toMatch(/^act_\d{8}T\d{9}Z_[0-9a-f]{8}$/);
      expect(act.categories.length).toBeGreaterThan(0);
      expect(act.method).toBe('file_delete');
    }

    const journal = readJournal();
    expect(new Set(journal.map((entry) => entry.actId))).toEqual(
      new Set(acts.map((act) => act.id)),
    );
    for (const entry of journal) {
      expect(entry).toMatchObject({
        event: 'destruction',
        destroyedAt,
        informationSystem: 'DC Sheets Test',
        reason: 'retention_expired',
      });
      expect(entry.subject.uid).toBeTruthy();
      expect(entry.categories.length).toBeGreaterThan(0);
      expect(entry.actId).toMatch(/^act_/);
    }

    // В акте и журнале — только идентификаторы и категории, без содержимого и
    // логинов/имён: проверяем, что имена листа/стола туда не попали.
    const serialized = JSON.stringify({ acts, journal });
    expect(serialized).not.toContain('Секретный Лист');
    expect(serialized).not.toContain('Секретный Стол');
    expect(serialized).not.toContain('Секретный Лист Аккаунта');
  });

  it('ничего не удалено — актов и журнала нет', async () => {
    const report = await cleanupExpiredTrash({ force: true });

    expect(report.errors).toEqual([]);
    expect(readActs()).toEqual([]);
    expect(readJournal()).toEqual([]);
    expect(fs.existsSync(actsDir())).toBe(false);
  });
});

describe('акт и журнал уничтожения: ручная очистка', () => {
  it('очистка листа пользователем даёт акт с причиной user_request', async () => {
    const { uid, characterId } = await seedCharacter();
    await trashCharacterFromServer(uid, characterId);

    expect(await purgeTrashEntry(uid, characterId)).toBe(true);
    // Повторная очистка уже удалённой записи акт не плодит.
    expect(await purgeTrashEntry(uid, characterId)).toBe(false);

    const acts = readActs();
    expect(acts).toHaveLength(1);
    expect(acts[0]).toMatchObject({
      subject: { kind: 'character', uid, objectId: characterId },
      reason: 'user_request',
      reasonText: 'пользователь удалил запись из корзины досрочно',
      performedBy: 'system',
    });
    expect(readJournal()).toHaveLength(1);
    expect(readJournal()[0].reason).toBe('user_request');
  });

  it('очистка стола пользователем даёт акт с причиной user_request', async () => {
    const ownerUid = newUid();
    const party = await createPartyWithPlayer({
      ownerUid,
      playerUid: newUid(),
      name: 'Стол',
    });
    expect((await deleteParty(party.id, ownerUid)).ok).toBe(true);

    expect(await purgeTrashedParty(party.id, ownerUid)).toBe(true);
    expect(await purgeTrashedParty(party.id, ownerUid)).toBe(false);

    const acts = readActs();
    expect(acts).toHaveLength(1);
    expect(acts[0]).toMatchObject({
      subject: { kind: 'party', uid: ownerUid, objectId: party.id },
      reason: 'user_request',
      performedBy: 'system',
    });
    expect(readJournal()).toHaveLength(1);
  });
});

describe('акт и журнал уничтожения: срок хранения три года', () => {
  it('акт и строка журнала живут три года, затем удаляются', async () => {
    const { uid, characterId } = await seedCharacter();
    await trashCharacterFromServer(uid, characterId);
    const destroyedAt = Date.parse('2026-06-01T00:00:00.000Z');
    expect(await purgeTrashEntry(uid, characterId, { now: destroyedAt })).toBe(
      true,
    );
    expect(readActs()).toHaveLength(1);
    expect(readJournal()).toHaveLength(1);

    // За миллисекунду до трёх лет запись ещё на месте.
    await cleanupExpiredTrash({
      force: true,
      now: destroyedAt + ACT_RETENTION_MS - 1,
    });
    expect(readActs()).toHaveLength(1);
    expect(readJournal()).toHaveLength(1);

    // После срока акт и журнал очищаются.
    await cleanupExpiredTrash({
      force: true,
      now: destroyedAt + ACT_RETENTION_MS + 1,
    });
    expect(readActs()).toEqual([]);
    expect(readJournal()).toEqual([]);
  });

  it('битый акт и битую строку журнала уборка не удаляет', async () => {
    fs.mkdirSync(actsDir(), { recursive: true });
    fs.writeFileSync(path.join(actsDir(), 'broken.json'), '{не json');
    fs.writeFileSync(journalFile(), '{"broken":\n', { mode: 0o600 });

    const report = await cleanupExpiredTrash({
      force: true,
      now: Date.now() + ACT_RETENTION_MS * 2,
    });
    expect(report.errors).toEqual([]);
    expect(fs.existsSync(path.join(actsDir(), 'broken.json'))).toBe(true);
    expect(fs.readFileSync(journalFile(), 'utf8')).toBe('{"broken":\n');
  });
});
