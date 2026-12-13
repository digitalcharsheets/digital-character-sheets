'use client';

import { CharacterAccessDialog } from '@/components/parties/character-access-dialog';
import { EditTableDialog } from '@/components/parties/edit-table-dialog';
import { InviteDialog } from '@/components/parties/invite-dialog';
import type {
  PartyGrantView,
  PartyMemberView,
  PartyView,
} from '@/lib/parties/shared';

/**
 * ─── LANDMARK: TABLE DIALOGS ────────────────────────────────────────────
 * Диалоги стола: правка карточки, приглашение и доступ к листам. Они не
 * создают DOM, пока закрыты, поэтому живут отдельным блоком и не засоряют
 * композицию вкладок. После сохранения доступа страница перечитывает
 * карточку и ростер — иначе снятая карточка висела бы до следующего тика.
 */
export function TableDialogs({
  party,
  members,
  grants,
  canEdit,
  canAttach,
  editOpen,
  onEditOpenChange,
  inviteOpen,
  onInviteOpenChange,
  npcsOpen,
  onNpcsOpenChange,
  grantsOpen,
  onGrantsOpenChange,
  onPartyUpdated,
  onReload,
}: {
  party: PartyView;
  members: PartyMemberView[];
  grants: PartyGrantView[];
  canEdit: boolean;
  canAttach: boolean;
  editOpen: boolean;
  onEditOpenChange: (open: boolean) => void;
  inviteOpen: boolean;
  onInviteOpenChange: (open: boolean) => void;
  npcsOpen: boolean;
  onNpcsOpenChange: (open: boolean) => void;
  grantsOpen: boolean;
  onGrantsOpenChange: (open: boolean) => void;
  onPartyUpdated: (party: PartyView) => void;
  onReload: () => void;
}) {
  return (
    <>
      {canEdit && editOpen && (
        <EditTableDialog
          party={party}
          open
          onOpenChange={onEditOpenChange}
          onSaved={onPartyUpdated}
        />
      )}

      {canEdit && (
        <InviteDialog
          party={party}
          members={members}
          open={inviteOpen}
          onOpenChange={onInviteOpenChange}
          onSettingsChanged={onPartyUpdated}
        />
      )}

      {canEdit && npcsOpen && (
        <CharacterAccessDialog
          audience="gm"
          party={party}
          grants={grants}
          defaults={party.settings.defaultGrant}
          members={members}
          open
          onOpenChange={onNpcsOpenChange}
          onSaved={onReload}
        />
      )}

      {canAttach && grantsOpen && (
        <CharacterAccessDialog
          audience="player"
          party={party}
          grants={grants}
          defaults={party.settings.defaultGrant}
          members={members}
          open
          onOpenChange={onGrantsOpenChange}
          onSaved={onReload}
        />
      )}
    </>
  );
}
