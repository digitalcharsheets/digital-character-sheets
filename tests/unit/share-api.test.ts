import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DELETE as shareDelete,
  GET as shareGet,
  PATCH as sharePatch,
  POST as sharePost,
} from '@/app/api/characters/[id]/share/route';
import { newUid } from '@/lib/ids';
import { saveCharacterToServer } from '@/lib/server-storage';
import { DEFAULT_SHARE_PERMISSIONS } from '@/lib/share-permissions';
import { getShareForCharacter, resolveShareToken } from '@/lib/shares';

import {
  createUserFolder,
  makeCharacter,
  removeDir,
  sessionHeaders,
  useTempDataDir,
} from '@tests/support';

const CHARACTER_ID = 'char-1';
const FOREIGN_CHARACTER_ID = 'foreign-1';

let dataDir: string;
let uid: string;
let headers: Record<string, string>;

const params = (id = CHARACTER_ID) => ({
  params: Promise.resolve({ id }),
});

function request(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  body?: unknown,
  requestHeaders: Record<string, string> = headers,
): Request {
  return new Request(`http://localhost/api/characters/${CHARACTER_ID}/share`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...requestHeaders,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(async () => {
  dataDir = useTempDataDir();
  uid = newUid();
  await createUserFolder(uid, 'share-api-user', 'Share API');
  await saveCharacterToServer(
    uid,
    makeCharacter('dnd5e', { id: CHARACTER_ID }),
  );
  headers = await sessionHeaders(uid);

  const foreignUid = newUid();
  await createUserFolder(foreignUid, 'share-foreign-user', 'Foreign');
  await saveCharacterToServer(
    foreignUid,
    makeCharacter('dnd5e', { id: FOREIGN_CHARACTER_ID }),
  );
});

afterEach(() => {
  removeDir(dataDir);
});

describe('GET/POST/DELETE /api/characters/[id]/share', () => {
  it('без сессии — 401 на всех методах', async () => {
    expect(
      (await shareGet(request('GET', undefined, {}), params())).status,
    ).toBe(401);
    expect((await sharePost(request('POST', {}, {}), params())).status).toBe(
      401,
    );
    expect(
      (await shareDelete(request('DELETE', undefined, {}), params())).status,
    ).toBe(401);
  });

  it('без ссылки возвращает active:false и no-store', async () => {
    const res = await shareGet(request('GET'), params());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, active: false });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('400 на небезопасный id и 404 на чужой лист', async () => {
    const invalid = await shareGet(
      request('GET', undefined, headers),
      params('../user'),
    );
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      success: false,
      reason: 'invalid_id',
    });

    const foreign = await shareGet(
      request('GET', undefined, headers),
      params(FOREIGN_CHARACTER_ID),
    );
    expect(foreign.status).toBe(404);
    expect(await foreign.json()).toMatchObject({
      success: false,
      reason: 'not_found',
    });
  });

  it('400 на недопустимый срок и битое тело', async () => {
    const invalidExpiry = await sharePost(
      request('POST', { expiresInDays: 14 }),
      params(),
    );
    expect(invalidExpiry.status).toBe(400);
    expect(await invalidExpiry.json()).toMatchObject({
      success: false,
      reason: 'invalid_expiry',
    });

    const broken = await sharePost(
      new Request(`http://localhost/api/characters/${CHARACTER_ID}/share`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: '{ broken',
      }),
      params(),
    );
    expect(broken.status).toBe(400);
  });

  it('создаёт ссылку, отдаёт токен один раз и не светит его в GET', async () => {
    const created = await sharePost(
      request('POST', { expiresInDays: 30 }),
      params(),
    );
    expect(created.status).toBe(201);

    const body = (await created.json()) as {
      success: boolean;
      token: string;
      path: string;
      createdAt: string;
      expiresAt: string;
    };
    expect(body.success).toBe(true);
    expect(body.path).toBe(`/share/${body.token}`);
    expect(await resolveShareToken(body.token)).toMatchObject({
      uid,
      characterId: CHARACTER_ID,
    });

    const status = await shareGet(request('GET'), params());
    expect(status.status).toBe(200);
    const statusBody = (await status.json()) as {
      active: boolean;
      token?: string;
      includeHistory: boolean;
      permissions: Record<string, boolean>;
    };
    expect(statusBody.active).toBe(true);
    expect(statusBody.includeHistory).toBe(false);
    expect(statusBody.permissions).toEqual(DEFAULT_SHARE_PERMISSIONS);
    expect(statusBody.token).toBeUndefined();
    expect(JSON.stringify(statusBody)).not.toContain(body.token);
  });

  it('включает историю по флагу и отвергает не-boolean', async () => {
    const invalid = await sharePost(
      request('POST', { includeHistory: 'yes' }),
      params(),
    );
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      reason: 'invalid_include_history',
    });

    const created = await sharePost(
      request('POST', { includeHistory: true }),
      params(),
    );
    expect(created.status).toBe(201);
    const body = (await created.json()) as {
      token: string;
      includeHistory: boolean;
    };
    expect(body.includeHistory).toBe(true);
    expect(await resolveShareToken(body.token)).toMatchObject({
      includeHistory: true,
    });

    const status = await shareGet(request('GET'), params());
    expect(await status.json()).toMatchObject({
      active: true,
      includeHistory: true,
    });
  });

  it('400 на недопустимые права и сохранение прав в ссылке', async () => {
    const invalid = await sharePost(
      request('POST', { permissions: { notes: 'no' } }),
      params(),
    );
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      reason: 'invalid_permissions',
    });

    const unknown = await sharePost(
      request('POST', { permissions: { notes: true, secrets: true } }),
      params(),
    );
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toMatchObject({
      reason: 'invalid_permissions',
    });

    const created = await sharePost(
      request('POST', {
        permissions: {
          notes: false,
          sheetNotes: true,
          backstory: false,
          quests: true,
        },
      }),
      params(),
    );
    expect(created.status).toBe(201);
    const body = (await created.json()) as {
      token: string;
      permissions: Record<string, boolean>;
    };
    expect(body.permissions).toEqual({
      notes: false,
      sheetNotes: true,
      backstory: false,
      quests: true,
    });
    expect(await resolveShareToken(body.token)).toMatchObject({
      permissions: body.permissions,
    });
  });

  it('PATCH меняет права активной ссылки, не перевыпуская токен', async () => {
    const created = (await (
      await sharePost(
        request('POST', {
          permissions: {
            notes: false,
            sheetNotes: true,
            backstory: false,
            quests: true,
          },
        }),
        params(),
      )
    ).json()) as { token: string };

    // Частичный PATCH: notes включается, остальные настройки не сбрасываются.
    const updated = await sharePatch(
      request('PATCH', {
        permissions: { notes: true },
        includeHistory: true,
      }),
      params(),
    );
    expect(updated.status).toBe(200);
    expect(updated.headers.get('cache-control')).toBe('no-store');
    const body = (await updated.json()) as {
      permissions: Record<string, boolean>;
      includeHistory: boolean;
      token?: string;
    };
    expect(body.permissions).toEqual({
      notes: true,
      sheetNotes: true,
      backstory: false,
      quests: true,
    });
    expect(body.includeHistory).toBe(true);
    expect(body.token).toBeUndefined();

    const resolved = await resolveShareToken(created.token);
    expect(resolved).toMatchObject({
      includeHistory: true,
      permissions: {
        notes: true,
        sheetNotes: true,
        backstory: false,
        quests: true,
      },
    });
  });

  it('PATCH: 400 на пустое/битое тело, 404 без активной ссылки', async () => {
    const noFields = await sharePatch(request('PATCH', {}), params());
    expect(noFields.status).toBe(400);
    expect(await noFields.json()).toMatchObject({ reason: 'no_changes' });

    const invalid = await sharePatch(
      request('PATCH', { permissions: { backstory: 1 } }),
      params(),
    );
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      reason: 'invalid_permissions',
    });

    const invalidHistory = await sharePatch(
      request('PATCH', { includeHistory: 'yes' }),
      params(),
    );
    expect(invalidHistory.status).toBe(400);
    expect(await invalidHistory.json()).toMatchObject({
      reason: 'invalid_include_history',
    });

    const missing = await sharePatch(
      request('PATCH', { includeHistory: true }),
      params(),
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({
      reason: 'share_not_found',
    });
  });

  it('перевыпуск убивает старую ссылку и оставляет одну запись', async () => {
    const first = (await (
      await sharePost(request('POST', {}), params())
    ).json()) as { token: string };

    const second = (await (
      await sharePost(request('POST', { expiresInDays: 90 }), params())
    ).json()) as { token: string };

    expect(second.token).not.toBe(first.token);
    expect(await resolveShareToken(first.token)).toBeNull();
    expect(await resolveShareToken(second.token)).not.toBeNull();
  });

  it('DELETE отзывает ссылку идемпотентно', async () => {
    const created = (await (
      await sharePost(request('POST', {}), params())
    ).json()) as { token: string };

    const revoked = await shareDelete(request('DELETE'), params());
    expect(revoked.status).toBe(200);
    expect(revoked.headers.get('cache-control')).toBe('no-store');
    expect(await resolveShareToken(created.token)).toBeNull();
    expect(await getShareForCharacter(uid, CHARACTER_ID)).toBeNull();

    const again = await shareDelete(request('DELETE'), params());
    expect(again.status).toBe(200);
  });
});
