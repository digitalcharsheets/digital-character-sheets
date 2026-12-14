import fs from 'fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  deleteCharacterFromServer,
  getShareForCharacter,
  hashShareToken,
  isShareToken,
  issueShareToken,
  resolveShareToken,
  revokeShareForCharacter,
  revokeSharesForUser,
  saveCharacterToServer,
  updateShareForCharacter,
} from '@/lib/characters';
import { deleteUserAccount, registerUser } from '@/lib/identity';
import { newUid } from '@/lib/ids';
import { DEFAULT_SHARE_PERMISSIONS } from '@/lib/share-permissions';
import { getSharesFile, getUserDir } from '@/lib/storage';

import {
  createUserFolder,
  makeCharacter,
  readJson,
  removeDir,
  useTempDataDir,
} from '@tests/support';

const CHARACTER_ID = 'char-1';
const NOW = Date.parse('2026-05-12T18:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

let dataDir: string;
let uid: string;

async function seed(): Promise<void> {
  uid = newUid();
  await createUserFolder(uid, 'share-user', 'Share User');
  await saveCharacterToServer(
    uid,
    makeCharacter('dnd5e', { id: CHARACTER_ID }),
  );
}

function readShares(): {
  version: number;
  shares: Record<string, Record<string, unknown>>;
} {
  return readJson<{
    version: number;
    shares: Record<string, Record<string, unknown>>;
  }>(getSharesFile());
}

beforeEach(async () => {
  dataDir = useTempDataDir();
  await seed();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('issueShareToken', () => {
  it('возвращает токен, хранит только его хэш и одну запись на лист', async () => {
    const first = await issueShareToken(uid, CHARACTER_ID, { nowMs: NOW });

    expect(isShareToken(first.token)).toBe(true);
    expect(first.expiresAt).toBe(new Date(NOW + 30 * DAY).toISOString());

    const file = readShares();
    const hash = hashShareToken(first.token);
    expect(file.version).toBe(1);
    expect(Object.keys(file.shares)).toEqual([hash]);
    expect(JSON.stringify(file)).not.toContain(first.token);
    expect(file.shares[hash]).toMatchObject({
      uid,
      characterId: CHARACTER_ID,
      createdAt: new Date(NOW).toISOString(),
      expiresAt: first.expiresAt,
      includeHistory: false,
      permissions: DEFAULT_SHARE_PERMISSIONS,
    });

    const second = await issueShareToken(uid, CHARACTER_ID, {
      expiresInDays: 7,
      nowMs: NOW + 1000,
    });

    const afterRotate = readShares();
    expect(Object.keys(afterRotate.shares)).toEqual([
      hashShareToken(second.token),
    ]);
    expect(
      await resolveShareToken(first.token, { nowMs: NOW + 2000 }),
    ).toBeNull();
    expect(
      await resolveShareToken(second.token, { nowMs: NOW + 2000 }),
    ).toMatchObject({ uid, characterId: CHARACTER_ID });
  });

  it('включает историю только по явному флагу', async () => {
    const without = await issueShareToken(uid, CHARACTER_ID, { nowMs: NOW });
    expect(
      (await getShareForCharacter(uid, CHARACTER_ID, { nowMs: NOW }))
        ?.includeHistory,
    ).toBe(false);

    const withHistory = await issueShareToken(uid, CHARACTER_ID, {
      nowMs: NOW + 1000,
      includeHistory: true,
    });
    expect(
      await resolveShareToken(without.token, { nowMs: NOW + 2000 }),
    ).toBeNull();
    expect(
      await resolveShareToken(withHistory.token, { nowMs: NOW + 2000 }),
    ).toMatchObject({ includeHistory: true });
    expect(
      (await getShareForCharacter(uid, CHARACTER_ID, { nowMs: NOW + 2000 }))
        ?.includeHistory,
    ).toBe(true);
  });

  it('хранит права на необязательные разделы и отдаёт их в метаданных', async () => {
    const permissions = {
      notes: false,
      sheetNotes: true,
      backstory: false,
      quests: true,
    };
    const { token } = await issueShareToken(uid, CHARACTER_ID, {
      permissions,
      nowMs: NOW,
    });

    expect(await resolveShareToken(token, { nowMs: NOW })).toMatchObject({
      permissions,
    });
    expect(
      await getShareForCharacter(uid, CHARACTER_ID, { nowMs: NOW }),
    ).toMatchObject({ permissions });
    expect(readShares().shares[hashShareToken(token)]).toMatchObject({
      permissions,
    });
  });

  it('старая запись без permissions читается как «всё разрешено»', async () => {
    const { token } = await issueShareToken(uid, CHARACTER_ID, { nowMs: NOW });
    const file = readShares();
    for (const record of Object.values(file.shares)) {
      delete record.permissions;
    }
    fs.writeFileSync(getSharesFile(), JSON.stringify(file, null, 2));

    expect(await resolveShareToken(token, { nowMs: NOW })).toMatchObject({
      permissions: DEFAULT_SHARE_PERMISSIONS,
    });
  });

  it('поддерживает срок «до отзыва»', async () => {
    const { token, expiresAt } = await issueShareToken(uid, CHARACTER_ID, {
      expiresInDays: null,
      nowMs: NOW,
    });

    expect(expiresAt).toBeNull();
    expect(
      await resolveShareToken(token, { nowMs: NOW + 10 * 365 * DAY }),
    ).not.toBeNull();
  });

  it('истекает по сроку, не удаляя запись при чтении', async () => {
    const { token } = await issueShareToken(uid, CHARACTER_ID, {
      expiresInDays: 7,
      nowMs: NOW,
    });

    expect(await resolveShareToken(token, { nowMs: NOW + 7 * DAY })).toBeNull();
    expect(
      await getShareForCharacter(uid, CHARACTER_ID, { nowMs: NOW + 7 * DAY }),
    ).toBeNull();
    // Чтение не переписывает файл: запись остаётся до следующей записи/prune.
    expect(Object.keys(readShares().shares)).toHaveLength(1);
  });
});

describe('resolveShareToken', () => {
  it('возвращает владельца и id листа', async () => {
    const { token } = await issueShareToken(uid, CHARACTER_ID, { nowMs: NOW });

    expect(await resolveShareToken(token, { nowMs: NOW })).toMatchObject({
      uid,
      characterId: CHARACTER_ID,
      includeHistory: false,
      ownerName: 'Share User',
    });
  });

  it('не подтверждает мусорный токен', async () => {
    expect(await resolveShareToken('', { nowMs: NOW })).toBeNull();
    expect(await resolveShareToken('a'.repeat(43), { nowMs: NOW })).toBeNull();
  });

  it('перестаёт работать для заблокированного владельца', async () => {
    const { token } = await issueShareToken(uid, CHARACTER_ID, { nowMs: NOW });
    const userFile = `${getUserDir(uid)}/user.json`;
    const user = readJson(userFile);
    fs.writeFileSync(
      userFile,
      JSON.stringify({ ...user, isBlocked: true }, null, 2),
    );

    expect(await resolveShareToken(token, { nowMs: NOW })).toBeNull();
  });

  it('перестаёт работать после удаления профиля', async () => {
    const { token } = await issueShareToken(uid, CHARACTER_ID, { nowMs: NOW });
    fs.rmSync(getUserDir(uid), { recursive: true, force: true });

    expect(await resolveShareToken(token, { nowMs: NOW })).toBeNull();
  });

  it('переживает битый shares.json как fail closed', async () => {
    const { token } = await issueShareToken(uid, CHARACTER_ID, { nowMs: NOW });
    fs.writeFileSync(getSharesFile(), '{ broken', 'utf8');

    expect(await resolveShareToken(token, { nowMs: NOW })).toBeNull();
    expect(await getShareForCharacter(uid, CHARACTER_ID)).toBeNull();

    // Следующая выдача восстанавливает файл, а не падает на нём навсегда.
    const recovered = await issueShareToken(uid, CHARACTER_ID, {
      nowMs: NOW + 1,
    });
    expect(
      await resolveShareToken(recovered.token, { nowMs: NOW + 1 }),
    ).toMatchObject({ uid, characterId: CHARACTER_ID });
  });
});

describe('getShareForCharacter', () => {
  it('не отдаёт токен и возвращает только метаданные', async () => {
    const { token, createdAt, expiresAt } = await issueShareToken(
      uid,
      CHARACTER_ID,
      {
        nowMs: NOW,
      },
    );

    const share = await getShareForCharacter(uid, CHARACTER_ID, { nowMs: NOW });
    expect(share).toEqual({
      createdAt,
      expiresAt,
      includeHistory: false,
      permissions: DEFAULT_SHARE_PERMISSIONS,
    });
    expect(JSON.stringify(share)).not.toContain(token);
  });

  it('возвращает null для чужого листа', async () => {
    await issueShareToken(uid, CHARACTER_ID, { nowMs: NOW });
    expect(await getShareForCharacter(newUid(), CHARACTER_ID)).toBeNull();
  });
});

describe('updateShareForCharacter', () => {
  it('меняет права, не перевыпуская токен', async () => {
    const { token } = await issueShareToken(uid, CHARACTER_ID, {
      nowMs: NOW,
      includeHistory: false,
    });

    const updated = await updateShareForCharacter(uid, CHARACTER_ID, {
      permissions: {
        notes: false,
        sheetNotes: false,
        backstory: true,
        quests: false,
      },
      includeHistory: true,
      nowMs: NOW + 1000,
    });

    expect(updated).toMatchObject({ includeHistory: true });
    expect(updated?.permissions).toEqual({
      notes: false,
      sheetNotes: false,
      backstory: true,
      quests: false,
    });
    expect(await resolveShareToken(token, { nowMs: NOW + 1000 })).toMatchObject(
      {
        includeHistory: true,
        permissions: {
          notes: false,
          sheetNotes: false,
          backstory: true,
          quests: false,
        },
      },
    );
  });

  it('возвращает null без активной ссылки и не создаёт её', async () => {
    expect(
      await updateShareForCharacter(uid, CHARACTER_ID, {
        includeHistory: true,
        nowMs: NOW,
      }),
    ).toBeNull();
    expect(
      await getShareForCharacter(uid, CHARACTER_ID, { nowMs: NOW }),
    ).toBeNull();
  });

  it('не даёт обновить чужую ссылку', async () => {
    const { token } = await issueShareToken(uid, CHARACTER_ID, { nowMs: NOW });
    expect(
      await updateShareForCharacter(newUid(), CHARACTER_ID, {
        includeHistory: true,
        nowMs: NOW,
      }),
    ).toBeNull();
    expect(
      (await resolveShareToken(token, { nowMs: NOW }))?.includeHistory,
    ).toBe(false);
  });
});

describe('revoke', () => {
  it('отзывает ссылку листа и не падает повторно', async () => {
    const { token } = await issueShareToken(uid, CHARACTER_ID, { nowMs: NOW });

    expect(await revokeShareForCharacter(uid, CHARACTER_ID)).toBe(1);
    expect(await resolveShareToken(token, { nowMs: NOW })).toBeNull();
    expect(await revokeShareForCharacter(uid, CHARACTER_ID)).toBe(0);
  });

  it('отзывает все ссылки пользователя', async () => {
    const secondCharacter = 'char-2';
    await saveCharacterToServer(
      uid,
      makeCharacter('dnd5e', { id: secondCharacter }),
    );
    const first = await issueShareToken(uid, CHARACTER_ID, { nowMs: NOW });
    const second = await issueShareToken(uid, secondCharacter, { nowMs: NOW });

    expect(await revokeSharesForUser(uid)).toBe(2);
    expect(await resolveShareToken(first.token, { nowMs: NOW })).toBeNull();
    expect(await resolveShareToken(second.token, { nowMs: NOW })).toBeNull();
  });
});

describe('cleanup hooks', () => {
  it('удаление листа отзывает его ссылку', async () => {
    const { token } = await issueShareToken(uid, CHARACTER_ID, { nowMs: NOW });

    expect(await deleteCharacterFromServer(uid, CHARACTER_ID)).toBe(true);
    expect(await resolveShareToken(token, { nowMs: NOW })).toBeNull();
    expect(Object.keys(readShares().shares)).toHaveLength(0);
  });

  it('удаление аккаунта отзывает его ссылки', async () => {
    const registered = await registerUser(
      'share-delete-account',
      'test-pass-1234',
      'Share Delete',
      'amber cobalt lantern silver ember frost',
    );
    const ownerUid = registered.user?.uid;
    expect(ownerUid).toBeTruthy();
    await saveCharacterToServer(
      ownerUid as string,
      makeCharacter('dnd5e', { id: 'char-delete' }),
    );
    const { token } = await issueShareToken(ownerUid as string, 'char-delete', {
      nowMs: NOW,
    });

    const deleted = await deleteUserAccount(
      ownerUid as string,
      'test-pass-1234',
    );
    expect(deleted.success).toBe(true);
    expect(await resolveShareToken(token, { nowMs: NOW })).toBeNull();
  });
});
