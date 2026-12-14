import crypto from 'node:crypto';
import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DELETE as displayDelete,
  GET as displayGet,
  POST as displayPost,
} from '@/app/api/parties/[id]/display/route';
import { normalizeDisplayToken, resolvePartyDisplay } from '@/lib/display';
import { updateParty } from '@/lib/parties';
import { getPartyFile } from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';
import { json, req } from '@tests/support/http';
import { paramsFor, partyUrl, setupParty } from '@tests/support/party-http';

/**
 * Ссылка экрана игроков: выпуск/перевыпуск/отзыв, хранение только хэша,
 * срок, права мастера и поведение на архивном столе.
 */

let dataDir: string;
let party: { id: string };
let gmCookie: string;
let playerCookie: string;

beforeEach(async () => {
  dataDir = useTempDataDir();
  const setup = await setupParty('display');
  party = setup.party;
  gmCookie = setup.gmCookie;
  playerCookie = setup.playerCookie;
});

afterEach(() => {
  removeDir(dataDir);
});

function partyFileText(): string {
  const file = getPartyFile(party.id);
  if (!file) throw new Error('unexpected party id');
  return fs.readFileSync(file, 'utf8');
}

async function issue(): Promise<{ token: string; path: string }> {
  const response = await displayPost(
    json({}, { cookie: gmCookie }),
    paramsFor(party.id),
  );
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.success).toBe(true);
  return { token: body.token as string, path: body.path as string };
}

