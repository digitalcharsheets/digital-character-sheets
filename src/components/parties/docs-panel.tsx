// src/components/parties/docs-panel.tsx
'use client';

import { useState } from 'react';

import { useTableResource } from '@/components/tables/data/use-table-resource';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { NarrativeMarkdown } from '@/components/ui/narrative-markdown';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import type { TranslationKey } from '@/lib/i18n';
import {
  PARTY_TOPICS,
  partyEventsPath,
  type PartyDocTag,
  type PartyMemberView,
  type PartyNoteView,
} from '@/lib/parties/shared';
import { saveManually } from '@/lib/storage/client';

import { DocDeleteDialog } from './doc-delete-dialog';
import { DocFormDialog, type DocFormValues } from './doc-form-dialog';
import { DocViewDialog } from './doc-view-dialog';
import { sendPartyDocumentSave } from './party-document-save';
import {
  DocActions,
  PartySectionHeader,
  PartySectionState,
} from './party-section';

/**
 * Каркасы мастерских заметок: кнопка создаёт документ с заголовком,
 * тегом и скелетом Markdown, чтобы подготовка начиналась не с пустого поля.
 */
const NOTE_TEMPLATES: readonly {
  key: string;
  label: TranslationKey;
  title: TranslationKey;
  body: TranslationKey;
  tag: PartyDocTag;
}[] = [
  {
    key: 'session',
    label: 'parties.templateSession',
    title: 'parties.templateSessionTitle',
    body: 'parties.templateSessionBody',
    tag: 'prep',
  },
  {
    key: 'npc',
    label: 'parties.templateNpc',
    title: 'parties.templateNpcTitle',
    body: 'parties.templateNpcBody',
    tag: 'npc',
  },
  {
    key: 'location',
    label: 'parties.templateLocation',
    title: 'parties.templateLocationTitle',
    body: 'parties.templateLocationBody',
    tag: 'location',
  },
  {
    key: 'secret',
    label: 'parties.templateSecret',
    title: 'parties.templateSecretTitle',
    body: 'parties.templateSecretBody',
    tag: 'secret',
  },
];

const TAG_LABELS: Record<PartyDocTag, string> = {
  prep: 'parties.tagPrep',
  npc: 'parties.tagNpc',
  location: 'parties.tagLocation',
  secret: 'parties.tagSecret',
  other: 'parties.tagOther',
};

export type DocsPanelVariant = 'notes' | 'shared';

/**
 * ─── LANDMARK: PARTY DOCS ─────────────────────────────────────────────────
 * Заметки мастера и общие раздатки — одна панель: список, создание, правка
 * по `If-Match` и удаление. Видимость у них разная (заметки игроку не
 * отдаются вовсе, у раздатки есть `visibility`), но форма и состояния
 * совпадают, поэтому копии не нужны.
 *
 * Заметки может править только GM; раздатки — GM, игрок читает. API всё
 * равно проверяет роль и права, панель лишь не показывает лишние кнопки.
 */
