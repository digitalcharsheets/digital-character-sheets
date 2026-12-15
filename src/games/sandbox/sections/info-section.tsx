'use client';

import * as React from 'react';

import { Lock } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  useCharacterContext,
  useSectionDraft,
  useTranslation,
} from '@/games/plugin-host';

import { isCreationFieldLocked } from '../field-policy';
import { SectionCard, type SandboxSectionProps } from '../kit';

/**
 * ─── PATTERN: SECTION SAVE (P02) ──────────────────────────────────────────
 * Секция «Персонаж»: три текстовых поля и черновик, который уходит в лист
 * сам — по паузе, на blur и при выходе из правки. Ровно так же устроены
 * остальные секции макета, поэтому лист может дослать всё открытое через
 * `saveAll`, не зная, что внутри.
 *
 * Правка общая на лист (`editMode` из контекста), своих кнопок у секции нет.
 * `readOnly`, а не `disabled`: поле остаётся фокусируемым и читаемым
 * скринридером, но менять его в просмотре нельзя.
 */
export function InfoSection({ character }: SandboxSectionProps) {
  const { updateCharacter, editMode } = useCharacterContext();
  const { t } = useTranslation();
  const lockedOrigin = isCreationFieldLocked(character, 'origin');
  const lockedRole = isCreationFieldLocked(character, 'role');
  const { draft, setPatch } = useSectionDraft({
    // Весь лист как источник: save пишет только три своих поля, а пустой
    // черновик синхронизируется с любым обновлением листа.
    source: character,
    syncKey: character.id,
    save: (value) => {
      const rank = value.rank.trim();
      const origin = value.origin.trim();
      const role = value.role.trim();
      if (
        rank === character.rank &&
        origin === character.origin &&
        role === character.role
      ) {
        return;
      }
      updateCharacter(character.id, { rank, origin, role });
    },
  });

  return (
    <SectionCard title={t('sandbox.infoSection')} testId="sandbox-info">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field
          id="sandbox-rank"
          label={t('sandbox.rank')}
          value={editMode ? draft.rank : character.rank}
          readOnly={!editMode}
          onChange={(rank) => setPatch({ rank })}
        />
        <Field
          id="sandbox-origin"
          label={t('sandbox.origin')}
          value={editMode ? draft.origin : character.origin}
          readOnly={!editMode || lockedOrigin}
          locked={lockedOrigin}
          onChange={(origin) => setPatch({ origin })}
        />
        <Field
          id="sandbox-role"
          label={t('sandbox.role')}
          value={editMode ? draft.role : character.role}
          readOnly={!editMode || lockedRole}
          locked={lockedRole}
          onChange={(role) => setPatch({ role })}
        />
      </div>
    </SectionCard>
  );
}

function Field({
  id,
  label,
  value,
  readOnly,
  locked,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  readOnly: boolean;
  locked?: boolean;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1">
      <Label
        htmlFor={id}
        className="text-muted-foreground flex items-center gap-1 text-sm"
      >
        {label}
        {locked && (
          <Lock
            className="h-3 w-3"
            aria-label={t('sandbox.lockedAtCreation')}
          />
        )}
      </Label>
      {readOnly ? (
        <div className="flex min-h-10 items-center text-sm font-medium">
          {value || '—'}
        </div>
      ) : (
        <Input
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  );
}
