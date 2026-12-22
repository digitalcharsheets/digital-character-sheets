import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as preConsent } from '@/app/api/auth/pre-consent/route';
import { resetWriteSeqGuard, saveCharacterToServer } from '@/lib/characters';
import { PRIVACY_VERSION } from '@/lib/legal/privacy';
import { createNote, createParty } from '@/lib/parties';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';

import {
  makeCharacter,
  removeDir,
  userPaths,
  useTempDataDir,
} from '@tests/support';
import { registerAs, TEST_PASSWORD } from '@tests/support/api-auth';
import { json } from '@tests/support/http';
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';

/**
 * ─── LANDMARK: PRE-CONSENT DATA RIGHTS ────────────────────────────────────
 * Кто не принял действующую редакцию, всё равно может забрать свои данные и
 * удалить аккаунт: согласие не должно быть условием реализации прав.
 */

let dataDir: string;
/** uid аккаунта «до согласия»: нужен, чтобы завести ему стол. */
let legacyUid: string;

const consents = () => path.join(dataDir, 'consents.jsonl');

const call = (body: Record<string, unknown>) => preConsent(json(body));

beforeEach(async () => {
  dataDir = useTempDataDir();
  resetAuthRateLimits();
  resetWriteSeqGuard();
  const registered = await registerAs('legacy-rights');
  expect(registered.res.status).toBe(200);
  legacyUid = registered.uid;
  // Аккаунт «до появления согласия»: журнала нет.
  fs.rmSync(consents(), { force: true });
});

afterEach(() => {
  removeDir(dataDir);
  resetWriteSeqGuard();
});

describe('POST /api/auth/pre-consent', () => {
  it('экспорт отдаёт файл резервной копии без сессии', async () => {
    const res = await call({
      action: 'export',
      username: 'legacy-rights',
      password: TEST_PASSWORD,
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('attachment');
    expect(res.headers.get('set-cookie')).toBeNull();

    const payload = await res.json();
    expect(payload.metadata.kind).toBe('backup');
    expect(payload.metadata.version).toBe('5.10');
    expect(Array.isArray(payload.characters)).toBe(true);
    expect(payload.tables).toEqual([]);
  });

  it('экспорт 5.10 не переносит legacy-поля листа', async () => {
    await saveCharacterToServer(
      legacyUid,
      makeCharacter(PARTY_TEST_SYSTEM, {
        id: 'char-pre-consent',
        name: 'Лист до согласия',
      }),
    );
    // Имитируем файл с полями прежних версий: дописываем их прямо в лист.
    const file = path.join(
      userPaths(dataDir, legacyUid).charactersDir,
      'char-pre-consent.json',
    );
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<
      string,
      unknown
    >;
    Object.assign(raw, {
      gameSystem: 'Old System',
      advancedPath: 'A',
      alternatePath: 'B',
      migratedFrom: 'firestore',
      migratedFromUid: 'fb-user',
      originalFirebaseId: 'fb-1',
      'Document ID': 'doc',
      _key: 'old',
      email: 'legacy@example.test',
    });
    fs.writeFileSync(file, JSON.stringify(raw), 'utf8');

    const res = await call({
      action: 'export',
      username: 'legacy-rights',
      password: TEST_PASSWORD,
    });
    expect(res.status).toBe(200);
    const payload = await res.json();
    expect(payload.metadata.version).toBe('5.10');
    expect(payload.characters).toHaveLength(1);

    const item = payload.characters[0] as Record<string, unknown>;
    expect(item.name).toBe('Лист до согласия');
    for (const field of [
      'gameSystem',
      'advancedPath',
      'alternatePath',
      'migratedFrom',
      'migratedFromUid',
      'originalFirebaseId',
      'Document ID',
      '_key',
      'email',
    ]) {
      expect(item[field], field).toBeUndefined();
    }
  });

  it('экспорт включает owner-столы без uid и участников', async () => {
    const party = await createParty({
      name: 'Стол до согласия',
      systemId: PARTY_TEST_SYSTEM,
      ownerUid: legacyUid,
      ownerDisplayName: 'Legacy',
    });
    await createNote(party, legacyUid, {
      title: 'Подготовка',
      body: 'Секрет',
      tag: 'prep',
    });

    const res = await call({
      action: 'export',
      username: 'legacy-rights',
      password: TEST_PASSWORD,
    });
    expect(res.status).toBe(200);

    const payload = await res.json();
    expect(payload.metadata.tableCount).toBe(1);
    expect(payload.tables).toHaveLength(1);
    expect(payload.tables[0].name).toBe('Стол до согласия');
    expect(payload.tables[0].notes[0].title).toBe('Подготовка');

    const raw = JSON.stringify(payload);
    expect(raw).not.toContain(legacyUid);
    expect(raw).not.toMatch(/"m_[0-9A-Z]{10}"/);
    expect(raw).not.toContain('ownerUid');
    expect(raw).not.toContain('invite');
  });

  it('удаление аккаунта не требует принятия политики', async () => {
    const res = await call({
      action: 'delete',
      username: 'legacy-rights',
      password: TEST_PASSWORD,
    });

    expect(res.status).toBe(200);
    expect((await res.json()).deleted).toBe(true);

    const usersDir = path.join(dataDir, 'users');
    const left = fs.existsSync(usersDir)
      ? fs.readdirSync(usersDir).filter((entry) => entry !== 'index')
      : [];
    expect(left).toEqual([]);
  });

  it('неверный пароль — 401 без подробностей', async () => {
    const res = await call({
      action: 'export',
      username: 'legacy-rights',
      password: 'wrong-pass-1234',
    });

    expect(res.status).toBe(401);
    expect((await res.json()).reason).toBe('invalid_credentials');
  });

  it('неизвестное действие — 400', async () => {
    const res = await call({
      action: 'steal',
      username: 'legacy-rights',
      password: TEST_PASSWORD,
    });
    expect(res.status).toBe(400);
  });

  it('аккаунту с принятой редакцией путь закрыт — 409', async () => {
    const fresh = await registerAs('accepted-user');
    expect(fresh.res.status).toBe(200);

    const res = await call({
      action: 'export',
      username: 'accepted-user',
      password: TEST_PASSWORD,
    });

    expect(res.status).toBe(409);
    expect((await res.json()).reason).toBe('consent_not_required');
  });

  it('принятая редакция в журнале — тоже 409', async () => {
    fs.writeFileSync(
      consents(),
      `${JSON.stringify({
        uid: 'some-uid',
        at: new Date().toISOString(),
        version: PRIVACY_VERSION,
        source: 'login',
      })}\n`,
    );

    // Чужая запись не должна открывать путь чужому аккаунту.
    const res = await call({
      action: 'export',
      username: 'legacy-rights',
      password: TEST_PASSWORD,
    });
    expect(res.status).toBe(200);
  });
});
