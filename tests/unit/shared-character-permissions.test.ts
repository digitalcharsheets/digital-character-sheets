import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { issueShareToken, saveCharacterToServer } from '@/lib/characters';
import { newUid } from '@/lib/ids';
import {
  resolveSharedSheet,
  sanitizeCharacterForShare,
} from '@/lib/shared-character';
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
      statNotes: { intelligence: 'secret stat note' },
      hitPointsNotes: 'secret hp note',
      hpTracking: 'secret tracking',
      companions: [
        {
          id: 'c1',
          name: 'Pet',
          notes: 'secret companion note',
          statNotes: { intelligence: 'secret companion stat' },
          hitPointsNotes: 'secret companion hp',
          hpTracking: 'secret companion tracking',
        },
      ],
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
    const sanitizedRecord = sanitized as unknown as Record<string, unknown>;
    expect(sanitizedRecord.statNotes).toBeUndefined();
    expect(sanitizedRecord.hitPointsNotes).toBeUndefined();
    expect(sanitizedRecord.hpTracking).toBeUndefined();
    const companion = (
      sanitizedRecord.companions as Record<string, unknown>[]
    )[0];
    expect(companion.notes).toBeUndefined();
    expect(companion.statNotes).toBeUndefined();
    expect(companion.hitPointsNotes).toBeUndefined();
    expect(companion.hpTracking).toBeUndefined();
    expect(JSON.stringify(sanitized)).not.toContain('secret');
    // Исходный объект не тронут.
    expect(source.notes).toBe('secret notes');
  });

  it('не вычищает заметки квеста, когда закрыты только заметки на листе', () => {
    const source = rawCharacter({
      id: 'char-quest-notes',
      notes: 'public notes',
      statNotes: { intelligence: 'stat note' },
      hitPointsNotes: 'hp note',
      hpTracking: 'tracking note',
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
    const notesRecord = sanitized as unknown as Record<string, unknown>;
    expect(notesRecord.statNotes).toBeUndefined();
    expect(notesRecord.hitPointsNotes).toBeUndefined();
    expect(notesRecord.hpTracking).toBeUndefined();
    expect(notesRecord.notes).toBe('public notes');
  });

  it('оставляет специальные note-поля при sheetNotes=true', () => {
    const source = rawCharacter({
      id: 'char-inline-allowed',
      statNotes: { intelligence: 'stat note' },
      hitPointsNotes: 'hp note',
      hpTracking: 'tracking note',
      companions: [
        {
          id: 'c1',
          name: 'Pet',
          hitPointsNotes: 'companion hp',
          hpTracking: 'companion tracking',
        },
      ],
    });

    const sanitized = sanitizeCharacterForShare(source, {
      notes: true,
      sheetNotes: true,
      backstory: true,
      quests: true,
    });

    const record = sanitized as unknown as Record<string, unknown>;
    expect(record.statNotes).toEqual({ intelligence: 'stat note' });
    expect(record.hitPointsNotes).toBe('hp note');
    expect(record.hpTracking).toBe('tracking note');
    const companion = (record.companions as Record<string, unknown>[])[0];
    expect(companion.hitPointsNotes).toBe('companion hp');
    expect(companion.hpTracking).toBe('companion tracking');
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
