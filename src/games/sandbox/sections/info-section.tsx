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
 * Секция «Персонаж»: три текстовых поля, собственный Edit/Save и черновик,
 * который не уходит в лист до сохранения. Ровно так же устроены остальные
 * секции макета, поэтому лист может сохранить всё открытое через `saveAll`,
 * не зная, что внутри.
 *
 * `readOnly`, а не `disabled`: поле остаётся фокусируемым и читаемым
 * скринридером, но менять его в просмотре нельзя.
 */
export function InfoSection({
  character,
  showEditButtons,
  onEditingChange,
}: SandboxSectionProps) {
  const { updateCharacter } = useCharacterContext();
  const { t } = useTranslation();
  const [editing, setEditing] = React.useState(false);
  const lockedOrigin = isCreationFieldLocked(character, 'origin');
  const lockedRole = isCreationFieldLocked(character, 'role');
  const stopEditing = () => {
    setEditing(false);
    onEditingChange?.(false);
  };
  const {
    draft,
    setPatch,
    save: saveDraft,
  } = useSectionDraft({
    source: character,
    syncKey: character.id,
    autoRegister: editing,
    save: (value) => {
      updateCharacter(character.id, {
        rank: value.rank.trim(),
        origin: value.origin.trim(),
        role: value.role.trim(),
      });
      stopEditing();
    },
  });

  const startEditing = () => {
    setEditing(true);
    onEditingChange?.(true);
  };

  const save = () => {
    saveDraft();
  };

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
          onChange={(rank) => setPatch({ rank })}
        />
        <Field
          id="sandbox-origin"
          label={t('sandbox.origin')}
          value={editing ? draft.origin : character.origin}
          readOnly={!editing || lockedOrigin}
          locked={lockedOrigin}
          onChange={(origin) => setPatch({ origin })}
        />
        <Field
          id="sandbox-role"
          label={t('sandbox.role')}
          value={editing ? draft.role : character.role}
          readOnly={!editing || lockedRole}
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
