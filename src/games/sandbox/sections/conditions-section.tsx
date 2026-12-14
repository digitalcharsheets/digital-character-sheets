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
 * Черновик живёт до автосохранения/выхода из правки: игрок может добавить
 * несколько записей и отменить всё, не трогая лист. Пустые строки в лист не
 * уходят и отбрасываются при выходе.
 */
const CONDITION_SOURCES = ['manual', 'session', 'import'] as const;
const EMPTY_CONDITIONS: SandboxCondition[] = [];

export function ConditionsSection({ character }: SandboxSectionProps) {
  const { updateCharacter, editMode } = useCharacterContext();
  const { t } = useTranslation();
  const source = character.conditions ?? EMPTY_CONDITIONS;
  const { draft, setDraft } = useSectionDraft({
    source,
    syncKey: character.id,
    save: (value) => {
      const meaningful = value.filter((item) => item.name.trim() !== '');
      if (sameConditions(meaningful, source)) return;
      updateCharacter(character.id, { conditions: meaningful });
    },
  });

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
    <SectionCard title={t('sandbox.conditions')} testId="sandbox-conditions">
      <ConditionsList<SandboxCondition>
        conditions={editMode ? draft : source}
        onChange={setDraft}
        kinds={SANDBOX_CONDITION_KINDS as readonly SandboxConditionKind[]}
        sources={CONDITION_SOURCES}
        positiveKinds={['boon']}
        editing={editMode}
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

function sameConditions(
  next: readonly SandboxCondition[],
  current: readonly SandboxCondition[],
): boolean {
  if (next.length !== current.length) return false;
  return next.every((item, index) => {
    const other = current[index];
    return (
      other !== undefined &&
      item.id === other.id &&
      item.kind === other.kind &&
      item.name === other.name &&
      (item.severity ?? '') === (other.severity ?? '') &&
      (item.effect ?? '') === (other.effect ?? '') &&
      (item.notes ?? '') === (other.notes ?? '') &&
      (item.source ?? '') === (other.source ?? '')
    );
  });
}
