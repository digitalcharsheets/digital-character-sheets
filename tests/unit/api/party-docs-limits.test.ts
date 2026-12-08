import fs from 'fs';
import path from 'path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as notesPost } from '@/app/api/parties/[id]/notes/route';
import { getPartyNotesFile } from '@/lib/data-dir';
import { newNoteId } from '@/lib/parties/ids';
import { PARTY_LIMITS } from '@/lib/parties/limits';
import { createParty, readPartyRecord, updateParty } from '@/lib/parties/store';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { json } from '@tests/support/http';
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';

const API = 'http://localhost/api/parties';
const NOW_ISO = new Date('2026-05-12T18:00:00.000Z').toISOString();

let dataDir: string;

function paramsFor(id: string) {
  return { params: Promise.resolve({ id }) };
}

async function setupParty() {
  const gm = await register('limits-gm');
  const party = await createParty({
    name: 'Стол',
    systemId: PARTY_TEST_SYSTEM,
    ownerUid: gm.uid,
    ownerDisplayName: gm.displayName,
  });
  return { gm, party };
}

function writeNotesFile(partyId: string, docs: unknown[]): void {
  const file = getPartyNotesFile(partyId);
  if (!file) throw new Error('unexpected party id');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    JSON.stringify({ v: 1, rev: 1, updatedAt: NOW_ISO, docs }),
  );
}

function noteDoc(index: number, body = '') {
  return {
    id: newNoteId(),
    title: `Заметка ${index}`,
    body,
    kind: 'note',
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    rev: 1,
  };
}

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('лимиты документов', () => {
  it('не даёт превысить 100 документов, считая вместе с существующими', async () => {
    const { gm, party } = await setupParty();
    writeNotesFile(
      party.id,
      Array.from({ length: PARTY_LIMITS.documentsPerFile }, (_, index) =>
        noteDoc(index),
      ),
    );

    const response = await notesPost(
      json({ title: 'Лишняя', body: '' }, { cookie: cookieFor(gm.uid).cookie }),
      paramsFor(party.id),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      reason: 'quota_exceeded',
      limit: 'documents',
    });
  });

  it('проверяет байты файла, а не только число документов', async () => {
    const { gm, party } = await setupParty();
    // 42 × 50 000 символов ≈ 2,1 МБ: число документов в норме, байты — нет.
    writeNotesFile(
      party.id,
      Array.from({ length: 42 }, (_, index) =>
        noteDoc(index, 'x'.repeat(PARTY_LIMITS.docBodyChars)),
      ),
    );

    const response = await notesPost(
      json({ title: 'Ещё', body: 'x' }, { cookie: cookieFor(gm.uid).cookie }),
      paramsFor(party.id),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      reason: 'quota_exceeded',
      limit: 'bytes',
    });
  });

  it('отвергает тело больше 8 МиБ до разбора', async () => {
    const { gm, party } = await setupParty();
    const huge = JSON.stringify({
      title: 'Huge',
      body: 'x'.repeat(9 * 1024 * 1024),
    });
    const request = new Request(`${API}/${party.id}/notes`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: cookieFor(gm.uid).cookie,
      },
      body: huge,
    });
    const response = await notesPost(request, paramsFor(party.id));
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({
      reason: 'payload_too_large',
    });
  });

  it('не пишет в архивный стол', async () => {
    const { gm, party } = await setupParty();
    await updateParty(party.id, (record) => ({
      ...record,
      archivedAt: NOW_ISO,
      archivedBy: gm.uid,
    }));
    expect(await readPartyRecord(party.id)).not.toBeNull();

    const response = await notesPost(
      json({ title: 'После архива' }, { cookie: cookieFor(gm.uid).cookie }),
      paramsFor(party.id),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ reason: 'party_archived' });
  });
});
