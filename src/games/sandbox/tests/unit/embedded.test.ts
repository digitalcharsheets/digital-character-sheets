import { describe, expect, it } from 'vitest';

import { createSandboxDemo } from '../../demo';
import { sandboxFindEmbedded, sandboxUpdateEmbedded } from '../../embedded';
import type { SandboxCharacter } from '../../types';

/**
 * ─── LANDMARK: SANDBOX EMBEDDED ───────────────────────────────────────────
 * Необязательная ветка SDK, которую легко «объявить и не проверить»:
 * вложенная сущность. Проверяем поведение, а не наличие полей: спутник
 * находится по виртуальному id, обновляется патчем и не мутирует лист.
 */
describe('sandbox: вложенный спутник', () => {
  const character = createSandboxDemo() as SandboxCharacter;

  it('находит спутник только по своему виртуальному id', () => {
    expect(
      sandboxFindEmbedded(character, 'companion-servo-skull'),
    ).toMatchObject({ id: 'servo-skull', name: 'Servo-skull' });
    expect(sandboxFindEmbedded(character, 'companion-missing')).toBeUndefined();
    expect(sandboxFindEmbedded(character, 'servo-skull')).toBeUndefined();
  });

  it('обновляет спутник, не мутируя лист, и возвращает патч', () => {
    const snapshot = structuredClone(character);
    const updated = sandboxUpdateEmbedded(character, 'companion-servo-skull', {
      name: 'Renamed',
      notes: 'new note',
    });
    expect(updated?.character.companion?.name).toBe('Renamed');
    expect(updated?.patch.companion?.id).toBe('servo-skull');
    expect(character).toEqual(snapshot);
    expect(
      sandboxUpdateEmbedded(character, 'companion-missing', {}),
    ).toBeUndefined();
  });
});
