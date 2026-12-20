import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  appendHistory,
  issueShareToken,
  saveCharacterToServer,
} from '@/lib/characters';
import type { HistorySession } from '@/lib/history-types';
import { newUid } from '@/lib/ids';
import {
  resolveSharedSheet,
  sanitizeHistoryForShare,
} from '@/lib/shared-character';

import {
  createUserFolder,
  makeCharacter,
  pluginIds,
  removeDir,
  useTempDataDir,
} from '@tests/support';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('shared history permissions', () => {
  it('фильтрует историю закрытых разделов и вложенных заметок', async () => {
    const uid = newUid();
    await createUserFolder(uid, 'shared-history-permissions', 'Filtered');
    await saveCharacterToServer(
      uid,
      makeCharacter(pluginIds()[0], { id: 'char-1', name: 'Filtered Hero' }),
    );
    await appendHistory(
      uid,
      'char-1',
      {
        changes: [
          {
            kind: 'changed',
            path: 'notes',
            before: { value: 'old notes' },
            after: { value: 'new notes' },
          },
          {
            kind: 'changed',
            path: 'backstory',
            before: { value: 'old backstory' },
            after: { value: 'new backstory' },
          },
          {
            kind: 'changed',
            path: 'questLog',
            key: 'q1',
            label: 'Quest',
            field: 'title',
            before: { value: 'Old quest' },
            after: { value: 'New quest' },
          },
          {
            kind: 'changed',
            path: 'inventory',
            key: 'i1',
            label: 'Sword',
            field: 'notes',
            before: { value: 'old item note' },
            after: { value: 'new item note' },
          },
          {
            kind: 'changed',
            path: 'stats.strength',
            before: { value: 10 },
            after: { value: 11 },
          },
        ],
        summary: { changed: 5, added: 0, removed: 0, bulk: 0 },
      },
      { nowMs: Date.parse('2026-05-12T18:00:00.000Z') },
    );

    const { token } = await issueShareToken(uid, 'char-1', {
      includeHistory: true,
      permissions: {
        notes: false,
        sheetNotes: false,
        backstory: false,
        quests: false,
      },
    });
    const shared = await resolveSharedSheet(token);

    const changes = shared?.history?.sessions.flatMap(
      (session) => session.changes,
    );
    expect(changes).toHaveLength(1);
    expect(changes?.[0].path).toBe('stats.strength');
    expect(JSON.stringify(shared?.history)).not.toContain('new notes');
    expect(JSON.stringify(shared?.history)).not.toContain('new backstory');
    expect(JSON.stringify(shared?.history)).not.toContain('new item note');
  });

  it('фильтрует statNotes/hitPointsNotes/hpTracking и сохраняет заметки квеста', () => {
    const at = '2026-05-12T18:00:00.000Z';
    const session: HistorySession = {
      id: 'session-1',
      startedAt: at,
      endedAt: at,
      revisionCount: 1,
      markers: [],
      truncated: false,
      changes: [
        {
          kind: 'changed',
          path: 'hitPointsNotes',
          before: { value: 'secret hp' },
          after: { value: 'secret hp new' },
        },
        {
          kind: 'changed',
          path: 'hpTracking',
          before: { value: 'secret tracking' },
          after: { value: 'secret tracking new' },
        },
        {
          kind: 'changed',
          path: 'statNotes.intelligence',
          before: { value: 'secret stat' },
          after: { value: 'secret stat new' },
        },
        {
          kind: 'changed',
          path: 'companions',
          key: 'c1',
          label: 'Pet',
          field: 'hitPointsNotes',
          before: { value: 'secret companion hp' },
          after: { value: 'secret companion hp new' },
        },
        {
          kind: 'changed',
          path: 'companions',
          key: 'c1',
          label: 'Pet',
          field: 'hpTracking',
          before: { value: 'secret companion tracking' },
          after: { value: 'secret companion tracking new' },
        },
        {
          kind: 'changed',
          path: 'companions',
          key: 'c1',
          label: 'Pet',
          field: 'statNotes',
          before: { value: { intelligence: 'secret companion stat' } },
          after: { value: { intelligence: 'secret companion stat new' } },
        },
        {
          kind: 'changed',
          path: 'inventory',
          key: 'i1',
          label: 'Sword',
          field: 'notes',
          before: { value: 'secret item note' },
          after: { value: 'secret item note new' },
        },
        {
          kind: 'added',
          path: 'inventory',
          key: 'i2',
          label: 'Pack',
          after: {
            value: {
              id: 'i2',
              name: 'Pack',
              notes: 'secret pack note',
              statNotes: { intelligence: 'secret pack stat' },
              hitPointsNotes: 'secret pack hp',
              hpTracking: 'secret pack tracking',
            },
          },
        },
        {
          kind: 'changed',
          path: 'questLog',
          key: 'q1',
          label: 'Quest',
          field: 'notes',
          before: { value: 'old quest note' },
          after: { value: 'quest note kept' },
        },
        {
          kind: 'changed',
          path: 'notes',
          before: { value: 'old root notes' },
          after: { value: 'root notes kept' },
        },
        {
          kind: 'changed',
          path: 'backstory',
          before: { value: 'old backstory' },
          after: { value: 'backstory kept' },
        },
      ],
    };

    const sanitized = sanitizeHistoryForShare([session], {
      notes: true,
      sheetNotes: false,
      backstory: true,
      quests: true,
    });
    const changes = sanitized.flatMap((item) => item.changes);
    expect(
      changes.map(
        (change) => `${change.path}|${change.key ?? ''}|${change.field ?? ''}`,
      ),
    ).toEqual(['inventory|i2|', 'questLog|q1|notes', 'notes||', 'backstory||']);
    const json = JSON.stringify(sanitized);
    expect(json).not.toContain('secret');
    expect(json).toContain('quest note kept');
    expect(json).toContain('root notes kept');
    expect(json).toContain('backstory kept');
  });

  it('редактирует note-поля в обрезанных preview истории', () => {
    const at = '2026-05-12T18:00:00.000Z';
    const makeSession = (id: string, preview: string): HistorySession => ({
      id,
      startedAt: at,
      endedAt: at,
      revisionCount: 1,
      markers: [],
      truncated: false,
      changes: [
        {
          kind: 'added',
          path: 'inventory',
          key: 'i2',
          label: 'Pack',
          after: {
            truncated: true,
            preview,
            length: preview.length + 1000,
          },
        },
      ],
    });
    const permissions = {
      notes: true,
      sheetNotes: false,
      backstory: true,
      quests: true,
    };
    const full = sanitizeHistoryForShare(
      [
        makeSession(
          'session-full',
          '{"id":"i2","name":"Pack","notes":"secret preview note",' +
            '"statNotes":{"intelligence":"secret preview stat"},' +
            '"hitPointsNotes":"secret preview hp",' +
            '"hpTracking":"secret preview track"}',
        ),
      ],
      permissions,
    );
    const fullJson = JSON.stringify(full);
    expect(fullJson).not.toContain('secret preview');
    expect(fullJson).toContain('[redacted]');

    const truncated = sanitizeHistoryForShare(
      [
        makeSession(
          'session-cut',
          '{"id":"i2","name":"Pack","statNotes":{"intelligence":"secret preview cut',
        ),
      ],
      permissions,
    );
    expect(JSON.stringify(truncated)).not.toContain('secret preview');
  });
});
