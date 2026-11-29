'use client';

import * as React from 'react';

import { Lock } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCharacterContext, useTranslation } from '@/games/plugin-host';

import { isCreationFieldLocked } from '../field-policy';
import type { SandboxCharacter } from '../types';
import {
  SectionCard,
  type SandboxSectionProps,
  type SectionHandle,
} from '../ui-helpers';

/**
 * ─── PATTERN: SECTION SAVE (P02) ──────────────────────────────────────────
 * Секция «Персонаж»: три текстовых поля, собственный Edit/Save и черновик,
 * который не уходит в лист до сохранения. Ровно так же устроены остальные
 * секции макета, поэтому лист может сохранить всё открытое через `saveAll`,
 * не зная, что внутри.
 *
 * `readOnly`, а не `disabled`: поле остаётся фокусируемым и читаемым
 * скринридером, но менять его в просмотре нельзя.
 */
export const InfoSection = React.forwardRef<SectionHandle, SandboxSectionProps>(
  function InfoSection({ character, showEditButtons, onEditingChange }, ref) {
    const { updateCharacter } = useCharacterContext();
    const { t } = useTranslation();
    const [editing, setEditing] = React.useState(false);
    const [draft, setDraft] = React.useState(() => fieldsOf(character));
    const lockedOrigin = isCreationFieldLocked(character, 'origin');
    const lockedRole = isCreationFieldLocked(character, 'role');

    // Черновик снимается с листа в момент входа в правку, а просмотр читает
    // сам лист. Так внешнее обновление (сервер, импорт) не требует эффекта,
    // который переписывал бы состояние и вызывал лишний рендер.
    const startEditing = () => {
      setDraft(fieldsOf(character));
      setEditing(true);
      onEditingChange?.(true);
    };

    const stopEditing = () => {
      setEditing(false);
      onEditingChange?.(false);
    };

    const save = () => {
      updateCharacter(character.id, {
        rank: draft.rank.trim(),
        origin: draft.origin.trim(),
        role: draft.role.trim(),
      });
      stopEditing();
    };

    React.useImperativeHandle(ref, () => ({
      saveAll: () => {
        if (editing) save();
      },
    }));

    return (
      <SectionCard
        title={t('sandbox.infoSection')}
        editing={editing}
        onEdit={startEditing}
        onSave={save}
        showEditButtons={showEditButtons}
        testId="sandbox-info"
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <Field
            id="sandbox-rank"
            label={t('sandbox.rank')}
            value={editing ? draft.rank : character.rank}
            readOnly={!editing}
            onChange={(rank) => setDraft((current) => ({ ...current, rank }))}
          />
          <Field
            id="sandbox-origin"
            label={t('sandbox.origin')}
            value={editing ? draft.origin : character.origin}
            readOnly={!editing || lockedOrigin}
            locked={lockedOrigin}
            onChange={(origin) =>
              setDraft((current) => ({ ...current, origin }))
            }
          />
          <Field
            id="sandbox-role"
            label={t('sandbox.role')}
            value={editing ? draft.role : character.role}
            readOnly={!editing || lockedRole}
            locked={lockedRole}
            onChange={(role) => setDraft((current) => ({ ...current, role }))}
          />
        </div>
      </SectionCard>
    );
  },
);

function fieldsOf(character: SandboxCharacter) {
  return {
    rank: character.rank,
    origin: character.origin,
    role: character.role,
  };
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
        <div className="flex min-h-9 items-center text-sm font-medium">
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
