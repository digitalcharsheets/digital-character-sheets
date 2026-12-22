import fs from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  GET as charactersGet,
  POST as charactersPost,
} from '@/app/api/characters/route';
import { listGameModules } from '@/games/registry';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';

import {
  makeCharacter,
  removeDir,
  sessionHeaders,
  useTempDataDir,
} from '@tests/support';
import { loginAs } from '@tests/support/api-auth';
import { json, req } from '@tests/support/http';

/**
 * `?view=summary` и ETag/304: аддитивный контракт, старый GET не меняется.
 * Summary отдаёт готовую подпись `CardSummary` и зависит от языка запроса:
 * язык входит в ETag, ответ помечен `Vary`, RU/EN не залипают друг на друге.
 */

const URL = 'http://localhost/api/characters';

let dataDir = '';

beforeEach(() => {
  dataDir = useTempDataDir();
  resetAuthRateLimits();
});

afterEach(() => {
  removeDir(dataDir);
  delete process.env.DCS_DATA_DIR;
});

async function createSheet(
  uid: string,
  name: string,
  overrides: Record<string, unknown> = {},
) {
  const payload = makeCharacter(listGameModules()[0].id, {
    name,
    ...overrides,
  });
  const response = await charactersPost(
    json(payload, await sessionHeaders(uid)),
  );
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; name: string };
}

