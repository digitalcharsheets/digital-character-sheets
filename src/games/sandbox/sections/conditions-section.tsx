'use client';

import * as React from 'react';

import {
  ConditionsList,
  useCharacterContext,
  useSectionDraft,
  useTranslation,
} from '@/games/plugin-host';

import { SectionCard, type SandboxSectionProps } from '../kit';
import { conditionKindKey } from '../labels';
import {
  SANDBOX_CONDITION_KINDS,
  type SandboxCondition,
  type SandboxConditionKind,
} from '../types';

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

export function ConditionsSection({
  character,
  showEditButtons,
  onEditingChange,
}: SandboxSectionProps) {
  const { updateCharacter } = useCharacterContext();
  const { t } = useTranslation();
  const [editing, setEditing] = React.useState(false);
  const stopEditing = () => {
    setEditing(false);
    onEditingChange?.(false);
  };
  const {
    draft,
    setDraft,
    save: saveDraft,
  } = useSectionDraft({
    source: character.conditions,
    syncKey: character.id,
    autoRegister: editing,
    save: (value) => {
      updateCharacter(character.id, { conditions: [...value] });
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
}
