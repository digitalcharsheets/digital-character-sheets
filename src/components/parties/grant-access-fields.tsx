// src/components/parties/grant-access-fields.tsx
'use client';

import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useTranslation } from '@/context/language-context';
import type { TranslationKey } from '@/lib/i18n';
import type { PartyGrantMode } from '@/lib/parties/shared';
import type {
  SharePermissionKey,
  SharePermissions,
} from '@/lib/share-permissions';

export interface GrantAccessValue {
  mode: PartyGrantMode;
  permissions: SharePermissions;
}

export const GRANT_PERMISSION_ROWS: readonly {
  key: SharePermissionKey;
  label: TranslationKey;
}[] = [
  { key: 'notes', label: 'share.permissionNotes' },
  { key: 'sheetNotes', label: 'share.permissionSheetNotes' },
  { key: 'backstory', label: 'share.permissionBackstory' },
  { key: 'quests', label: 'share.permissionQuests' },
];

/**
 * ─── LANDMARK: GRANT ACCESS FIELDS ────────────────────────────────────────
 * Один редактор доступа для гранта игрока и NPC мастера: режим
 * (`sheet`/`summary`) и разрешённые разделы.
 *
 * В режиме `summary` разделы не рендерятся: сводка их не открывает, и
 * оставленные на экране чекбоксы обещали бы доступ, которого нет. Выбор
 * разделов хранится в значении родителя, поэтому возврат на `sheet`
 * восстанавливает прежние галочки.
 *
 * В диалоге доступа подсказка «что даёт режим» показывается один раз на весь
 * список (`compact`), а в мастере создания стола и настройках — рядом с
 * полями, как раньше: там это единственное место, где она объясняет выбор.
 */
export function GrantAccessFields({
  testIdPrefix,
  suffix,
  value,
  onChange,
  disabled = false,
  compact = false,
}: {
  /** `grant` для игрока, `npc` для NPC: на этом строится test id. */
  testIdPrefix: string;
  /** Идентификатор листа: отличает поля разных строк диалога. */
  suffix: string;
  value: GrantAccessValue;
  onChange: (next: GrantAccessValue) => void;
  disabled?: boolean;
  /** Диалог доступа: без разделителя и подсказки (её показывает сам диалог). */
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const modeId = `${testIdPrefix}-mode-${suffix}`;

  const setMode = (mode: PartyGrantMode) => {
    onChange({ mode, permissions: value.permissions });
  };

  const togglePermission = (key: SharePermissionKey) => {
    onChange({
      mode: value.mode,
      permissions: { ...value.permissions, [key]: !value.permissions[key] },
    });
  };

  return (
    <div className={compact ? 'space-y-2' : 'mt-2 space-y-2 border-t pt-2'}>
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor={modeId} className="text-muted-foreground text-xs">
          {t('parties.accessMode')}
        </Label>
        <Select
          value={value.mode}
          onValueChange={(next) => setMode(next as PartyGrantMode)}
          disabled={disabled}
        >
          <SelectTrigger
            id={modeId}
            className="h-8 w-40 text-xs"
            data-testid={modeId}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="sheet">
              {t('parties.accessModeSheet')}
            </SelectItem>
            <SelectItem value="summary">
              {t('parties.accessModeSummary')}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      {compact ? null : (
        <p className="text-muted-foreground text-xs">
          {t('parties.accessModeHint')}
        </p>
      )}

      {value.mode === 'sheet' && (
        <div className="grid gap-1 sm:grid-cols-2">
          {GRANT_PERMISSION_ROWS.map((permission) => (
            <label
              key={permission.key}
              className="flex cursor-pointer items-center gap-2 py-1 text-xs sm:py-0"
            >
              <Checkbox
                checked={Boolean(value.permissions[permission.key])}
                onCheckedChange={() => togglePermission(permission.key)}
                disabled={disabled}
                data-testid={`${testIdPrefix}-${permission.key}-${suffix}`}
              />
              {t(permission.label)}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
