import { PartySceneError } from '@/lib/scene';

import { requireGm } from './access';
import type { PartyRecordV1 } from './record';

/**
 * ─── LANDMARK: PARTY SCENES POLICY ───────────────────────────────────────
 * Права и состояние стола для операций со сценами: только GM, архивный стол
 * только читается, состав участников для проверки токенов. Вынесено из
 * `scenes.ts`, чтобы сервис сцен не повторял эти проверки.
 */
function assertGm(party: PartyRecordV1, actorUid: string): void {
  if (!requireGm(party, actorUid)) {
    throw new PartySceneError(403, 'gm_required', 'Only the GM can do this.');
  }
}

function assertWritable(party: PartyRecordV1): void {
  if (party.archivedAt) {
    throw new PartySceneError(
      403,
      'party_archived',
      'An archived party is read-only.',
    );
  }
}

function memberIdsOf(party: PartyRecordV1): Set<string> {
  return new Set(party.members.map((member) => member.id));
}

export { assertGm, assertWritable, memberIdsOf };
