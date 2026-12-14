'use client';

import * as React from 'react';

import { Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  useCharacterContext,
  useSectionDraft,
  useTranslation,
} from '@/games/plugin-host';

import { SectionCard, type SandboxSectionProps } from '../kit';
import type { SandboxCompanion } from '../types';

/**
 * ─── PATTERN: NESTED ENTITY (P03) ─────────────────────────────────────────
 * Спутник живёт внутри листа, но адресуется виртуальным id `companion-<id>`:
 * ядро знает только формат, а поиск и слияние делает плагин
 * (`findEmbedded`/`updateEmbedded`). Секция пишет не в корень листа, а по
 * виртуальному id, и хост сам решает, какой патч вернуть.
 *
 * Правка общая (`editMode`), своих кнопок Edit/Save у секции нет. Пустой
 * спутник без имени не уходит в лист и отбрасывается при выходе из правки.
 * Заметки спутника уважают `shareAccess`: гостю, которому скрыли заметки,
 * они не показываются и не редактируются.
 */
export function CompanionSection({ character }: SandboxSectionProps) {
  const { updateCharacter, shareAccess, editMode, setEditMode, readOnly } =
    useCharacterContext();
  const { t } = useTranslation();
  const companion = character.companion;
  const notesVisible = shareAccess?.sheetNotes !== false;
  // Снимок спутника стабилен между рендерами одного листа: без useMemo
  // новый объект-заглушка каждый рендер сбрасывал бы черновик.
  const companionSource = React.useMemo<SandboxCompanion>(
    () =>
      companion
        ? { ...companion }
        : { id: 'companion-1', name: '', kind: '', notes: '' },
    [companion],
  );
  const { draft, setDraft } = useSectionDraft({
    source: companionSource,
    syncKey: character.id,
    save: (value) => {
      const name = value.name.trim();
      const kind = value.kind.trim();
      if (companion) {
        if (
          name === companion.name &&
          kind === companion.kind &&
          (!notesVisible || value.notes === (companion.notes ?? ''))
        ) {
          return;
        }
        updateCharacter(`companion-${value.id}`, {
          name,
          kind,
          ...(notesVisible ? { notes: value.notes } : {}),
        });
        return;
      }
      // Новый спутник без имени — пустой Add: не уходит в лист.
      if (!name && !kind && (!notesVisible || value.notes.trim() === '')) {
        return;
      }
      updateCharacter(character.id, {
        companion: {
          id: value.id,
          name,
          kind,
          ...(notesVisible ? { notes: value.notes } : {}),
        },
      });
    },
  });

  const beginCompanion = () => {
    // Пустой черновик уже в draft: клик лишь открывает правку, запись
    // уйдёт после первого содержательного ввода.
    setEditMode(true);
  };

  return (
    <SectionCard title={t('sandbox.companion')} testId="sandbox-companion">
      {editMode ? (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="sandbox-companion-name">
                {t('sandbox.companionName')}
              </Label>
              <Input
                id="sandbox-companion-name"
                value={draft.name}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="sandbox-companion-kind">
                {t('sandbox.companionKind')}
              </Label>
              <Input
                id="sandbox-companion-kind"
                value={draft.kind}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    kind: event.target.value,
                  }))
                }
              />
            </div>
          </div>
          {notesVisible && (
            <div className="space-y-1">
              <Label htmlFor="sandbox-companion-notes">
                {t('sandbox.notes')}
              </Label>
              <Textarea
                id="sandbox-companion-notes"
                value={draft.notes}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    notes: event.target.value,
                  }))
                }
              />
            </div>
          )}
        </div>
      ) : companion ? (
        <div className="space-y-1 text-sm">
          <p className="font-medium">{companion.name}</p>
          <p className="text-muted-foreground">
            {t('sandbox.companionKind')}: {companion.kind}
          </p>
          {notesVisible && (
            <p className="text-muted-foreground">{companion.notes}</p>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-muted-foreground text-sm">
            {t('sandbox.companionEmpty')}
          </p>
          {!readOnly && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={beginCompanion}
              data-testid="sandbox-add-companion"
            >
              <Plus className="mr-1 h-4 w-4" />
              {t('sandbox.companionAdd')}
            </Button>
          )}
        </div>
      )}
    </SectionCard>
  );
}
