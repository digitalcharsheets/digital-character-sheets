import { describe, expect, it } from 'vitest';

import {
  GRANT_PRESET_IDS,
  GRANT_PRESETS,
  matchGrantPreset,
} from '@/lib/parties/grant-presets';
import type { PartyDefaultGrant } from '@/lib/parties/types';

describe('grant presets', () => {
  it('каждый пресет узнаётся обратно', () => {
    for (const id of GRANT_PRESET_IDS) {
      expect(matchGrantPreset(GRANT_PRESETS[id])).toBe(id);
    }
  });

  it('без личного — полный лист без заметок и предыстории', () => {
    const preset = GRANT_PRESETS.noPersonal;
    expect(preset.mode).toBe('sheet');
    expect(preset.permissions.notes).toBe(false);
    expect(preset.permissions.backstory).toBe(false);
    expect(preset.permissions.sheetNotes).toBe(true);
    expect(preset.permissions.quests).toBe(true);
    expect(preset).not.toEqual(GRANT_PRESETS.full);
  });

  it('сводка — визитка независимо от разделов', () => {
    const custom: PartyDefaultGrant = {
      mode: 'summary',
      permissions: {
        notes: false,
        sheetNotes: false,
        backstory: false,
        quests: false,
      },
    };
    expect(matchGrantPreset(custom)).toBe('visitingCard');
  });

  it('ручная комбинация пресетом не считается', () => {
    const custom: PartyDefaultGrant = {
      mode: 'sheet',
      permissions: {
        notes: true,
        sheetNotes: false,
        backstory: true,
        quests: true,
      },
    };
    expect(matchGrantPreset(custom)).toBeNull();
  });
});
