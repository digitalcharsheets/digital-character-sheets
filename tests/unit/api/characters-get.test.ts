/**
 * GET /api/characters/[id]: один лист с `rev`, ETag по телу без `rev` и `304`.
 *
 * Валидатор обязан зависеть от содержимого, а не от счётчика: ручная правка
 * файла или восстановление из бэкапа не двигают `rev`, но клиент должен
 * увидеть новое тело.
 */

import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as characterGet } from '@/app/api/characters/[id]/route';
import { POST as charactersPost } from '@/app/api/characters/route';
import { listGameModules } from '@/games/registry';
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
import { json, params, req } from '@tests/support/http';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  resetAuthRateLimits();
});

afterEach(() => {
  removeDir(dataDir);
});

async function createSheet(uid: string, name = 'Кайн') {
  // Редакция — первая установленная: контракт эндпоинта не зависит от игры.
  const response = await charactersPost(
    json(
      makeCharacter(listGameModules()[0].id, { name }),
      await sessionHeaders(uid),
    ),
  );
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; name: string; rev: number };
}

function sheetPath(uid: string, id: string): string {
  return path.join(userPaths(dataDir, uid).charactersDir, `${id}.json`);
}

describe('GET /api/characters/[id]', () => {
  it('без сессии — 401', async () => {
    const res = await characterGet(
      req('http://localhost/api/characters/x'),
      params('x'),
    );
    expect(res.status).toBe(401);
  });

  it('небезопасный id — 400, неизвестный — 404', async () => {
    const { uid } = await loginAs('get-sheet');
    const headers = await sessionHeaders(uid);

    const unsafe = await characterGet(
      req('http://localhost/api/characters/x', 'GET', headers),
      params('..%2Fuser'),
    );
    expect(unsafe.status).toBe(400);

    const missing = await characterGet(
      req('http://localhost/api/characters/nope', 'GET', headers),
      params('nope'),
    );
    expect(missing.status).toBe(404);
  });

  it('отдаёт лист целиком с rev и private, no-cache', async () => {
    const { uid } = await loginAs('get-sheet');
    const headers = await sessionHeaders(uid);
    const created = await createSheet(uid);
    expect(created.rev).toBe(1);

    const res = await characterGet(
      req(`http://localhost/api/characters/${created.id}`, 'GET', headers),
      params(created.id),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-cache');
    expect(res.headers.get('etag')).toMatch(/^"[A-Za-z0-9_-]{27}"$/);

    const sheet = await res.json();
    expect(sheet.id).toBe(created.id);
    expect(sheet.name).toBe('Кайн');
    expect(sheet.rev).toBe(1);
    // Тело — весь лист, а не сводка.
    expect(sheet).toHaveProperty('stats');
  });

  it('повтор с If-None-Match — 304 без тела', async () => {
    const { uid } = await loginAs('get-sheet');
    const headers = await sessionHeaders(uid);
    const created = await createSheet(uid);

    const first = await characterGet(
      req(`http://localhost/api/characters/${created.id}`, 'GET', headers),
      params(created.id),
    );
    const etag = first.headers.get('etag')!;

    const second = await characterGet(
      req(`http://localhost/api/characters/${created.id}`, 'GET', {
        ...headers,
        'if-none-match': etag,
      }),
      params(created.id),
    );
    expect(second.status).toBe(304);
    expect(second.headers.get('etag')).toBe(etag);
    expect(await second.text()).toBe('');
  });

  it('ETag не зависит от rev, но зависит от тела', async () => {
    const { uid } = await loginAs('get-sheet');
    const headers = await sessionHeaders(uid);
    const created = await createSheet(uid);
    const file = sheetPath(uid, created.id);

    const first = await characterGet(
      req(`http://localhost/api/characters/${created.id}`, 'GET', headers),
      params(created.id),
    );
    const etag = first.headers.get('etag')!;

    // Счётчик вырос «мимо» записи (ручная правка файла) — валидатор тот же.
    fs.writeFileSync(
      file,
      JSON.stringify({ ...readJson(file), rev: 100 }),
      'utf8',
    );
    const revChanged = await characterGet(
      req(`http://localhost/api/characters/${created.id}`, 'GET', headers),
      params(created.id),
    );
    expect(revChanged.status).toBe(200);
    expect(revChanged.headers.get('etag')).toBe(etag);
    expect((await revChanged.json()).rev).toBe(100);

    // Тело изменилось, rev — нет: старый ETag больше не совпадает.
    fs.writeFileSync(
      file,
      JSON.stringify({ ...readJson(file), name: 'Другое имя' }),
      'utf8',
    );
    const bodyChanged = await characterGet(
      req(`http://localhost/api/characters/${created.id}`, 'GET', {
        ...headers,
        'if-none-match': etag,
      }),
      params(created.id),
    );
    expect(bodyChanged.status).toBe(200);
    expect(bodyChanged.headers.get('etag')).not.toBe(etag);
    expect((await bodyChanged.json()).name).toBe('Другое имя');
  });

  it('старый файл без rev читается как версия 0', async () => {
    const { uid } = await loginAs('get-sheet');
    const headers = await sessionHeaders(uid);
    const created = await createSheet(uid);
    const file = sheetPath(uid, created.id);

    const legacy = readJson(file) as Record<string, unknown>;
    delete legacy.rev;
    fs.writeFileSync(file, JSON.stringify(legacy), 'utf8');

    const res = await characterGet(
      req(`http://localhost/api/characters/${created.id}`, 'GET', headers),
      params(created.id),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).rev).toBe(0);
  });
});
