/**
 * Валидация payload листа (SEC-10): лишние поля и id из тела не попадают в
 * файл, неверные типы дают 400 со списком полей, а не 500.
 */

import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PUT as characterPut } from '@/app/api/characters/[id]/route';
import { POST as charactersPost } from '@/app/api/characters/route';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';
import {
  resetWriteSeqGuard,
  saveCharacterToServer,
} from '@/lib/server-storage';
import type { Character } from '@/lib/types';

import {
  makeCharacter,
  readJson,
  removeDir,
  sessionHeaders,
  userPaths,
  useTempDataDir,
  writeHeaders,
} from '@tests/support';
import { loginAs } from '@tests/support/api-auth';
import { json, params } from '@tests/support/http';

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

/**
 * SEC-10: тело листа — входные данные. Раньше оно писалось как есть (`...body`),
 * поэтому в файл мог попасть любой JSON, а `id` из тела переписывал имя файла.
 * Теперь POST/PUT проверяются схемой редакции, служебные поля отбрасываются,
 * тело ограничено 1 МБ.
 */
describe('валидация payload листа (SEC-10)', () => {
  const sheetFile = (uid: string, id: string) =>
    path.join(userPaths(dataDir, uid).charactersDir, `${id}.json`);

  /** Один вызов фикстуры на файл: храповик считает упоминания игр в хосте. */
  const sheet = (overrides: Record<string, unknown> = {}) => ({
    ...makeCharacter('dnd5e'),
    ...overrides,
  });

  it('лишние поля и id из тела не попадают в файл', async () => {
    const { uid } = await loginAs('payload-extra');

    const res = await charactersPost(
      json(
        {
          ...sheet(),
          id: 'client-chosen-id',
          userId: 'someone-else',
          evil: 'pwned',
          nestedExtra: { deep: true },
        },
        await writeHeaders(uid),
      ),
    );

    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created.id).not.toBe('client-chosen-id');
    expect(created.userId).toBe(uid);

    const stored = readJson(sheetFile(uid, created.id));
    expect(stored.evil).toBeUndefined();
    expect(stored.nestedExtra).toBeUndefined();
    expect(stored.userId).toBe(uid);
  });

  it('неверная структура (`stats` строкой) → 400 со списком полей', async () => {
    const { uid } = await loginAs('payload-bad');

    const res = await charactersPost(
      json(
        { ...sheet(), stats: 'строка вместо блока' },
        await writeHeaders(uid),
      ),
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.reason).toBe('invalid_payload');
    expect(JSON.stringify(body.issues)).toContain('stats');
    // Ничего не записано: валидация идёт до записи файла.
    expect(fs.existsSync(userPaths(dataDir, uid).charactersDir)).toBe(false);
  });

  it('PUT с неверным типом → 400 и файл не меняется', async () => {
    const { uid } = await loginAs('payload-put-bad');
    const created = await (
      await charactersPost(json({ ...sheet() }, await writeHeaders(uid)))
    ).json();
    const before = readJson(sheetFile(uid, created.id));

    const res = await characterPut(
      json({ stats: 'строка вместо блока' }, await writeHeaders(uid)),
      params(created.id),
    );

    expect(res.status).toBe(400);
    expect((await res.json()).reason).toBe('invalid_payload');
    expect(readJson(sheetFile(uid, created.id))).toEqual(before);
  });

  it('слишком длинное имя → 400 и лист не создаётся', async () => {
    const { uid } = await loginAs('payload-long-name');
    const res = await charactersPost(
      json({ ...sheet(), name: 'x'.repeat(201) }, await writeHeaders(uid)),
    );

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.reason).toBe('invalid_payload');
    expect(JSON.stringify(body.issues)).toContain('name');
    expect(fs.existsSync(userPaths(dataDir, uid).charactersDir)).toBe(false);
  });

  it('дробный уровень и отрицательный класс брони → 400', async () => {
    const { uid } = await loginAs('payload-number-bounds');

    for (const patch of [
      { level: 3.5 },
      { level: -1 },
      { armorClass: -1 },
      { armorClass: 101 },
      { hitPoints: { current: 5, max: -1 } },
    ]) {
      const res = await charactersPost(
        json({ ...sheet(), ...patch }, await writeHeaders(uid)),
      );
      expect(res.status, JSON.stringify(patch)).toBe(400);
      expect((await res.json()).reason).toBe('invalid_payload');
    }
  });

  it('массив предметов сверх лимита → 400, а не молчаливое усечение', async () => {
    const { uid } = await loginAs('payload-too-many-items');
    const inventory = Array.from({ length: 501 }, (_, index) => ({
      id: `item-${index}`,
      name: `Item ${index}`,
      status: 'default',
    }));
    const res = await charactersPost(
      json({ ...sheet(), inventory }, await writeHeaders(uid)),
    );

    expect(res.status).toBe(400);
    expect((await res.json()).reason).toBe('invalid_payload');
  });

  it('PUT не маскирует уже существующее нарушение при правке того же поля', async () => {
    const { uid } = await loginAs('payload-preexisting-long');
    const existing = sheet({ name: 'x'.repeat(300) });
    await saveCharacterToServer(uid, existing as Character);

    const bad = await characterPut(
      json({ name: 'y'.repeat(300) }, await writeHeaders(uid)),
      params(existing.id),
    );
    expect(bad.status).toBe(400);
    expect((await bad.json()).reason).toBe('invalid_payload');

    // Несвязанное поле по-прежнему можно сохранить: старый лист не заперт.
    const good = await characterPut(
      json({ notes: 'Still editable' }, await writeHeaders(uid)),
      params(existing.id),
    );
    expect(good.status).toBe(200);
  });

  it('PUT с именем сверх лимита → 400 и файл не меняется', async () => {
    const { uid } = await loginAs('payload-put-long-name');
    const created = await (
      await charactersPost(json({ ...sheet() }, await writeHeaders(uid)))
    ).json();
    const before = readJson(sheetFile(uid, created.id));

    const res = await characterPut(
      json({ name: 'x'.repeat(201) }, await writeHeaders(uid)),
      params(created.id),
    );

    expect(res.status).toBe(400);
    expect((await res.json()).reason).toBe('invalid_payload');
    expect(readJson(sheetFile(uid, created.id))).toEqual(before);
  });

  it('PUT отбрасывает поля вне схемы и служебные ключи', async () => {
    const { uid } = await loginAs('payload-put-extra');
    const created = await (
      await charactersPost(json({ ...sheet() }, await writeHeaders(uid)))
    ).json();

    const res = await characterPut(
      json(
        { name: 'Renamed Sheet', evil: 'pwned', userId: 'someone-else' },
        await writeHeaders(uid),
      ),
      params(created.id),
    );

    expect(res.status).toBe(200);
    const stored = readJson(sheetFile(uid, created.id));
    expect(stored.name).toBe('Renamed Sheet');
    expect(stored.evil).toBeUndefined();
    expect(stored.userId).toBe(uid);
  });

  it('тело больше 1 МБ → 413 (POST и PUT)', async () => {
    const { uid } = await loginAs('payload-huge');
    const huge = 'x'.repeat(1_100_000);

    const post = await charactersPost(
      json({ ...sheet(), backstory: huge }, await writeHeaders(uid)),
    );
    expect(post.status).toBe(413);
    expect((await post.json()).reason).toBe('payload_too_large');

    const created = await (
      await charactersPost(json({ ...sheet() }, await writeHeaders(uid)))
    ).json();
    const put = await characterPut(
      json({ backstory: huge }, await writeHeaders(uid)),
      params(created.id),
    );
    expect(put.status).toBe(413);
    expect((await put.json()).reason).toBe('payload_too_large');
  });
});

/**
 * SEC-8: старый публичный импорт из Firestore-экспорта убран из рантайма. Он
 * создавал аккаунты с паролем `1234` без аутентификации и отдавал пароли в
 * ответе. Вместо него — аутентифицированный `POST /api/import` конверта
 * dcs-export; `GET` на пути отвечает `405`.
 */
describe('легаси /api/import удалён (SEC-8)', () => {
  it('GET не экспортируется, новый импорт — только POST', async () => {
    const route = await import('@/app/api/import/route');
    expect('GET' in route).toBe(false);
    expect(typeof route.POST).toBe('function');
  });

  it('сервер не экспортирует createImportedUser', async () => {
    const serverAuth = await import('@/lib/server-auth');
    expect('createImportedUser' in serverAuth).toBe(false);
  });
});
