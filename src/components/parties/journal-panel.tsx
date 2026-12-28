// src/components/parties/journal-panel.tsx
'use client';

import { useState, type FormEvent } from 'react';

import { Plus } from 'lucide-react';

import { useTableResource } from '@/components/tables/data/use-table-resource';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/context/language-context';
import {
  PARTY_TOPICS,
  partyEventsPath,
  type PartyMemberView,
  type PartySessionView,
} from '@/lib/parties/shared';
import { saveManually } from '@/lib/storage/client';

import { DocDeleteDialog } from './doc-delete-dialog';
import { formatSessionDate } from './format';
import { sendPartyDocumentSave } from './party-document-save';
import {
  DocActions,
  PartySectionHeader,
  PartySectionState,
} from './party-section';

interface SessionResponse {
  sessions: PartySessionView[];
}

/**
 * ─── LANDMARK: SESSION JOURNAL ────────────────────────────────────────────
 * Журнал сессий: дата, итоги, награды и (только мастеру) заметки. Игрок
 * получает тот же список без ключа `gmNotes`; сервер собирает player payload
 * allowlist-ом, поэтому UI не прячет секрет, а просто его не получает.
 *
 * Состав (`attendance`) фиксируется при создании — все текущие участники;
 * при правке поле не отправляется, чтобы список не зависел от порядка
 * загрузки стола.
 */
