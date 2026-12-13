'use client';

import { JournalPanel } from '@/components/parties/journal-panel';
import { TabsContent } from '@/components/ui/tabs';
import type { PartyMemberView } from '@/lib/parties/shared';

/**
 * ─── LANDMARK: TABLE JOURNAL SECTION ────────────────────────────────────
 * Вкладка журнала. Ресурс сессий живёт в самой панели: странице из журнала
 * нужна только дата последней сессии, а она уже пришла в карточке стола.
 * `onSaved` перечитывает карточку, чтобы шапка и обзор увидели новую дату.
 */
export function JournalSection({
  partyId,
  canEdit,
  members,
  openNew,
  onNewClosed,
  onSaved,
}: {
  partyId: string;
  canEdit: boolean;
  members: PartyMemberView[];
  openNew: boolean;
  onNewClosed: () => void;
  onSaved: () => void;
}) {
  return (
    <TabsContent value="journal">
      <JournalPanel
        partyId={partyId}
        canEdit={canEdit}
        members={members}
        openNew={openNew}
        onNewClosed={onNewClosed}
        onSaved={onSaved}
      />
    </TabsContent>
  );
}
