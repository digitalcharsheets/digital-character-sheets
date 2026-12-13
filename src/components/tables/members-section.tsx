'use client';

import { MembersPanel } from '@/components/parties/members-panel';
import { TabsContent } from '@/components/ui/tabs';
import type { PartyMemberView, PartyView } from '@/lib/parties/shared';

/**
 * ─── LANDMARK: TABLE MEMBERS SECTION ────────────────────────────────────
 * Вкладка участников. Права на управление составом остаются у мастера и на
 * архивном столе; покинуть стол игрок может тоже. После удаления участника
 * страница перечитывает карточку и ростер — гранты могли измениться.
 */
export function MembersSection({
  party,
  members,
  canEdit,
  isGm,
  onPartyUpdated,
  onMembersChanged,
}: {
  party: PartyView;
  members: PartyMemberView[];
  canEdit: boolean;
  isGm: boolean;
  onPartyUpdated: (party: PartyView) => void;
  onMembersChanged: () => void;
}) {
  return (
    <TabsContent value="members">
      <MembersPanel
        party={party}
        members={members}
        canEdit={canEdit}
        canManageMembers={isGm}
        canLeave={!isGm}
        onPartyUpdated={onPartyUpdated}
        onMembersChanged={onMembersChanged}
      />
    </TabsContent>
  );
}
