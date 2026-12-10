// src/lib/parties/grant-selection.ts
import type { SharePermissions } from '@/lib/share-permissions';

import type { PartyGrantMode } from './types';

/**
 * ─── LANDMARK: MEMBER GRANT SELECTION ─────────────────────────────────────
 * `PUT /api/parties/{id}/grants` принимает полный список грантов участника.
 * Диалог «Добавить персонажа» собирает его из отмеченных листов: для уже
 * выданного гранта сохраняются `mode`/`permissions`, новый уходит без них —
 * сервер применит `defaultGrant` стола.
 *
 * Функция намеренно чистая и живёт вне компонента: правило «не сбрасывать
 * доступ при повторном сохранении» проверяется unit-тестом, а не глазами в
 * браузере.
 */

export interface SelectedGrantSource {
  characterId: string;
  mode: PartyGrantMode;
  permissions: SharePermissions;
}

export interface MemberGrantPayload {
  characterId: string;
  mode?: PartyGrantMode;
  permissions?: SharePermissions;
}

export function buildMemberGrantsPayload(
  selectedIds: Iterable<string>,
  existing: readonly SelectedGrantSource[],
): MemberGrantPayload[] {
  const byCharacter = new Map(
    existing.map((grant) => [grant.characterId, grant]),
  );
  const seen = new Set<string>();
  const payload: MemberGrantPayload[] = [];
  for (const characterId of selectedIds) {
    if (seen.has(characterId)) continue;
    seen.add(characterId);
    const current = byCharacter.get(characterId);
    payload.push(
      current
        ? {
            characterId,
            mode: current.mode,
            permissions: current.permissions,
          }
        : { characterId },
    );
  }
  return payload;
}
