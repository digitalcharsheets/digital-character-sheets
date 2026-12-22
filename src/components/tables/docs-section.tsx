'use client';

import { DocsPanel } from '@/components/parties/docs-panel';
import { TabsContent } from '@/components/ui/tabs';
import type { PartyMemberView } from '@/lib/parties/shared';

/**
 * ─── LANDMARK: TABLE DOCS SECTIONS ───────────────────────────────────────
 * Заметки мастера и общие раздатки — две вкладки одной панели. Раздельные
 * секции нужны потому, что заметки видит только GM, а раздатки ещё и игрок;
 * данные каждая вкладка грузит своим ресурсом внутри `DocsPanel`.
 */
export function NotesSection({
  partyId,
  canEdit,
  isGm,
}: {
  partyId: string;
  canEdit: boolean;
  isGm: boolean;
}) {
  return (
    <TabsContent value="notes">
      <DocsPanel
        partyId={partyId}
        canEdit={canEdit}
        variant="notes"
        isGm={isGm}
      />
    </TabsContent>
  );
}

export function HandoutsSection({
  partyId,
  canEdit,
  members,
  isGm,
}: {
  partyId: string;
  canEdit: boolean;
  members: PartyMemberView[];
  isGm: boolean;
}) {
  return (
    <TabsContent value="handouts">
      <DocsPanel
        partyId={partyId}
        canEdit={canEdit}
        variant="shared"
        members={members}
        isGm={isGm}
      />
    </TabsContent>
  );
}
