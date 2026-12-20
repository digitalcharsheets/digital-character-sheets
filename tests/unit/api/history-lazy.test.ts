/**
 * Ленивая история на API: первая страница читает хвост журнала и группирует
 * только нужные сессии, счётчики — из кэша метаданных. Проверяются журнал
 * ~2 МБ, пагинация без дублей, потолок 2000 изменений, неотсортированный
 * файл (полный путь), битый хвост и повторная страница без перечитывания
 * журнала целиком.
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET as historyGet } from '@/app/api/characters/[id]/history/route';
import { listGameModules } from '@/games/registry';
import {
  appendHistory,
  groupHistorySessions,
  readHistory,
  saveCharacterToServer,
  selectHistorySessions,
} from '@/lib/characters';
import type { HistoryChange, HistorySession } from '@/lib/characters/shared';
import { newUid } from '@/lib/ids';
import { getHistoryFile } from '@/lib/storage';

import {
  createUserFolder,
  makeCharacter,
  removeDir,
  sessionHeaders,
  useTempDataDir,
} from '@tests/support';

const CHARACTER_ID = 'char-1';
const T0 = Date.parse('2026-05-12T08:00:00.000Z');
const SESSION_GAP_MS = 60 * 60 * 1000;
const MAX_CHANGES = 2000;
const SYSTEM_ID = listGameModules()[0].id;

interface HistoryPageBody {
  sessions: HistorySession[];
  nextCursor: string | null;
  totalSessions: number;
  totalRevisions: number;
  storage: { bytes: number; truncated: boolean; oldestAt: string | null };
}

function change(index: number): HistoryChange {
  return {
    kind: 'changed',
    path: `field.${index}`,
    before: { value: index },
    after: { value: index + 1 },
  };
}

describe('GET /api/characters/[id]/history: ленивый хвост', () => {
  let dataDir: string;
  let uid: string;
  let headers: Record<string, string>;

  const params = () => ({ params: Promise.resolve({ id: CHARACTER_ID }) });
  const request = (query = '') =>
    new Request(
      `http://localhost/api/characters/${CHARACTER_ID}/history${query}`,
      { headers },
    );

  async function getPage(query = ''): Promise<HistoryPageBody> {
    const res = await historyGet(request(query), params());
    expect(res.status).toBe(200);
    return (await res.json()) as HistoryPageBody;
  }

  async function appendSession(
    sessionIndex: number,
    revisions: number,
    changesPerRevision: number,
    valueSize = 0,
  ) {
    const base = T0 + sessionIndex * SESSION_GAP_MS;
    for (let index = 0; index < revisions; index += 1) {
      const changes: HistoryChange[] = Array.from(
        { length: changesPerRevision },
        (_, item) => {
          const position = sessionIndex * 100_000 + index * 1000 + item;
          if (valueSize === 0) return change(position);
          const before = `${'x'.repeat(valueSize)}-${position}`;
          const after = `${'x'.repeat(valueSize)}-${position + 1}`;
          return {
            kind: 'changed' as const,
            path: `notes.${position}`,
            before: { value: before },
            after: { value: after },
          };
        },
      );
      await appendHistory(
        uid,
        CHARACTER_ID,
        {
          changes,
          summary: {
            changed: changes.length,
            added: 0,
            removed: 0,
            bulk: 0,
          },
        },
        {
          nowMs: base + index * 60_000,
          maxBytes: 32 * 1024 * 1024,
        },
      );
    }
  }

  beforeEach(async () => {
    dataDir = useTempDataDir();
    uid = newUid();
    await createUserFolder(uid, 'history-lazy-user', 'History Lazy');
    await saveCharacterToServer(
      uid,
      makeCharacter(SYSTEM_ID, { id: CHARACTER_ID }),
    );
    headers = await sessionHeaders(uid);
    // Убираем create-маркер, чтобы счётчики в тестах были предсказуемы.
    const file = getHistoryFile(uid, CHARACTER_ID);
    expect(file).not.toBeNull();
    await fs.rm(file!, { force: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    removeDir(dataDir);
  });

  it('журнал ~2 МБ: первая страница совпадает с полной группировкой, пагинация без дублей', async () => {
    const sessions = 32;
    const revisionsPerSession = 6;
    for (let session = 0; session < sessions; session += 1) {
      await appendSession(session, revisionsPerSession, 1, 6000);
    }
    const file = getHistoryFile(uid, CHARACTER_ID)!;
    const size = (await fs.stat(file)).size;
    expect(size).toBeGreaterThan(2 * 1024 * 1024);

    // Полная группировка — эталон для сравнения (в продакшн-пути первая
    // страница её не вызывает).
    const stored = await readHistory(uid, CHARACTER_ID);
    const fullSessions = groupHistorySessions(stored.revisions);
    expect(fullSessions).toHaveLength(sessions);
    expect(stored.revisions).toHaveLength(sessions * revisionsPerSession);

    const first = await getPage('?limit=10');
    const expectedFirst = selectHistorySessions(fullSessions, {
      limit: 10,
      beforeMs: null,
      maxChanges: MAX_CHANGES,
    });
    expect(first.sessions).toEqual(expectedFirst.sessions);
    expect(first.nextCursor).toBe(expectedFirst.nextCursor);
    expect(first.totalSessions).toBe(sessions);
    expect(first.totalRevisions).toBe(sessions * revisionsPerSession);
    expect(first.storage.bytes).toBe(size);
    expect(first.storage.truncated).toBe(false);

    const second = await getPage(
      `?limit=10&before=${encodeURIComponent(first.nextCursor!)}`,
    );
    expect(second.sessions).toHaveLength(10);
    expect(second.nextCursor).not.toBeNull();
    const seen = [...first.sessions, ...second.sessions].map(
      (session) => session.id,
    );
    expect(new Set(seen).size).toBe(seen.length);

    const expectedSecond = selectHistorySessions(fullSessions, {
      limit: 10,
      beforeMs: Date.parse(first.nextCursor!),
      maxChanges: MAX_CHANGES,
    });
    expect(second.sessions).toEqual(expectedSecond.sessions);
    expect(second.totalSessions).toBe(sessions);
  });

  it('повторная страница не перечитывает журнал целиком: индекс из кэша, хвост — лениво', async () => {
    for (let session = 0; session < 5; session += 1) {
      await appendSession(session, 3, 1, 1000);
    }
    const file = getHistoryFile(uid, CHARACTER_ID)!;
    const first = await getPage('?limit=2');
    expect(first.totalSessions).toBe(5);

    const readSpy = vi.spyOn(fs, 'readFile');
    const second = await getPage(
      `?limit=2&before=${encodeURIComponent(first.nextCursor!)}`,
    );
    expect(second.sessions).toHaveLength(2);

    const historyReads = readSpy.mock.calls.filter(([target]) =>
      String(target).includes(`${path.sep}history${path.sep}`),
    );
    expect(historyReads).toHaveLength(0);
    // Хвост читается через дескриптор, а не readFile целиком.
    expect(file).toBeTruthy();
  });

  it('потолок 2000 изменений: первая сессия влезает, следующая уходит на курсор', async () => {
    // Старая сессия: 1 изменение; новая: 11 ревизий × 200 уникальных = 2200.
    await appendSession(0, 1, 1);
    await appendSession(1, 11, 200);

    const first = await getPage('?limit=50');
    expect(first.sessions).toHaveLength(1);
    expect(first.sessions[0].changes).toHaveLength(2200);
    expect(first.nextCursor).toBe(first.sessions[0].startedAt);
    expect(first.totalSessions).toBe(2);
    expect(first.totalRevisions).toBe(12);

    const second = await getPage(
      `?limit=50&before=${encodeURIComponent(first.nextCursor!)}`,
    );
    expect(second.sessions).toHaveLength(1);
    expect(second.sessions[0].changes).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
  });

  it('потолок 2000 изменений: граница ровно 2000 не отсекает сессию', async () => {
    // Старая: 1; средняя: ровно 2000 (10 × 200); новая: 1.
    await appendSession(0, 1, 1);
    await appendSession(1, 10, 200);
    await appendSession(2, 1, 1);

    const first = await getPage('?limit=50');
    expect(first.sessions).toHaveLength(1);
    expect(first.sessions[0].changes).toHaveLength(1);
    expect(first.nextCursor).toBe(first.sessions[0].startedAt);

    // Следующая сессия ровно 2000 изменений должна попасть на страницу.
    const second = await getPage(
      `?limit=50&before=${encodeURIComponent(first.nextCursor!)}`,
    );
    expect(second.sessions).toHaveLength(1);
    expect(second.sessions[0].changes).toHaveLength(2000);
    // Добавить старую (1 изменение) уже нельзя: 2000 + 1 > 2000.
    expect(second.nextCursor).toBe(second.sessions[0].startedAt);

    const third = await getPage(
      `?limit=50&before=${encodeURIComponent(second.nextCursor!)}`,
    );
    expect(third.sessions).toHaveLength(1);
    expect(third.nextCursor).toBeNull();
  });

  it('неотсортированный журнал: порядок и границы как при полной сортировке', async () => {
    const values = ['first', 'second', 'third'];
    const times = [T0, T0 + 2 * SESSION_GAP_MS, T0 + SESSION_GAP_MS];
    for (let index = 0; index < values.length; index += 1) {
      await appendHistory(
        uid,
        CHARACTER_ID,
        {
          changes: [
            {
              kind: 'changed',
              path: 'name',
              before: { value: '' },
              after: { value: values[index] },
            },
          ],
          summary: { changed: 1, added: 0, removed: 0, bulk: 0 },
        },
        { nowMs: times[index] },
      );
    }

    const first = await getPage('?limit=2');
    // Полная сортировка: 10:00 first (older), 11:00 third, 12:00 second.
    expect(first.sessions.map((session) => session.startedAt)).toEqual([
      new Date(times[1]).toISOString(),
      new Date(times[2]).toISOString(),
    ]);
    expect(first.sessions[0].changes[0].after?.value).toBe('second');
    expect(first.sessions[1].changes[0].after?.value).toBe('third');
    expect(first.nextCursor).toBe(first.sessions[1].startedAt);
    expect(first.totalSessions).toBe(3);
    expect(first.totalRevisions).toBe(3);

    const second = await getPage(
      `?limit=2&before=${encodeURIComponent(first.nextCursor!)}`,
    );
    expect(second.sessions).toHaveLength(1);
    expect(second.sessions[0].changes[0].after?.value).toBe('first');
    expect(second.nextCursor).toBeNull();
  });

  it('битый хвост не ломает счётчики и первую страницу', async () => {
    await appendSession(0, 2, 1);
    const file = getHistoryFile(uid, CHARACTER_ID)!;
    await fs.appendFile(file, '{"broken"', 'utf8');

    const body = await getPage('?limit=50');
    expect(body.sessions).toHaveLength(1);
    expect(body.sessions[0].revisionCount).toBe(2);
    expect(body.totalSessions).toBe(1);
    expect(body.totalRevisions).toBe(2);
    expect(body.storage.bytes).toBe((await fs.stat(file)).size);
  });

  it('пустой журнал отдаёт пустую страницу', async () => {
    const res = await historyGet(request(), params());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      sessions: [],
      nextCursor: null,
      totalSessions: 0,
      totalRevisions: 0,
      storage: { bytes: 0, truncated: false, oldestAt: null },
    });
  });
});
