import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DELETE as displayDelete } from '@/app/api/parties/[id]/display/route';
import { readPartyRecord, updateParty, updatePartyScene } from '@/lib/parties';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor } from '@tests/support/character-flows';
import { req } from '@tests/support/http';
import {
  createDisplayScene,
  createPartyWithDisplayGrants,
  issueDisplayToken,
  requestDisplay,
} from '@tests/support/party-display-grants';
import { paramsFor, partyUrl } from '@tests/support/party-http';

/**
 * Безопасность доступа к экрану: ETag/304, отзыв, архив, неизвестный токен.
 * Payload (allowlist/виталии/инициатива) — в `display-payload.test.ts`.
 */

let dataDir: string;
let setup: Awaited<ReturnType<typeof createPartyWithDisplayGrants>> | undefined;
let gmCookie: string;

beforeEach(async () => {
  dataDir = useTempDataDir();
  setup = await createPartyWithDisplayGrants('display-screen');
  gmCookie = cookieFor(setup.gm.uid).cookie;
});

afterEach(() => {
  removeDir(dataDir);
  setup = undefined;
});

describe('GET /api/display/<token>: кэш и отказ', () => {
  it('даёт 304 по ETag, пока данные не изменились', async () => {
    const current = setup!;
    const scene = await createDisplayScene(current.party, current.gm.uid);
    const token = await issueDisplayToken(current.party.id, gmCookie);

    const first = await requestDisplay(token);
    expect(first.status).toBe(200);
    const etag = first.headers.get('etag');
    expect(etag).toBeTruthy();

    const cached = await requestDisplay(token, { 'if-none-match': etag! });
    expect(cached.status).toBe(304);
    expect(await cached.text()).toBe('');
    // 304 сохраняет security-заголовки: кэш не должен их терять.
    expect(cached.headers.get('x-robots-tag')).toContain('noindex');

    const fresh = (await readPartyRecord(current.party.id))!;
    await updatePartyScene(
      fresh,
      current.gm.uid,
      scene.id,
      {
        name: 'Мост (вечер)',
      },
      'any',
    );

    const changed = await requestDisplay(token, { 'if-none-match': etag! });
    expect(changed.status).toBe(200);
    expect(changed.headers.get('etag')).not.toBe(etag);
    expect((await changed.json()).display.scene.name).toBe('Мост (вечер)');

    // Смена одной только фактуры меняет payload и ETag: ТВ получает её
    // следующим опросом, а прежний кэш больше не валиден.
    const afterName = (await readPartyRecord(current.party.id))!;
    await updatePartyScene(
      afterName,
      current.gm.uid,
      scene.id,
      { texture: 'soft' },
      'any',
    );
    const beforeTexture = changed.headers.get('etag')!;
    const retagged = await requestDisplay(token, {
      'if-none-match': beforeTexture,
    });
    expect(retagged.status).toBe(200);
    const retaggedEtag = retagged.headers.get('etag')!;
    expect(retaggedEtag).not.toBe(beforeTexture);
    expect(retaggedEtag).not.toBe(etag);
    expect((await retagged.json()).display.scene.texture).toBe('soft');

    const cachedAgain = await requestDisplay(token, {
      'if-none-match': retaggedEtag,
    });
    expect(cachedAgain.status).toBe(304);
  });

  it('отозванная, архивная и неизвестная ссылка дают один 404', async () => {
    const current = setup!;
    await createDisplayScene(current.party, current.gm.uid);
    const token = await issueDisplayToken(current.party.id, gmCookie);

    for (const bad of ['invalid', 'a'.repeat(43)]) {
      const response = await requestDisplay(bad);
      expect(response.status).toBe(404);
      expect(response.headers.get('x-robots-tag')).toContain('noindex');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    }

    const revoked = await displayDelete(
      req(partyUrl(current.party.id, '/display'), 'DELETE', {
        cookie: gmCookie,
      }),
      paramsFor(current.party.id),
    );
    expect(revoked.status).toBe(200);
    expect((await requestDisplay(token)).status).toBe(404);

    const second = await issueDisplayToken(current.party.id, gmCookie);
    await updateParty(current.party.id, (record) => ({
      ...record,
      archivedAt: new Date().toISOString(),
    }));
    expect((await requestDisplay(second)).status).toBe(404);
  });
});

describe('GET /api/display/<token>: лимит', () => {
  it('после 120 запросов в минуту отвечает 429 с Retry-After', async () => {
    const current = setup!;
    await createDisplayScene(current.party, current.gm.uid);
    const token = await issueDisplayToken(current.party.id, gmCookie);
    resetAuthRateLimits();

    for (let attempt = 0; attempt < 120; attempt += 1) {
      const response = await requestDisplay(token);
      expect(response.status).toBe(200);
    }
    const limited = await requestDisplay(token);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
  });
});