describe('GET /api/characters', () => {
  it('summary возвращает только карточки, полный GET — листы', async () => {
    const { uid } = await loginAs('summary-user');
    const first = await createSheet(uid, 'Первый');
    const second = await createSheet(uid, 'Второй');

    const full = await charactersGet(
      req(URL, 'GET', await sessionHeaders(uid)),
    );
    expect(full.status).toBe(200);
    const sheets = (await full.json()) as Array<Record<string, unknown>>;
    expect(sheets).toHaveLength(2);
    expect(sheets[0]).toHaveProperty('stats');
    // Полный GET отдаёт серверный счётчик, сводка — нет: клиенту карточек он
    // не нужен, а форма ответа остаётся прежней.
    expect(sheets[0].rev).toBe(1);

    const summary = await charactersGet(
      req(`${URL}?view=summary`, 'GET', await sessionHeaders(uid)),
    );
    expect(summary.status).toBe(200);
    expect(summary.headers.get('cache-control')).toBe('private, no-cache');
    expect(summary.headers.get('vary')).toContain('Cookie');
    expect(summary.headers.get('vary')).toContain('Accept-Language');
    const cards = (await summary.json()) as Array<Record<string, unknown>>;
    expect(cards).toHaveLength(2);
    expect(cards.map((card) => card.name).sort()).toEqual(
      [first.name, second.name].sort(),
    );
    // Сводка — только карточные поля: id/имя/система/mtime и готовая подпись
    // плагина; ни полного листа, ни серверного `rev`.
    expect(Object.keys(cards[0]).sort()).toEqual([
      'cardSummary',
      'id',
      'name',
      'systemId',
      'updatedAt',
    ]);
    expect(cards[0]).toMatchObject({
      id: expect.any(String),
      name: expect.any(String),
      systemId: expect.any(String),
      updatedAt: expect.any(String),
      cardSummary: { text: expect.any(String), badgeVariant: 'default' },
    });
    expect(cards[0]).not.toHaveProperty('stats');
    expect(cards[0]).not.toHaveProperty('rev');
  });

  it('summary: подпись CardSummary локализована, язык входит в ETag', async () => {
    const { uid } = await loginAs('summary-lang');
    // Уровень D&D — производная от опыта (900 XP = 3 уровень).
    await createSheet(uid, 'Lang Hero', {
      characterClass: 'Fighter',
      level: 3,
      experiencePoints: 900,
    });
    const headers = await sessionHeaders(uid);

    const en = await charactersGet(
      req(`${URL}?view=summary`, 'GET', {
        ...headers,
        'accept-language': 'en',
      }),
    );
    expect(en.status).toBe(200);
    const etagEn = en.headers.get('etag')!;
    const enCard = ((await en.json()) as Array<Record<string, any>>)[0];
    expect(enCard.cardSummary).toEqual({
      text: 'Lvl 3 Fighter',
      badgeVariant: 'default',
    });

    // Тот же ETag с другим языком не должен давать 304: подпись другая.
    const ru = await charactersGet(
      req(`${URL}?view=summary`, 'GET', {
        ...headers,
        'accept-language': 'ru',
        'if-none-match': etagEn,
      }),
    );
    expect(ru.status).toBe(200);
    const etagRu = ru.headers.get('etag')!;
    expect(etagRu).not.toBe(etagEn);
    expect(ru.headers.get('vary')).toContain('Accept-Language');
    const ruCard = ((await ru.json()) as Array<Record<string, any>>)[0];
    expect(ruCard.cardSummary).toEqual({
      text: 'Ур. 3 Воин',
      badgeVariant: 'default',
    });

    // Повтор на том же языке — 304 без тела и с тем же Vary.
    const ruRepeat = await charactersGet(
      req(`${URL}?view=summary`, 'GET', {
        ...headers,
        'accept-language': 'ru',
        'if-none-match': etagRu,
      }),
    );
    expect(ruRepeat.status).toBe(304);
    expect(ruRepeat.headers.get('etag')).toBe(etagRu);
    expect(ruRepeat.headers.get('vary')).toContain('Accept-Language');
    expect(await ruRepeat.text()).toBe('');

    // Cookie `dcs_language` важнее Accept-Language (как в resolveRequestLanguage).
    const cookieRu = await charactersGet(
      req(`${URL}?view=summary`, 'GET', {
        ...headers,
        cookie: `${headers.cookie}; dcs_language=ru`,
        'accept-language': 'en',
      }),
    );
    expect(cookieRu.status).toBe(200);
    expect(cookieRu.headers.get('etag')).toBe(etagRu);
    const cookieCard = (
      (await cookieRu.json()) as Array<Record<string, any>>
    )[0];
    expect(cookieCard.cardSummary.text).toBe('Ур. 3 Воин');
  });

  it('summary 200 повторно не читает листы: кэш по подписи и языку', async () => {
    const { uid } = await loginAs('summary-cache');
    await createSheet(uid, 'Первый');
    await createSheet(uid, 'Второй');
    const headers = { ...(await sessionHeaders(uid)), 'accept-language': 'en' };

    const first = await charactersGet(
      req(`${URL}?view=summary`, 'GET', headers),
    );
    expect(first.status).toBe(200);
    const etag = first.headers.get('etag');
    const firstBody = await first.text();

    const readSpy = vi.spyOn(fs, 'readFile');
    try {
      const second = await charactersGet(
        req(`${URL}?view=summary`, 'GET', headers),
      );
      expect(second.status).toBe(200);
      expect(await second.text()).toBe(firstBody);
      expect(second.headers.get('etag')).toBe(etag);
      const characterReads = readSpy.mock.calls.filter(([file]) =>
        String(file).includes(`${path.sep}characters${path.sep}`),
      ).length;
      expect(characterReads).toBe(0);
    } finally {
      readSpy.mockRestore();
    }
  });

  it('ETag: повторный GET с If-None-Match — 304 без тела', async () => {
    const { uid } = await loginAs('etag-user');
    await createSheet(uid, 'ETag');

    const headers = await sessionHeaders(uid);
    const first = await charactersGet(req(URL, 'GET', headers));
    expect(first.status).toBe(200);
    const etag = first.headers.get('etag');
    expect(etag).toMatch(/^"[A-Za-z0-9_-]{27}"$/);

    const second = await charactersGet(
      req(URL, 'GET', { ...headers, 'if-none-match': etag! }),
    );
    expect(second.status).toBe(304);
    expect(second.headers.get('etag')).toBe(etag);
    expect(await second.text()).toBe('');

    // Другой ответ — другой валидатор.
    const updated = await createSheet(uid, 'Второй ETag');
    expect(updated.id).toBeTruthy();
    const third = await charactersGet(req(URL, 'GET', headers));
    expect(third.headers.get('etag')).not.toBe(etag);
  });
});

it('304 проверяется по дешёвой подписи, без parse листов', async () => {
  const { uid } = await loginAs('etag-cheap');
  await createSheet(uid, 'ETag cheap');

  const headers = await sessionHeaders(uid);
  const first = await charactersGet(req(URL, 'GET', headers));
  const etag = first.headers.get('etag')!;

  // 304 должен проверяться по readdir+stat: если файл листа читается
  // (parse/derive), счётчик поймает путь `/characters/` в readFile.
  const readSpy = vi.spyOn(fs, 'readFile');
  try {
    const second = await charactersGet(
      req(URL, 'GET', { ...headers, 'if-none-match': etag }),
    );
    expect(second.status).toBe(304);
    expect(await second.text()).toBe('');
    const characterReads = readSpy.mock.calls.filter(([file]) =>
      String(file).includes(`${path.sep}characters${path.sep}`),
    ).length;
    expect(characterReads).toBe(0);
  } finally {
    readSpy.mockRestore();
  }
});