export function DocsPanel({
  partyId,
  canEdit,
  variant,
  members = [],
  isGm = false,
}: {
  partyId: string;
  canEdit: boolean;
  variant: DocsPanelVariant;
  /** Роль мастера: аудиторию раздатки видит только он, включая архивный стол. */
  isGm?: boolean;
  /**
   * Участники стола — варианты аудитории раздатки. У заметок мастера поле
   * аудитории не показывается, поэтому им список не нужен.
   */
  members?: PartyMemberView[];
}) {
  const { t, tUnsafe } = useTranslation();
  const { toast } = useToast();
  const isNotes = variant === 'notes';
  const docs = useTableResource<{ docs: PartyNoteView[] }>(
    `/api/parties/${partyId}/${variant}`,
    true,
    4_000,
    {
      streamUrl: partyEventsPath(partyId),
      topics: [isNotes ? PARTY_TOPICS.notes : PARTY_TOPICS.handouts],
    },
  );
  const [form, setForm] = useState<{ doc: PartyNoteView | null } | null>(null);
  const [viewing, setViewing] = useState<PartyNoteView | null>(null);
  const [deleting, setDeleting] = useState<PartyNoteView | null>(null);

  const save = async (values: DocFormValues): Promise<boolean> => {
    const editing = form?.doc ?? null;
    const payload = {
      title: values.title,
      body: values.body,
      ...(isNotes
        ? {}
        : {
            kind: 'handout' as const,
            visibility: values.visibility ?? editing?.visibility ?? 'all',
          }),
    };
    // Документ/раздатка — политика `manual`: только явное сохранение, без
    // таймеров; `If-Match` ставит общий контроллер из версии документа.
    const saved = await saveManually<typeof payload>({
      id: editing?.id ?? 'new',
      payload,
      rev: editing?.rev,
      adapter: {
        save: ({ id, data, ifMatch }) =>
          sendPartyDocumentSave({
            url: editing
              ? `/api/parties/${partyId}/${variant}/${id}`
              : `/api/parties/${partyId}/${variant}`,
            method: editing ? 'PUT' : 'POST',
            ...(editing ? { ifMatch } : {}),
            body: data,
          }),
      },
    });
    if (!saved) return false;
    docs.reload();
    return true;
  };

  const remove = async (doc: PartyNoteView) => {
    const response = await fetch(
      `/api/parties/${partyId}/${variant}/${doc.id}`,
      { method: 'DELETE' },
    ).catch(() => null);
    if (response?.ok) docs.reload();
    setDeleting(null);
  };

  const createFromTemplate = async (
    template: (typeof NOTE_TEMPLATES)[number],
  ) => {
    const response = await fetch(`/api/parties/${partyId}/notes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: t(template.title),
        body: t(template.body),
        tag: template.tag,
      }),
    }).catch(() => null);
    if (!response?.ok) {
      toast({ variant: 'destructive', title: t('common.saveFailed') });
      return;
    }
    docs.reload();
  };

  const items = [...(docs.data?.docs ?? [])].sort((left, right) =>
    right.updatedAt.localeCompare(left.updatedAt),
  );
  const hint = isNotes
    ? t('parties.notesEmptyDesc')
    : canEdit
      ? t('parties.handoutsEmptyDesc')
      : t('parties.handoutsEmptyPlayerDesc');
  const addLabel = isNotes ? t('parties.addNote') : t('parties.addHandout');
  const emptyTitle = isNotes
    ? t('parties.notesEmptyTitle')
    : t('parties.handoutsEmptyTitle');
  const panelTestId = isNotes ? 'notes-panel' : 'handouts-panel';
  const cardTestId = isNotes ? 'note-card' : 'handout-card';
  const emptyTestId = isNotes ? 'notes-empty' : 'handouts-empty';

  return (
    <div className="space-y-4" data-testid={panelTestId}>
      <PartySectionHeader
        hint={hint}
        addLabel={canEdit ? addLabel : undefined}
        onAdd={() => setForm({ doc: null })}
      />

      {isNotes && canEdit && (
        <div
          className="flex flex-wrap items-center gap-2"
          data-testid="note-templates"
        >
          <span className="text-muted-foreground text-xs">
            {t('parties.templatesHint')}
          </span>
          {NOTE_TEMPLATES.map((template) => (
            <Button
              key={template.key}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void createFromTemplate(template)}
              data-testid={`note-template-${template.key}`}
            >
              {t(template.label)}
            </Button>
          ))}
        </div>
      )}

      <PartySectionState
        loading={docs.loading}
        failed={docs.failed}
        onRetry={docs.reload}
        isEmpty={items.length === 0}
        emptyTitle={emptyTitle}
        emptyTestId={emptyTestId}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {items.map((doc) => (
            <Card key={doc.id} data-testid={cardTestId}>
              <CardContent className="flex h-full flex-col gap-2 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold">{doc.title}</h3>
                    {isNotes && doc.tag && (
                      <Badge variant="secondary">
                        {tUnsafe(TAG_LABELS[doc.tag])}
                      </Badge>
                    )}
                  </div>
                  {canEdit && (
                    <DocActions
                      onView={() => setViewing(doc)}
                      onEdit={() => setForm({ doc })}
                      onDelete={() => setDeleting(doc)}
                    />
                  )}
                </div>
                {doc.body && (
                  <div
                    className="text-muted-foreground"
                    data-testid={isNotes ? 'note-body' : 'handout-body'}
                  >
                    <NarrativeMarkdown value={doc.body} />
                  </div>
                )}
                {!isNotes && (
                  <div className="mt-auto pt-2">
                    <Badge variant="secondary">
                      {!isGm
                        ? t('parties.handoutAccess')
                        : doc.visibility === 'all' ||
                            doc.visibility === undefined
                          ? t('parties.visibilityAll')
                          : t('parties.visibilitySelectedCount', {
                              count: doc.visibility.length,
                            })}
                    </Badge>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </PartySectionState>

      {canEdit && form && (
        <DocFormDialog
          open
          onOpenChange={(open) => {
            if (!open) setForm(null);
          }}
          heading={addLabel}
          description={hint}
          submitLabel={t('common.save')}
          errorMessage={t('common.saveFailed')}
          initial={
            form.doc
              ? {
                  title: form.doc.title,
                  body: form.doc.body,
                  ...(form.doc.visibility === undefined
                    ? {}
                    : { visibility: form.doc.visibility }),
                }
              : undefined
          }
          audienceMembers={isNotes ? undefined : members}
          onSubmit={save}
        />
      )}

      <DocViewDialog
        doc={viewing}
        canEdit={canEdit}
        onEdit={() => {
          const doc = viewing;
          setViewing(null);
          if (doc) setForm({ doc });
        }}
        onClose={() => setViewing(null)}
      />
      {canEdit && (
        <DocDeleteDialog
          open={deleting !== null}
          onOpenChange={(open) => !open && setDeleting(null)}
          onConfirm={() => deleting && void remove(deleting)}
        />
      )}
    </div>
  );
}
