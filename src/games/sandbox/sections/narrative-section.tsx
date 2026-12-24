'use client';

import * as React from 'react';

import { FileText, Plus } from 'lucide-react';

import { AddButton } from '@/components/ui/add-button';
import { Button } from '@/components/ui/button';
import {
  NarrativeSheet,
  useCharacterContext,
  useSectionDraft,
  useTranslation,
} from '@/games/plugin-host';
import type { NoteTab } from '@/games/shared/types';

import { SectionCard, type SandboxSectionProps } from '../kit';
import { addNoteTab, updateNoteTab } from '../narrative';

/**
 * ─── PATTERN: NOTE TABS + NARRATIVE SHEET (P07) ───────────────────────────
 * Заметки открываются в правом Sheet с markdown и умным режимом: пустая
 * заметка сразу в правке, непустая — в просмотре. Первая вкладка остаётся
 * полем `notes` (его видят экспорт и гостевая ссылка), остальные лежат в
 * `noteTabs`, поэтому формат старых листов не меняется.
 *
 * Список вкладок — черновик секции: новая вкладка в просмотре включает
 * правку и уходит в черновик, а содержимое сохраняет сам Sheet по
 * «Сохранить» (модальный редактор со своими Save/Cancel).
 */
const EMPTY_TABS: NoteTab[] = [];

export function NarrativeSection({ character }: SandboxSectionProps) {
  const { updateCharacter, editMode, setEditMode, readOnly } =
    useCharacterContext();
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = React.useState<string | null>(null);
  const source = character.noteTabs ?? EMPTY_TABS;
  const {
    draft: noteTabs,
    setDraft,
    flush,
  } = useSectionDraft({
    source,
    syncKey: character.id,
    save: (value) => {
      if (value === source) return;
      updateCharacter(character.id, { noteTabs: value });
    },
  });

  const tabs = [
    { id: 'notes', title: t('sandbox.notes'), body: character.notes },
    ...(editMode ? noteTabs : source).map((tab) => ({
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
    // Sheet подтвердил сохранение сам: отправляем вкладку сразу, не ожидая
    // паузы автосохранения.
    const current = editMode ? noteTabs : source;
    setDraft(updateNoteTab(current, activeTab, { body: next }));
    flush();
  };

  const addTab = () => {
    if (!editMode) setEditMode(true);
    const current = editMode ? noteTabs : source;
    setDraft(
      addNoteTab(current, t('sandbox.noteTabTitle', { n: current.length + 2 })),
    );
  };

  return (
    <SectionCard title={t('sandbox.notes')} testId="sandbox-narrative">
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
              data-readonly-allow=""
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

      {!readOnly && (
        <AddButton
          editing={editMode}
          size="sm"
          onClick={addTab}
          data-testid="sandbox-add-note-tab"
        >
          <Plus className="mr-1 h-4 w-4" />
          {t('sandbox.addNoteTab')}
        </AddButton>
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
}
