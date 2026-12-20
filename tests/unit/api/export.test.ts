/**
 * GET /api/export: только свои листы, 404 на неизвестный id и отсутствие
 * служебных и legacy-полей (userId, gameSystem, migrated*, Firestore) в
 * выгрузке.
 */

import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as charactersPost } from '@/app/api/characters/route';
import { GET as exportGet } from '@/app/api/export/route';
import { resetWriteSeqGuard } from '@/lib/characters';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';

import {
  makeCharacter,
  readJson,
  removeDir,
  sessionHeaders,
  userPaths,
  useTempDataDir,
} from '@tests/support';
import { loginAs } from '@tests/support/api-auth';
import { json, req } from '@tests/support/http';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  resetWriteSeqGuard();
  // Лимитер auth-роутов переживает тест (синглтон), поэтому его история
  // сбрасывается вместе с каталогом данных.
  resetAuthRateLimits();
});

afterEach(() => {
  removeDir(dataDir);
  resetWriteSeqGuard();
});

describe('/api/export', () => {
  it('без сессии — 401', async () => {
    const res = await exportGet(req('http://localhost/api/export'));
    expect(res.status).toBe(401);
  });

  it('отдаёт список и одного персонажа, 404 на неизвестный id', async () => {
    const { uid } = await loginAs('user-exp');
    const created = await (
      await charactersPost(
        json({ ...makeCharacter('dnd5e') }, await sessionHeaders(uid)),
      )
    ).json();

    const list = await exportGet(
      req('http://localhost/api/export', 'GET', await sessionHeaders(uid)),
    );
    expect(list.status).toBe(200);
    expect(Array.isArray(await list.json())).toBe(true);

    const single = await exportGet(
      req(
        `http://localhost/api/export?characterId=${created.id}`,
        'GET',
        await sessionHeaders(uid),
      ),
    );
    expect(single.status).toBe(200);
    expect((await single.json()).name).toBe(created.name);

    const missing = await exportGet(
      req(
        'http://localhost/api/export?characterId=nope',
        'GET',
        await sessionHeaders(uid),
      ),
    );
    expect(missing.status).toBe(404);
    expect(missing.headers.get('cache-control')).toBe('no-store');
    expect(await missing.json()).toMatchObject({
      success: false,
      error: 'Character not found.',
      reason: 'not_found',
    });
  });

  it('не отдаёт служебные и legacy-поля, но сохраняет данные', async () => {
    const { uid } = await loginAs('user-exp');
    const created = await (
      await charactersPost(
        json({ ...makeCharacter('dnd5e') }, await sessionHeaders(uid)),
      )
    ).json();

    // Имитируем файл с провенансом и полями прежних версий: дописываем их
    // прямо в лист на диске.
    const file = path.join(
      userPaths(dataDir, uid).charactersDir,
      `${created.id}.json`,
    );
    const raw = readJson(file);
    raw.migratedFrom = 'firestore';
    raw.migratedAt = '2026-11-08T19:42:47Z';
    raw.migratedFromUid = '0bopfOtu5uV3zeC1I3rzLygaU5f1';
    raw.originalFirebaseId = 'fb-1';
    raw['Document ID'] = 'users/fb/characterSheets/x';
    raw.gameSystem = 'Old System';
    raw.advancedPath = 'A';
    raw.alternatePath = 'B';
    raw._key = 'old';
    raw.email = 'legacy@example.test';
    fs.writeFileSync(file, JSON.stringify(raw), 'utf8');

    const res = await exportGet(
      req('http://localhost/api/export', 'GET', await sessionHeaders(uid)),
    );
    expect(res.status).toBe(200);
    const list = await res.json();
    const item = list.find((c: any) => c.id === created.id);

    expect(item).toBeDefined();
    expect(item.name).toBe(created.name);
    expect(item.userId).toBeUndefined();
    expect(item.rev).toBeUndefined();
    for (const field of [
      'gameSystem',
      'advancedPath',
      'alternatePath',
      'migratedFrom',
      'migratedAt',
      'migratedFromUid',
      'originalFirebaseId',
      'Document ID',
      '_key',
      'email',
    ]) {
      expect(item[field], field).toBeUndefined();
    }

    // На диске поля остаются — чистим только на выходе.
    const onDisk = readJson(file);
    expect(onDisk.migratedFromUid).toBe('0bopfOtu5uV3zeC1I3rzLygaU5f1');
    expect(onDisk.gameSystem).toBe('Old System');

    // Одиночная выгрузка чистит те же поля.
    const single = await exportGet(
      req(
        `http://localhost/api/export?characterId=${created.id}`,
        'GET',
        await sessionHeaders(uid),
      ),
    );
    expect(single.status).toBe(200);
    const one = await single.json();
    expect(one.migratedFromUid).toBeUndefined();
    expect(one.gameSystem).toBeUndefined();
    expect(one['Document ID']).toBeUndefined();
  });
});

/**
 * RECOVERY (SEC-1, SEC-4): восстановление доступа через API.
 *
 * Флоу: `recover/verify` проверяет фразу ЦЕЛИКОМ и отдаёт одноразовый токен
 * (без Set-Cookie), `recover/update` по этому токену меняет пароль и фразу.
 * Логин в теле `update` ничего не доказывает и не принимается.
 */
