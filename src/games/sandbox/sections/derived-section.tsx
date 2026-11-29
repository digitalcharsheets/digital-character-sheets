'use client';

import * as React from 'react';

import { RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCharacterContext, useTranslation } from '@/games/plugin-host';

import { totalScore } from '../rules';
import {
  SANDBOX_STATS,
  type SandboxCharacter,
  type SandboxStat,
} from '../types';
import {
  SectionCard,
  type SandboxSectionProps,
  type SectionHandle,
} from '../ui-helpers';

/**
 * ─── PATTERN: DERIVED + MANUAL OVERRIDE (P04) ─────────────────────────────
 * Характеристики, итог и ручная поправка. Итог не редактируется напрямую:
 * его считает `derive`, а поправка — отдельное поле, которое видно и можно
 * сбросить к формуле. Так домашний бонус не ломает правило и не теряется
 * молча.
 *
 * Вес и свободный опыт показаны здесь же: это тоже производные, но из
 * коллекции и журнала, а не из характеристик. Один блок показывает, что
 * `derive` считает разные срезы листа.
 */
export const DerivedSection = React.forwardRef<
  SectionHandle,
  SandboxSectionProps
>(function DerivedSection(
  { character, showEditButtons, onEditingChange },
  ref,
) {
  const { updateCharacter } = useCharacterContext();
  const { t } = useTranslation();
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(() => numbersOf(character));

  // Просмотр читает лист, правка — черновик, снятый в момент входа. Эффект
  // синхронизации здесь не нужен и дал бы лишний рендер на каждое сохранение.
  const startEditing = () => {
    setDraft(numbersOf(character));
    setEditing(true);
    onEditingChange?.(true);
  };

  const stopEditing = () => {
    setEditing(false);
    onEditingChange?.(false);
  };

  const save = () => {
    updateCharacter(character.id, {
      stats: { might: draft.might, wits: draft.wits },
      manualTotal: draft.manualTotal,
      total: totalScore(draft.might, draft.wits, draft.manualTotal),
    });
    stopEditing();
  };

  React.useImperativeHandle(ref, () => ({
    saveAll: () => {
      if (editing) save();
    },
  }));

  const preview = totalScore(draft.might, draft.wits, draft.manualTotal);

  return (
    <SectionCard
      title={t('sandbox.derivedSection')}
      editing={editing}
      onEdit={startEditing}
      onSave={save}
      showEditButtons={showEditButtons}
      testId="sandbox-derived"
    >
      <div className="grid grid-cols-2 gap-3">
        {SANDBOX_STATS.map((stat) => (
          <StatField
            key={stat}
            stat={stat}
            value={editing ? draft[stat] : character.stats[stat]}
            readOnly={!editing}
            label={t(`sandbox.stat.${stat}`)}
            onChange={(value) =>
              setDraft((current) => ({ ...current, [stat]: value }))
            }
          />
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3 border-t pt-3">
        <div className="min-w-24">
          <div className="text-muted-foreground text-xs uppercase">
            {t('sandbox.total')}
          </div>
          <div
            className="text-primary text-2xl font-semibold"
            data-testid="sandbox-total"
            title={`${t('sandbox.total')}: ${editing ? preview : character.total}`}
          >
            {editing ? preview : character.total}
          </div>
        </div>

        {editing && (
          <div className="space-y-1">
            <Label htmlFor="sandbox-manual-total" className="text-sm">
              {t('sandbox.manualTotal')}
            </Label>
            <div className="flex items-center gap-1">
              <Input
                id="sandbox-manual-total"
                type="number"
                min={-999}
                max={999}
                value={draft.manualTotal}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    manualTotal: clampInt(event.target.value, -999, 999),
                  }))
                }
                className="h-8 w-24"
              />
              {draft.manualTotal !== 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  aria-label={t('sandbox.resetTotal')}
                  title={t('sandbox.resetTotal')}
                  onClick={() =>
                    setDraft((current) => ({ ...current, manualTotal: 0 }))
                  }
                >
                  <RotateCcw className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        )}

        <div className="text-muted-foreground ml-auto text-right text-xs">
          <div>
            {t('sandbox.carryWeight')}:{' '}
            <span className="text-foreground font-medium">
              {character.carryWeight}
            </span>
          </div>
          <div>
            {t('sandbox.xpFree')}:{' '}
            <span className="text-foreground font-medium">
              {character.xpFree}
            </span>
          </div>
        </div>
      </div>
    </SectionCard>
  );
});

function numbersOf(character: SandboxCharacter) {
  return {
    might: character.stats.might,
    wits: character.stats.wits,
    manualTotal: character.manualTotal,
  };
}

function clampInt(value: string, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(Math.max(Math.trunc(parsed), min), max);
}

function StatField({
  stat,
  label,
  value,
  readOnly,
  onChange,
}: {
  stat: SandboxStat;
  label: string;
  value: number;
  readOnly: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-1">
      <Label
        htmlFor={`sandbox-stat-${stat}`}
        className="text-muted-foreground text-sm"
      >
        {label}
      </Label>
      {readOnly ? (
        <div className="text-lg font-semibold">{value}</div>
      ) : (
        <Input
          id={`sandbox-stat-${stat}`}
          type="number"
          min={1}
          max={99}
          value={value}
          onChange={(event) => onChange(clampInt(event.target.value, 1, 99))}
          className="h-9"
        />
      )}
    </div>
  );
}