describe('/api/parties/[id]/display', () => {
  it('выпускает ссылку и хранит только хэш', async () => {
    const { token, path } = await issue();
    expect(token).toMatch(
      /^[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){3}$/,
    );
    expect(path).toBe(`/display/${token}`);

    const text = partyFileText();
    expect(text).not.toContain(token);
    const expectedHash = crypto
      .createHash('sha256')
      .update(token, 'utf8')
      .digest('hex');
    expect(text).toContain(expectedHash);
    expect(text).not.toContain('"hash":"' + token);

    const status = await displayGet(
      req(partyUrl(party.id, '/display'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(status.status).toBe(200);
    // Ссылка восстанавливается из HMAC и совпадает с выданной.
    expect((await status.json()).display).toMatchObject({
      active: true,
      displayable: true,
      token,
      path,
    });
  });

  it('показывает ссылку повторно и честно сообщает о смене секрета', async () => {
    const previousKey = process.env.DCS_INVITE_KEY;
    // Стабильный ключ 32 байта, чтобы производная не зависела от data-dir.
    process.env.DCS_INVITE_KEY = Buffer.alloc(32, 7).toString('base64');
    try {
      const issued = await issue();
      const repeated = await displayGet(
        req(partyUrl(party.id, '/display'), 'GET', { cookie: gmCookie }),
        paramsFor(party.id),
      );
      expect((await repeated.json()).display).toMatchObject({
        active: true,
        displayable: true,
        token: issued.token,
        path: issued.path,
      });

      // Сменился ключ инстанса: хэш на диске цел (старый токен ещё
      // резолвится), но восстановить адрес нельзя — панель просит перевыпуск.
      process.env.DCS_INVITE_KEY = Buffer.alloc(32, 9).toString('base64');
      const stale = await displayGet(
        req(partyUrl(party.id, '/display'), 'GET', { cookie: gmCookie }),
        paramsFor(party.id),
      );
      const staleBody = await stale.json();
      expect(staleBody.display).toMatchObject({
        active: true,
        state: 'stale',
        displayable: false,
      });
      expect(staleBody.display.token).toBeUndefined();
      expect(await resolvePartyDisplay(issued.token)).not.toBeNull();
    } finally {
      if (previousKey === undefined) delete process.env.DCS_INVITE_KEY;
      else process.env.DCS_INVITE_KEY = previousKey;
    }
  });

  it('перевыпуск гасит прежний токен, отзыв — текущий', async () => {
    const first = await issue();
    expect(await resolvePartyDisplay(first.token)).not.toBeNull();

    const second = await issue();
    expect(await resolvePartyDisplay(first.token)).toBeNull();
    expect(await resolvePartyDisplay(second.token)).not.toBeNull();

    const revoked = await displayDelete(
      req(partyUrl(party.id, '/display'), 'DELETE', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(revoked.status).toBe(200);
    expect(await resolvePartyDisplay(second.token)).toBeNull();
    expect(partyFileText()).not.toContain('"display"');

    const status = await displayGet(
      req(partyUrl(party.id, '/display'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect((await status.json()).display).toEqual({
      active: false,
      state: 'none',
    });

    // Повторный отзыв безвреден: экран уже закрыт.
    const repeated = await displayDelete(
      req(partyUrl(party.id, '/display'), 'DELETE', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(repeated.status).toBe(200);
  });

  it('проверяет срок ссылки', async () => {
    for (const days of [0, 366, 1.5, '30']) {
      const response = await displayPost(
        json({ days }, { cookie: gmCookie }),
        paramsFor(party.id),
      );
      expect(response.status).toBe(400);
      expect((await response.json()).reason).toBe('invalid_payload');
    }

    const response = await displayPost(
      json({ days: 30 }, { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    const expiresAt = Date.parse(body.expiresAt);
    const expected = Date.now() + 30 * 24 * 60 * 60 * 1000;
    expect(Math.abs(expiresAt - expected)).toBeLessThan(60_000);

    // Подставляем «прошедшее» время: просроченная ссылка не резолвится.
    const resolved = await resolvePartyDisplay(body.token, {
      nowMs: expiresAt + 1000,
    });
    expect(resolved).toBeNull();
  });

  it('только мастер управляет ссылкой', async () => {
    const anonymous = await displayPost(
      req(partyUrl(party.id, '/display'), 'POST'),
      paramsFor(party.id),
    );
    expect(anonymous.status).toBe(401);

    for (const action of [
      () =>
        displayGet(
          req(partyUrl(party.id, '/display'), 'GET', { cookie: playerCookie }),
          paramsFor(party.id),
        ),
      () =>
        displayPost(json({}, { cookie: playerCookie }), paramsFor(party.id)),
      () =>
        displayDelete(
          req(partyUrl(party.id, '/display'), 'DELETE', {
            cookie: playerCookie,
          }),
          paramsFor(party.id),
        ),
    ]) {
      const response = await action();
      expect(response.status).toBe(403);
      expect((await response.json()).reason).toBe('gm_required');
    }
  });

  it('на архиве статус читается, выпуск и отзыв запрещены', async () => {
    const { token } = await issue();
    await updateParty(party.id, (current) => ({
      ...current,
      archivedAt: new Date().toISOString(),
    }));

    const status = await displayGet(
      req(partyUrl(party.id, '/display'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(status.status).toBe(200);
    const archivedStatus = (await status.json()).display;
    // Ссылка в `party.json` осталась (restore её вернёт), но экран закрыт:
    // панель не должна показывать живой адрес у архивного стола.
    expect(archivedStatus).toMatchObject({ active: false, state: 'archived' });
    expect(archivedStatus.token).toBeUndefined();
    expect(archivedStatus.path).toBeUndefined();

    for (const action of [
      () => displayPost(json({}, { cookie: gmCookie }), paramsFor(party.id)),
      () =>
        displayDelete(
          req(partyUrl(party.id, '/display'), 'DELETE', { cookie: gmCookie }),
          paramsFor(party.id),
        ),
    ]) {
      const response = await action();
      expect(response.status).toBe(403);
      expect((await response.json()).reason).toBe('party_archived');
    }

    // Архив закрывает экран игроков, но не стирает ссылку: restore её вернёт.
    expect(await resolvePartyDisplay(token)).toBeNull();
  });

  it('честно сообщает об истёкшей ссылке и выпускает новую', async () => {
    const response = await displayPost(
      json({ days: 30 }, { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(response.status).toBe(200);

    // Сдвигаем срок в прошлое: экран и API уже отвечают 404.
    const past = new Date(Date.now() - 60_000).toISOString();
    await updateParty(party.id, (current) => ({
      ...current,
      display: current.display
        ? { ...current.display, expiresAt: past }
        : undefined,
    }));

    const status = await displayGet(
      req(partyUrl(party.id, '/display'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    const expired = (await status.json()).display;
    expect(expired).toMatchObject({
      active: false,
      state: 'expired',
      expiresAt: past,
    });
    expect(expired.token).toBeUndefined();
    expect(expired.path).toBeUndefined();

    // Новая ссылка оживляет экран и снова даёт адрес.
    const again = await displayPost(
      json({}, { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(again.status).toBe(200);
    const issued = await again.json();
    expect(issued.path).toBe(`/display/${issued.token}`);
  });

  it('чужая партия не раскрывается', async () => {
    const response = await displayGet(
      req(partyUrl('p_0000000000', '/display'), 'GET', { cookie: gmCookie }),
      paramsFor('p_0000000000'),
    );
    expect(response.status).toBe(404);
  });
});

describe('resolvePartyDisplay', () => {
  it('не принимает токен неправильной формы', async () => {
    for (const bad of [
      '',
      'short',
      '../../etc/passwd',
      'a'.repeat(43),
      'a'.repeat(44),
    ]) {
      expect(await resolvePartyDisplay(bad)).toBeNull();
    }
  });

  it('не резолвит прежний 43-символьный токен, даже если его хэш есть в записи', async () => {
    const oldToken = 'A'.repeat(43);
    const oldHash = crypto
      .createHash('sha256')
      .update(oldToken, 'utf8')
      .digest('hex');
    await updateParty(party.id, (current) => ({
      ...current,
      display: {
        hash: oldHash,
        createdAt: new Date().toISOString(),
        expiresAt: null,
      },
    }));

    expect(await resolvePartyDisplay(oldToken)).toBeNull();
  });

  it('не резолвит токен после удаления ссылки из party.json', async () => {
    const { token } = await issue();
    await updateParty(party.id, (current) => {
      const next = { ...current };
      delete next.display;
      return next;
    });
    expect(await resolvePartyDisplay(token)).toBeNull();
  });
});

describe('нормализация короткого токена', () => {
  it('принимает группы, без дефисов и в нижнем регистре', () => {
    const canonical = 'ABCD-EFGH-JKMN-PQRS';
    expect(normalizeDisplayToken(canonical)).toBe(canonical);
    expect(normalizeDisplayToken('abcdefghjkmnpqrs')).toBe(canonical);
    expect(normalizeDisplayToken('ABCDEFGHJK MNPQRS')).toBe(canonical);
    expect(normalizeDisplayToken('ABCD-EFGH-JKMN-PQR')).toBeNull();
    expect(normalizeDisplayToken('ABCD-EFGH-JKMN-PQRI')).toBeNull();
  });

  it('отвергает прежние 43-символьные ссылки', () => {
    expect(normalizeDisplayToken('A'.repeat(43))).toBeNull();
    expect(normalizeDisplayToken('abcdEFGH_-'.padEnd(43, 'x'))).toBeNull();
  });
});
