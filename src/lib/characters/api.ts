import { characterNotFound, withOwner } from '@/lib/api/respond';
import type { Character } from '@/lib/types';

import { getCharacterFromServer } from './store';

/**
 * Сессия + безопасный id + существование листа. Живёт здесь, а не в
 * HTTP-хелперах ядра: ядро не должно знать про хранилище персонажей.
 */
export async function withOwnedCharacter(
  request: Request,
  params: Promise<{ id: string }>,
  handler: (context: {
    uid: string;
    id: string;
    character: Character;
  }) => Promise<Response>,
): Promise<Response> {
  return withOwner(request, params, async ({ uid, id }) => {
    const character = await getCharacterFromServer(uid, id);
    if (!character) return characterNotFound();
    return handler({ uid, id, character });
  });
}