export function JournalPanel({
  partyId,
  canEdit,
  members,
  openNew = false,
  onNewClosed,
  onSaved,
}: {
  partyId: string;
  canEdit: boolean;
  members: PartyMemberView[];
  /**
   * Запрос «открыть новую сессию» из шапки или deep link `?session=new`.
   * Форма открывается без клика по вкладке; родитель сбрасывает флаг, когда
   * её закрыли, чтобы F5 не открывал форму снова.
   */
  openNew?: boolean;
  onNewClosed?: () => void;
  /** После сохранения/удаления: родителю нужно обновить `lastSessionAt`. */
  onSaved?: () => void;
}) {
  const { t, language } = useTranslation();
  const journal = useTableResource<SessionResponse>(
    `/api/parties/${partyId}/journal`,
    true,
    4_000,
    {
      streamUrl: partyEventsPath(partyId),
      topics: [PARTY_TOPICS.journal],
    },
  );
  const [form, setForm] = useState<{ session: PartySessionView | null } | null>(
    null,
  );
  const [deleting, setDeleting] = useState<PartySessionView | null>(null);

  const memberNames = new Map(
    members.map((member) => [member.id, member.displayName]),
  );

  const save = async (values: SessionValues): Promise<boolean> => {
    const editing = form?.session ?? null;
    const payload = {
      title: values.title,
      date: values.date,
      recap: values.recap,
      ...(values.gmNotes !== undefined ? { gmNotes: values.gmNotes } : {}),
      ...(values.xp !== undefined ? { xp: values.xp } : {}),
      ...(values.loot !== undefined ? { loot: values.loot } : {}),
      ...(editing ? {} : { attendance: members.map((member) => member.id) }),
    };
    // Сессия журнала — политика `manual`: явное сохранение с `If-Match`
    // из версии записи, никаких автосейвов.
    const saved = await saveManually<typeof payload>({
      id: editing?.id ?? 'new',
      payload,
      rev: editing?.rev,
      adapter: {
        save: ({ id, data, ifMatch }) =>
          sendPartyDocumentSave({
            url: editing
              ? `/api/parties/${partyId}/journal/${id}`
              : `/api/parties/${partyId}/journal`,
            method: editing ? 'PUT' : 'POST',
            ...(editing ? { ifMatch } : {}),
            body: data,
          }),
      },
    });
    if (!saved) return false;
    journal.reload();
    onSaved?.();
    return true;
  };

  const remove = async (session: PartySessionView) => {
    const response = await fetch(
      `/api/parties/${partyId}/journal/${session.id}`,
      { method: 'DELETE' },
    ).catch(() => null);
    if (response?.ok) {
      journal.reload();
      onSaved?.();
    }
    setDeleting(null);
  };

  const items = [...(journal.data?.sessions ?? [])].sort((left, right) =>
    right.date.localeCompare(left.date),
  );

  // Форма приходит либо от кнопки «Добавить сессию», либо от запроса из шапки.
  // Выведенное значение вместо setState в эффекте: открытие по deep link — это
  // часть первого рендера, а не синхронизация с внешним состоянием.
  const activeForm = form ?? (openNew && canEdit ? { session: null } : null);

  return (
    <div className="space-y-4" data-testid="journal-panel">
      <PartySectionHeader
        hint={
          canEdit
            ? t('parties.journalEmptyDesc')
            : t('parties.journalEmptyPlayerDesc')
        }
        addLabel={canEdit ? t('parties.addSession') : undefined}
        onAdd={() => setForm({ session: null })}
      />

      <PartySectionState
        loading={journal.loading}
        failed={journal.failed}
        onRetry={journal.reload}
        isEmpty={items.length === 0}
        emptyTitle={t('parties.journalEmptyTitle')}
        emptyTestId="journal-empty"
      >
        <div className="space-y-3">
          {items.map((session) => (
            <Card key={session.id} data-testid="session-card">
              <CardContent className="space-y-2 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold">{session.title}</h3>
                    <p className="text-muted-foreground text-xs">
                      {formatSessionDate(session.date, language)}
                    </p>
                  </div>
                  {canEdit && (
                    <DocActions
                      onEdit={() => setForm({ session })}
                      onDelete={() => setDeleting(session)}
                    />
                  )}
                </div>

                {session.recap && (
                  <p className="text-muted-foreground text-sm whitespace-pre-wrap">
                    {session.recap}
                  </p>
                )}
                {session.gmNotes && (
                  <div className="bg-warning-soft/60 rounded-md p-2">
                    <p className="text-warning-soft-foreground text-xs font-semibold">
                      {t('parties.sessionGmNotes')}
                    </p>
                    <p className="text-sm whitespace-pre-wrap">
                      {session.gmNotes}
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {typeof session.xp === 'number' && (
                    <Badge variant="secondary">
                      {t('parties.sessionXp')}: {session.xp}
                    </Badge>
                  )}
                  {session.loot && (
                    <Badge variant="secondary">
                      {t('parties.sessionLoot')}: {session.loot}
                    </Badge>
                  )}
                  {session.attendance.length > 0 && (
                    <span className="text-muted-foreground text-xs">
                      {t('parties.sessionAttendance')}:{' '}
                      {session.attendance
                        .map((id) => memberNames.get(id) ?? id)
                        .join(', ')}
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </PartySectionState>

      {canEdit && activeForm && (
        <SessionFormDialog
          open
          onOpenChange={(open) => {
            if (open) return;
            setForm(null);
            if (openNew) onNewClosed?.();
          }}
          initial={activeForm.session}
          onSubmit={save}
        />
      )}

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

interface SessionValues {
  title: string;
  date: string;
  recap: string;
  gmNotes?: string;
  xp?: number;
  loot?: string;
}

function SessionFormDialog({
  open,
  onOpenChange,
  initial,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: PartySessionView | null;
  onSubmit: (values: SessionValues) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(initial?.title ?? '');
  const [date, setDate] = useState(
    initial?.date ?? new Date().toISOString().slice(0, 10),
  );
  const [recap, setRecap] = useState(initial?.recap ?? '');
  const [gmNotes, setGmNotes] = useState(initial?.gmNotes ?? '');
  const [xp, setXp] = useState(
    typeof initial?.xp === 'number' ? String(initial.xp) : '',
  );
  const [loot, setLoot] = useState(initial?.loot ?? '');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!title.trim() || !date || busy) return;
    setBusy(true);
    setFailed(false);
    const parsedXp = xp.trim() === '' ? undefined : Number(xp);
    const saved = await onSubmit({
      title: title.trim(),
      date,
      recap,
      ...(gmNotes.trim() ? { gmNotes } : {}),
      ...(parsedXp !== undefined && Number.isFinite(parsedXp)
        ? { xp: parsedXp }
        : {}),
      ...(loot.trim() ? { loot } : {}),
    });
    setBusy(false);
    if (saved) onOpenChange(false);
    else setFailed(true);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {initial ? t('common.edit') : t('parties.addSession')}
          </DialogTitle>
          <DialogDescription>{t('parties.journalEmptyDesc')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="session-title">{t('parties.docTitle')}</Label>
            <Input
              id="session-title"
              data-testid="session-title-input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={120}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="session-date">{t('parties.sessionDate')}</Label>
            <Input
              id="session-date"
              data-testid="session-date-input"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="session-recap">{t('parties.sessionRecap')}</Label>
            <Textarea
              id="session-recap"
              data-testid="session-recap-input"
              value={recap}
              onChange={(event) => setRecap(event.target.value)}
              rows={4}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="session-gm-notes">
              {t('parties.sessionGmNotes')}
            </Label>
            <Textarea
              id="session-gm-notes"
              data-testid="session-gm-notes-input"
              value={gmNotes}
              onChange={(event) => setGmNotes(event.target.value)}
              rows={3}
            />
            <p className="text-muted-foreground text-xs">
              {t('parties.sessionGmNotesHint')}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="session-xp">{t('parties.sessionXp')}</Label>
              <Input
                id="session-xp"
                inputMode="numeric"
                value={xp}
                onChange={(event) => setXp(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="session-loot">{t('parties.sessionLoot')}</Label>
              <Input
                id="session-loot"
                value={loot}
                onChange={(event) => setLoot(event.target.value)}
              />
            </div>
          </div>

          {failed && (
            <Alert variant="destructive">
              <AlertDescription>{t('common.saveFailed')}</AlertDescription>
            </Alert>
          )}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={!title.trim() || !date || busy}
              data-testid="session-submit"
            >
              {busy ? t('tables.creating') : t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
