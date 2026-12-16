import type { SharePermissions } from '@/lib/share-permissions';

import type { PartyDefaultGrant } from './types';

/**
 * ─── LANDMARK: GRANT PRESETS ──────────────────────────────────────────────
 * Быстрые пресеты доступа по умолчанию. Они не трогают уже выданные гранты:
 * `PATCH /api/parties/{id}` меняет `settings.defaultGrant`, который сервер
 * применяет только к новым листам.
 *
 * Пресет — это пара «режим + разделы». «Без личного» — полный лист без
 * заметок мастера и предыстории; «Только визитка» — сводка, разделы в ней не
 * открываются, но выбранные значения сохраняются на случай возврата.
 */
export const GRANT_PRESET_IDS = ['full', 'noPersonal', 'visitingCard'] as const;

export type GrantPresetId = (typeof GRANT_PRESET_IDS)[number];

const ALL: SharePermissions = {
  notes: true,
  sheetNotes: true,
  backstory: true,
  quests: true,
};

const NO_PERSONAL: SharePermissions = {
  ...ALL,
  notes: false,
  backstory: false,
};

export const GRANT_PRESETS: Record<GrantPresetId, PartyDefaultGrant> = {
  full: { mode: 'sheet', permissions: { ...ALL } },
  noPersonal: { mode: 'sheet', permissions: { ...NO_PERSONAL } },
  visitingCard: { mode: 'summary', permissions: { ...ALL } },
};

/**
 * Дефолт нового стола: полный лист, но все четыре раздела сняты. Это не один
 * из пресетов, а ручное состояние (matchGrantPreset → null): мастер сам
 * отмечает, что хочет видеть у будущих игроков. Такой же дефолт получают
 * старые записи без поля `defaultGrant`.
 */
export const DEFAULT_PARTY_GRANT: PartyDefaultGrant = {
  mode: 'sheet',
  permissions: {
    notes: false,
    sheetNotes: false,
    backstory: false,
    quests: false,
  },
};

function samePermissions(
  left: SharePermissions,
  right: SharePermissions,
): boolean {
  return (
    left.notes === right.notes &&
    left.sheetNotes === right.sheetNotes &&
    left.backstory === right.backstory &&
    left.quests === right.quests
  );
}

/**
 * Какой пресет соответствует настройке. `null` — ручная комбинация (старая
 * запись или правка через «Персонажи и доступ»): плитки тогда не выбраны, и
 * диалог не врёт, что это один из пресетов.
 */
export function matchGrantPreset(
  grant: PartyDefaultGrant,
): GrantPresetId | null {
  if (grant.mode === 'summary') return 'visitingCard';
  if (samePermissions(grant.permissions, GRANT_PRESETS.full.permissions)) {
    return 'full';
  }
  if (
    samePermissions(grant.permissions, GRANT_PRESETS.noPersonal.permissions)
  ) {
    return 'noPersonal';
  }
  return null;
}
