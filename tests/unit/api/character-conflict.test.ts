/**
 * Конфликт записи листа: `If-Match` по `rev` под per-sheet lock.
 *
 * Повторная запись с той же версии получает `409 rev_mismatch` с текущим
 * листом и не трогает файл, историю и счётчик. Missing header пока допустим
 * пока допустим и помечается `Warning`; битый — `400`.
 */

import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PUT as characterPut } from '@/app/api/characters/[id]/route';
import { POST as charactersPost } from '@/app/api/characters/route';
import { listGameModules } from '@/games/registry';
import { readHistory } from '@/lib/character-history';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';
import { resetWriteSeqGuard } from '@/lib/server-storage';

import {
  makeCharacter,
  readJson,
  removeDir,
  sessionHeaders,
  userPaths,
  useTempDataDir,
} from '@tests/support';
import { loginAs } from '@tests/support/api-auth';
import { json, params } from '@tests/support/http';

const pluginId = listGameModules()[0].id;
let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  resetWriteSeqGuard();
  resetAuthRateLimits();
});

afterEach(() => {
  removeDir(dataDir);
  resetWriteSeqGuard();
});

async function createSheet(uid: string, name = 'Кайн') {
  const response = await charactersPost(
    json(makeCharacter(pluginId, { name }), await sessionHeaders(uid)),
  );
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; name: string; rev: number };
}

function put(
  id: string,
  body: Record<string, unknown>,
  extra: Record<string, string> = {},
) {
  return characterPut(json(body, { ...extra }), params(id)).then(
    async (response) => ({
      response,
      json: (await response.json()) as Record<string, any>,
    }),
  );
}

function sheetFile(uid: string, id: string): string {
  return path.join(userPaths(dataDir, uid).charactersDir, `${id}.json`);
}

describe('If-Match по rev', () => {
  it('совпавшая версия применяет патч и поднимает rev', async () => {
    const { uid } = await loginAs('conflict-ok');
    const created = await createSheet(uid);
    const headers = { ...(await sessionHeaders(uid)), 'if-match': '"1"' };

    const { response, json: body } = await put(
      created.id,
      { name: 'Версия 2' },
      headers,
    );

    expect(response.status).toBe(200);
    expect(body.name).toBe('Версия 2');
    expect(body.rev).toBe(2);
    expect(readJson(sheetFile(uid, created.id)).rev).toBe(2);
  });

  it('повтор с той же версии — 409, файл и история не меняются', async () => {
    const { uid } = await loginAs('conflict-stale');
    const created = await createSheet(uid);
    const first = await put(
      created.id,
      { name: 'Первая правка' },
      { ...(await sessionHeaders(uid)), 'if-match': '"1"' },
    );
    expect(first.response.status).toBe(200);
    expect(first.json.rev).toBe(2);

    const second = await put(
      created.id,
      { name: 'Вторая правка' },
      { ...(await sessionHeaders(uid)), 'if-match': '"1"' },
    );

    expect(second.response.status).toBe(409);
    expect(second.json).toMatchObject({
      success: false,
      reason: 'rev_mismatch',
      rev: 2,
    });
    // Ответ несёт текущий лист: клиенту не нужен отдельный GET.
    expect(second.json.character.name).toBe('Первая правка');
    expect(second.json.character.rev).toBe(2);

    const stored = readJson(sheetFile(uid, created.id));
    expect(stored.name).toBe('Первая правка');
    expect(stored.rev).toBe(2);

    // 409 — не ревизия: история не выросла (create + один save).
    const history = await readHistory(uid, created.id);
    expect(history.revisions).toHaveLength(2);
    expect(JSON.stringify(history.revisions)).not.toContain('Вторая правка');
  });

  it('без If-Match — 428, файл не тронут', async () => {
    const { uid } = await loginAs('conflict-legacy-client');
    const created = await createSheet(uid);

    const { response, json: body } = await put(
      created.id,
      { name: 'Старый клиент' },
      await sessionHeaders(uid),
    );

    expect(response.status).toBe(428);
    expect(body.reason).toBe('if_match_required');
    const stored = JSON.parse(
      fs.readFileSync(sheetFile(uid, created.id), 'utf8'),
    );
    expect(stored.name).toBe('Кайн');
    expect(stored.rev).toBe(1);
  });

  it('If-Match * принимает любую существующую версию', async () => {
    const { uid } = await loginAs('conflict-star');
    const created = await createSheet(uid);

    const { response } = await put(
      created.id,
      { name: 'Звезда' },
      { ...(await sessionHeaders(uid)), 'if-match': '*' },
    );
    expect(response.status).toBe(200);
  });

  it('битый If-Match — 400 invalid_if_match, файл не тронут', async () => {
    const { uid } = await loginAs('conflict-bad-header');
    const created = await createSheet(uid);

    for (const value of ['abc', 'W/"1"', '1', '']) {
      const { response, json: body } = await put(
        created.id,
        { name: 'Не должно примениться' },
        { ...(await sessionHeaders(uid)), 'if-match': value },
      );
      expect(response.status, `значение ${value}`).toBe(400);
      expect(body.reason).toBe('invalid_if_match');
    }

    expect(readJson(sheetFile(uid, created.id)).rev).toBe(1);
  });

  it('legacy-файл без rev: If-Match "0" проходит и даёт rev 1', async () => {
    const { uid } = await loginAs('conflict-legacy-sheet');
    const created = await createSheet(uid);
    const file = sheetFile(uid, created.id);
    const legacy = readJson(file) as Record<string, unknown>;
    delete legacy.rev;
    fs.writeFileSync(file, JSON.stringify(legacy), 'utf8');

    const { response, json: body } = await put(
      created.id,
      { name: 'Из legacy' },
      { ...(await sessionHeaders(uid)), 'if-match': '"0"' },
    );
    expect(response.status).toBe(200);
    expect(body.rev).toBe(1);
  });

  it('неизвестный лист — 404, а не 409', async () => {
    const { uid } = await loginAs('conflict-missing');
    const { response } = await put(
      'nope',
      { name: 'X' },
      { ...(await sessionHeaders(uid)), 'if-match': '"5"' },
    );
    expect(response.status).toBe(404);
  });
});
