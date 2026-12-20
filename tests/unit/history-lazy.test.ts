/**
 * Ленивая история (чистая часть): выборка страницы из ревизий, приходящих от
 * новых к старым, совпадает с полной группировкой на границах `limit`,
 * `before` и потолка изменений; чтение останавливается, как только страница
 * собрана и известно, есть ли более старые сессии.
 */

import { describe, expect, it } from 'vitest';

import {
  collectHistoryPageFromNewest,
  groupHistorySessions,
  selectHistorySessions,
} from '@/lib/characters';
import type {
  HistoryChange,
  HistoryRevision,
  HistorySource,
} from '@/lib/characters/shared';

const T0 = Date.parse('2026-05-12T08:00:00.000Z');
const SESSION_GAP_MS = 60 * 60 * 1000;
const MAX_CHANGES = 2000;

function change(index: number): HistoryChange {
  return {
    kind: 'changed',
    path: `field.${index}`,
    before: { value: index },
    after: { value: index + 1 },
  };
}

function revision(
  id: string,
  atMs: number,
  changes: HistoryChange[],
  source: HistorySource = 'save',
): HistoryRevision {
  return {
    v: 1,
    id,
    at: new Date(atMs).toISOString(),
    source,
    changes,
    summary: { changed: changes.length, added: 0, removed: 0, bulk: 0 },
  };
}

/**
 * Журнал по возрастанию времени: пауза между сессиями больше 30 минут,
 * внутри сессии — минуты, чтобы ревизии склеивались.
 */
function chronologicalRevisions(
  sessionCount: number,
  perSession: number,
  changesPerRevision: (session: number, index: number) => number,
): HistoryRevision[] {
  const result: HistoryRevision[] = [];
  let id = 0;
  let at = T0;
  for (let session = 0; session < sessionCount; session += 1) {
    if (session > 0) at += SESSION_GAP_MS;
    for (let index = 0; index < perSession; index += 1) {
      const count = changesPerRevision(session, index);
      result.push(
        revision(
          `rev-${id}`,
          at,
          Array.from({ length: count }, (_, item) =>
            change(session * 1000 + index * 100 + item),
          ),
          index === 0 && session % 3 === 0 ? 'create' : 'save',
        ),
      );
      id += 1;
      at += 60_000;
    }
  }
  return result;
}

describe('collectHistoryPageFromNewest', () => {
  it('совпадает с полной группировкой на границах limit/before/потолка', async () => {
    const all = chronologicalRevisions(9, 4, (session, index) =>
      session === 2 ? 8 : (session + index) % 4,
    );
    const sessions = groupHistorySessions(all);
    const beforeCursors = [
      null,
      Date.parse(sessions[0].startedAt),
      Date.parse(sessions[3].startedAt),
      Date.parse(sessions[sessions.length - 1].startedAt) - 1,
      T0 + 10 * SESSION_GAP_MS,
    ];

    for (const limit of [1, 2, 3, 5, 50, 100]) {
      for (const beforeMs of beforeCursors) {
        for (const maxChanges of [1, 5, 50, MAX_CHANGES]) {
          const query = { limit, beforeMs, maxChanges };
          const full = selectHistorySessions(sessions, query);
          let yielded = 0;
          async function* source() {
            for (let index = all.length - 1; index >= 0; index -= 1) {
              yielded += 1;
              yield all[index];
            }
          }
          const lazy = await collectHistoryPageFromNewest(source(), query);
          expect(
            lazy,
            `limit=${limit} before=${beforeMs} max=${maxChanges}`,
          ).toEqual(full);
          expect(yielded).toBeLessThanOrEqual(all.length);
        }
      }
    }
  });

  it('останавливает чтение, как только страница собрана', async () => {
    const all = chronologicalRevisions(20, 3, () => 1);
    let yielded = 0;
    async function* source() {
      for (let index = all.length - 1; index >= 0; index -= 1) {
        yielded += 1;
        yield all[index];
      }
    }
    const page = await collectHistoryPageFromNewest(source(), {
      limit: 3,
      beforeMs: null,
      maxChanges: MAX_CHANGES,
    });
    expect(page.sessions).toHaveLength(3);
    expect(page.nextCursor).toBe(page.sessions[2].startedAt);
    // 3 выбранные сессии + одна ревизия следующей старой сессии (доказывает,
    // что курсор не последний). Остальные 17 сессий не читались.
    expect(yielded).toBe(3 * 3 + 1);
    expect(yielded).toBeLessThan(all.length);
  });

  it('последняя страница дочитывает до начала и отдаёт nextCursor=null', async () => {
    const all = chronologicalRevisions(4, 2, () => 1);
    const newestFirst = [...all].reverse();
    const first = await collectHistoryPageFromNewest(newestFirst, {
      limit: 3,
      beforeMs: null,
      maxChanges: MAX_CHANGES,
    });
    expect(first.nextCursor).not.toBeNull();
    const second = await collectHistoryPageFromNewest(newestFirst, {
      limit: 3,
      beforeMs: Date.parse(first.nextCursor!),
      maxChanges: MAX_CHANGES,
    });
    expect(second.sessions).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
  });

  it('потолок изменений: первая сессия всегда влезает, следующая — нет', async () => {
    const all = chronologicalRevisions(3, 1, (session) =>
      session === 2 ? 1 : 3,
    );
    // newest (session 2): 1 change; средняя: 3; старая: 3.
    const newestFirst = [...all].reverse();
    const page = await collectHistoryPageFromNewest(newestFirst, {
      limit: 50,
      beforeMs: null,
      maxChanges: 3,
    });
    expect(page.sessions).toHaveLength(1);
    expect(page.sessions[0].changes).toHaveLength(1);
    expect(page.nextCursor).toBe(page.sessions[0].startedAt);

    const next = await collectHistoryPageFromNewest(newestFirst, {
      limit: 50,
      beforeMs: Date.parse(page.nextCursor!),
      maxChanges: 3,
    });
    expect(next.sessions).toHaveLength(1);
    expect(next.sessions[0].changes).toHaveLength(3);
    expect(next.nextCursor).toBe(next.sessions[0].startedAt);

    const last = await collectHistoryPageFromNewest(newestFirst, {
      limit: 50,
      beforeMs: Date.parse(next.nextCursor!),
      maxChanges: 3,
    });
    expect(last.sessions).toHaveLength(1);
    expect(last.sessions[0].changes).toHaveLength(3);
    expect(last.nextCursor).toBeNull();
  });
});
