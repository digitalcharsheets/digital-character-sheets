import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { appendHistory } from '@/lib/character-history';
import { newUid } from '@/lib/ids';
import { saveCharacterToServer } from '@/lib/server-storage';
import {
  resolveSharedSheet,
  sanitizeCharacterForShare,
} from '@/lib/shared-character';
import { issueShareToken } from '@/lib/shares';
import type { Character } from '@/lib/types';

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

/** Минимальный лист: sanitize не зависит от правил редакции. */
function rawCharacter(overrides: Record<string, unknown>): Character {
  return {
    id: 'char-1',
    name: 'Test Character',
    characterClass: '',
    gameSystem: '',
    backstory: '',
    notes: '',
    questLog: [],
    ...overrides,
  } as unknown as Character;
}

describe('sanitizeCharacterForShare', () => {
  it('вырезает закрытые разделы и вложенные заметки по правам ссылки', () => {
    const source = rawCharacter({
      id: 'char-permissions',
      backstory: 'secret backstory',
      notes: 'secret notes',
      noteTabs: [{ id: 'tab-1', title: 'Secret tab', body: 'secret body' }],
      questLog: [
        {
          id: 'q1',
          title: 'Secret quest',
          status: 'active',
          description: 'secret quest',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      inventory: [{ id: 'i1', name: 'Sword', notes: 'secret item note' }],
    });

    const sanitized = sanitizeCharacterForShare(source, {
      notes: false,
      sheetNotes: false,
      backstory: false,
      quests: false,
    });

    expect(sanitized.notes).toBeUndefined();
    expect(sanitized.noteTabs).toBeUndefined();
    expect(sanitized.backstory).toBeUndefined();
    expect(sanitized.questLog).toBeUndefined();
    expect(
      (sanitized.inventory as Record<string, unknown>[])[0].notes,
    ).toBeUndefined();
    expect(JSON.stringify(sanitized)).not.toContain('secret');
    // Исходный объект не тронут.
    expect(source.notes).toBe('secret notes');
  });

  it('не вычищает заметки квеста, когда закрыты только заметки на листе', () => {
    const source = rawCharacter({
      id: 'char-quest-notes',
      notes: 'public notes',
      questLog: [
        {
          id: 'q1',
          title: 'Quest',
          status: 'active',
          description: 'description',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          notes: 'quest note',
        },
      ],
      inventory: [{ id: 'i1', name: 'Sword', notes: 'item note' }],
    });

    const sanitized = sanitizeCharacterForShare(source, {
      notes: true,
      sheetNotes: false,
      backstory: true,
      quests: true,
    });

    const questLog = sanitized.questLog as { notes?: string }[];
    expect(questLog[0].notes).toBe('quest note');
    expect(
      (sanitized.inventory as Record<string, unknown>[])[0].notes,
    ).toBeUndefined();
  });

  it('оставляет разрешённые разделы и верхнеуровневые заметки', () => {
    const source = rawCharacter({
      id: 'char-allowed',
      notes: 'public notes',
      backstory: '',
      questLog: [],
    });

    const sanitized = sanitizeCharacterForShare(source, {
      notes: true,
      sheetNotes: false,
      backstory: true,
      quests: true,
    });

    expect(sanitized.notes).toBe('public notes');
    expect(sanitized.backstory).toBe('');
    expect(sanitized.questLog).toEqual([]);
  });
});

describe('resolveSharedSheet across game modules', () => {
  it('для каждого плагина вырезает закрытые разделы', async () => {
    for (const systemId of pluginIds()) {
      const uid = newUid();
      await createUserFolder(uid, `shared-${systemId}`, 'Shared Game');
      const characterId = `char-${systemId}`;
      await saveCharacterToServer(
        uid,
        makeCharacter(systemId, {
          id: characterId,
          backstory: 'secret backstory',
          notes: 'secret notes',
          noteTabs: [{ id: 'tab-1', title: 'Secret tab', body: 'secret body' }],
          questLog: [
            {
              id: 'q1',
              title: 'Secret quest',
              status: 'active',
              description: 'secret quest',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ],
        }),
      );
      const { token } = await issueShareToken(uid, characterId, {
        permissions: {
          notes: false,
          sheetNotes: false,
          backstory: false,
          quests: false,
        },
      });

      const shared = await resolveSharedSheet(token);
      expect(shared, systemId).not.toBeNull();
      expect(shared?.permissions, systemId).toEqual({
        notes: false,
        sheetNotes: false,
        backstory: false,
        quests: false,
      });
      expect(shared?.character.notes, systemId).toBeUndefined();
      expect(shared?.character.noteTabs, systemId).toBeUndefined();
      expect(shared?.character.backstory, systemId).toBeUndefined();
      expect(shared?.character.questLog, systemId).toBeUndefined();
      expect(JSON.stringify(shared?.character), systemId).not.toContain(
        'secret',
      );
    }
  });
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
});
