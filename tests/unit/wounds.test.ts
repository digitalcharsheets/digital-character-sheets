import { describe, expect, it } from 'vitest';

import { listGameModules } from '@/games/registry';
import { validateCharacterPatch } from '@/lib/characters';

import { makeCharacter } from '@tests/support';

/** Вунды DH: нижний предел `-max` в схемах редакций и на патче PUT. */
describe('wounds в схемах редакций', () => {
  for (const gameModule of listGameModules()) {
    const base = makeCharacter(gameModule.id);
    if (!base.wounds || typeof base.wounds !== 'object') continue;

    it(`${gameModule.id}: принимает -max`, () => {
      const parsed = gameModule.schema.safeParse({
        ...base,
        wounds: { current: -15, max: 15 },
      });
      expect(parsed.success).toBe(true);
    });

    it(`${gameModule.id}: патч PUT с -max проходит валидацию`, () => {
      const patch = validateCharacterPatch(
        gameModule,
        base as unknown as Record<string, unknown>,
        { wounds: { current: -15, max: 15 } },
      );
      expect(patch.ok).toBe(true);
    });

    it(`${gameModule.id}: не принимает значение ниже -pool`, () => {
      const parsed = gameModule.schema.safeParse({
        ...base,
        wounds: { current: -1_000_000, max: 15 },
      });
      expect(parsed.success).toBe(false);
    });
  }
});
