'use client';

import * as React from 'react';

import {
  ConditionsList,
  useCharacterContext,
  useTranslation,
} from '@/games/plugin-host';

import { conditionKindKey } from '../labels';
import {
  SANDBOX_CONDITION_KINDS,
  type SandboxCondition,
  type SandboxConditionKind,
} from '../types';
import {
  SectionCard,
  type SandboxSectionProps,
  type SectionHandle,
} from '../ui-helpers';

/**
 * ─── PATTERN: STRUCTURED CONDITIONS (P06) ─────────────────────────────────
 * Состояния — структурные записи (`kind`, `severity`, `effect`, `source`), а
 * не текст в заметках: по ним история и экспорт показывают «Травма ·
 * Sprained ankle», а не абзац. Типы и источники объявляет редакция, ядро
 * только рисует список.
 *
 * Черновик живёт до Save, как у остальных секций: игрок может добавить
 * несколько записей и отменить всё, не трогая лист.
 */
const CONDITION_SOURCES = ['manual', 'session', 'import'] as const;

export const ConditionsSection = React.forwardRef<
  SectionHandle,
  SandboxSectionProps
>(function ConditionsSection(
  { character, showEditButtons, onEditingChange },
  ref,
) {
  const { updateCharacter } = useCharacterContext();
  const { t } = useTranslation();
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState<SandboxCondition[]>(() => [
    ...character.conditions,
  ]);

  const startEditing = () => {
    setDraft([...character.conditions]);
    setEditing(true);
    onEditingChange?.(true);
  };

  const stopEditing = () => {
    setEditing(false);
    onEditingChange?.(false);
  };

  const save = () => {
    updateCharacter(character.id, { conditions: [...draft] });
    stopEditing();
  };

  React.useImperativeHandle(ref, () => ({
    saveAll: () => {
      if (editing) save();
    },
  }));

  const kindLabels: Record<string, string> = {
    injury: t(conditionKindKey('injury')),
    boon: t(conditionKindKey('boon')),
    curse: t(conditionKindKey('curse')),
  };
  const sourceLabels: Record<string, string> = {
    manual: t('sandbox.sourceManual'),
    session: t('sandbox.sourceSession'),
    import: t('sandbox.sourceImport'),
  };

  return (
    <SectionCard
      title={t('sandbox.conditions')}
      editing={editing}
      onEdit={startEditing}
      onSave={save}
      showEditButtons={showEditButtons}
      testId="sandbox-conditions"
    >
      <ConditionsList<SandboxCondition>
        conditions={editing ? draft : character.conditions}
        onChange={setDraft}
        kinds={SANDBOX_CONDITION_KINDS as readonly SandboxConditionKind[]}
        sources={CONDITION_SOURCES}
        positiveKinds={['boon']}
        editing={editing}
        labels={{
          title: '',
          add: t('sandbox.addCondition'),
          empty: t('sandbox.emptyConditions'),
          name: t('common.name'),
          kind: t('sandbox.conditionKind'),
          severity: t('sandbox.severity'),
          effect: t('sandbox.effect'),
          notes: t('sandbox.notes'),
          source: t('sandbox.source'),
          remove: t('sandbox.removeCondition'),
          kindLabels,
          sourceLabels,
        }}
      />
    </SectionCard>
  );
});
