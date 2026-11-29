'use client';

import * as React from 'react';

import { FileText, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  NarrativeSheet,
  useCharacterContext,
  useTranslation,
} from '@/games/plugin-host';

import { addNoteTab, updateNoteTab } from '../narrative';
import {
  SectionCard,
  type SandboxSectionProps,
  type SectionHandle,
} from '../ui-helpers';

/**
 * ─── PATTERN: NOTE TABS + NARRATIVE SHEET (P07) ───────────────────────────
 * Заметки открываются в правом Sheet с markdown и умным режимом: пустая
 * заметка сразу в правке, непустая — в просмотре. Первая вкладка остаётся
 * полем `notes` (его видят экспорт и гостевая ссылка), остальные лежат в
 * `noteTabs`, поэтому формат старых листов не меняется.
 *
 * Вкладка — данные листа: добавление сразу пишет `noteTabs`, а содержимое
 * сохраняет сам Sheet по «Сохранить». `saveAll` секции пуст: открытый Sheet
 * — это отдельный диалог, а не черновик секции.
 */
export const NarrativeSection = React.forwardRef<
  SectionHandle,
  SandboxSectionProps
>(function NarrativeSection({ character, showEditButtons }, ref) {
  const { updateCharacter } = useCharacterContext();
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = React.useState<string | null>(null);

  React.useImperativeHandle(ref, () => ({ saveAll: () => {} }));

  const tabs = [
    { id: 'notes', title: t('sandbox.notes'), body: character.notes },
    ...(character.noteTabs ?? []).map((tab) => ({
      id: tab.id,
      title: tab.title,
      body: tab.body,
    })),
  ];
  const active = tabs.find((tab) => tab.id === activeTab);

  const saveNote = (next: string) => {
    if (activeTab === null) return;
    if (activeTab === 'notes') {
      updateCharacter(character.id, { notes: next });
      return;
    }
    updateCharacter(character.id, {
      noteTabs: updateNoteTab(character.noteTabs, activeTab, { body: next }),
    });
  };

  const addTab = () => {
    const next = addNoteTab(
      character.noteTabs,
      t('sandbox.noteTabTitle', {
        n: (character.noteTabs?.length ?? 0) + 2,
      }),
    );
    updateCharacter(character.id, { noteTabs: next });
  };

  return (
    <SectionCard
      title={t('sandbox.notes')}
      editing={false}
      onEdit={() => {}}
      onSave={() => {}}
      showEditButtons={false}
      testId="sandbox-narrative"
    >
      <ul className="space-y-1">
        {tabs.map((tab) => (
          <li key={tab.id}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-auto w-full justify-start gap-2 py-2 text-left"
              onClick={() => setActiveTab(tab.id)}
              data-testid={`sandbox-note-tab-${tab.id}`}
            >
              <FileText className="h-4 w-4 shrink-0" />
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium">{tab.title}</span>
                <span className="text-muted-foreground truncate text-xs">
                  {tab.body.trim() || t('sandbox.noteEmpty')}
                </span>
              </span>
            </Button>
          </li>
        ))}
      </ul>

      {showEditButtons && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={addTab}
          data-testid="sandbox-add-note-tab"
        >
          <Plus className="mr-1 h-4 w-4" />
          {t('sandbox.addNoteTab')}
        </Button>
      )}

      {active && (
        <NarrativeSheet
          open={activeTab !== null}
          onOpenChange={(open) => {
            if (!open) setActiveTab(null);
          }}
          title={active.title}
          description={t('sandbox.notesDescription')}
          value={active.body}
          onSave={saveNote}
        />
      )}
    </SectionCard>
  );
});
