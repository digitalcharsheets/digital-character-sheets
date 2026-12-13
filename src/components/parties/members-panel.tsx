// src/components/parties/members-panel.tsx
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { UserPlus } from 'lucide-react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { ChoiceTile } from '@/components/ui/choice-tile';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import type { TranslationKey } from '@/lib/i18n';
import type {
  PartyGrantMode,
  PartyMemberView,
  PartySettings,
  PartyView,
} from '@/lib/parties/shared';
import { tablesPath } from '@/lib/routes';
import type { SharePermissionKey } from '@/lib/share-permissions';

import { formatSessionDate } from './format';
import { InviteDialog } from './invite-dialog';

/**
 * ─── LANDMARK: MEMBERS & ACCESS ───────────────────────────────────────────
 * Состав стола и настройки доступа по умолчанию. Состав видят все (если
 * мастер не закрыл его); менять настройки может только мастер.
 *
 * «Доступ по умолчанию» — это то, что получит игрок, привязав лист: полный
 * лист с разрешёнными разделами или только сводка. Настройка не расширяет
 * уже выданные гранты — она применяется к новым.
 */
export function MembersPanel({
  party,
  members,
  canEdit,
  canManageMembers = false,
  canLeave = false,
  onPartyUpdated,
  onMembersChanged,
}: {
  party: PartyView;
  members: PartyMemberView[];
  /** Мастер в активном столе: настройки и приглашение. */
  canEdit: boolean;
  /** Мастер может убрать игрока; доступно и на архивном столе. */
  canManageMembers?: boolean;
  /** Игрок может покинуть стол; доступно и на архивном столе. */
  canLeave?: boolean;
  onPartyUpdated: (party: PartyView) => void;
  /** После удаления участника: странице нужно перечитать состав и гранты. */
  onMembersChanged?: () => void;
}) {
  const { t, language } = useTranslation();
  const { toast } = useToast();
  const router = useRouter();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [action, setAction] = useState<
    { kind: 'leave' } | { kind: 'remove'; member: PartyMemberView } | null
  >(null);
  const [actionBusy, setActionBusy] = useState(false);
  const performAction = async () => {
    if (!action || actionBusy) return;
    setActionBusy(true);
    const url =
      action.kind === 'leave'
        ? `/api/parties/${party.id}/leave`
        : `/api/parties/${party.id}/members/${encodeURIComponent(action.member.id)}`;
    const response = await fetch(url, {
      method: action.kind === 'leave' ? 'POST' : 'DELETE',
    }).catch(() => null);
    setActionBusy(false);
    if (!response?.ok) {
      toast({
        title: t('common.error'),
        description: t('parties.memberActionFailed'),
        variant: 'destructive',
      });
      return;
    }
    toast({
      title:
        action.kind === 'leave'
          ? t('parties.leaveSuccess')
          : t('parties.removeMemberSuccess'),
    });
    const leaving = action.kind === 'leave';
    setAction(null);
    if (leaving) router.push(tablesPath());
    else onMembersChanged?.();
  };

  // GM первым, игроки — по дате вступления: состав не прыгает при обновлении.
  const orderedMembers = [...members].sort((left, right) => {
    if (left.role !== right.role) return left.role === 'gm' ? -1 : 1;
    return left.joinedAt.localeCompare(right.joinedAt);
  });

  return (
    <div className="space-y-4" data-testid="members-panel">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">
            {t('parties.membersTitle')}
          </CardTitle>
          {canEdit && !party.archivedAt && (
            <Button size="sm" onClick={() => setInviteOpen(true)}>
              <UserPlus aria-hidden className="mr-2 h-4 w-4" />
              {t('tables.inviteTitle')}
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {members.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {t('parties.membersEmpty')}
            </p>
          ) : (
            <ul className="divide-border divide-y">
              {orderedMembers.map((member) => (
                <li
                  key={member.id}
                  className="flex flex-wrap items-center gap-3 py-2.5 first:pt-0 last:pb-0"
                  data-testid="member-row"
                >
                  <Avatar
                    seed={member.displayName}
                    name={member.displayName}
                    color={member.color}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-medium">
                        {member.displayName}
                      </span>
                      <Badge
                        variant={member.role === 'gm' ? 'default' : 'secondary'}
                      >
                        {member.role === 'gm'
                          ? t('parties.roleGm')
                          : t('parties.rolePlayer')}
                      </Badge>
                      {member.self && (
                        <Badge variant="outline">{t('parties.you')}</Badge>
                      )}
                    </div>
                    <p className="text-muted-foreground text-xs">
                      {t('parties.joinedOn', {
                        date: formatSessionDate(
                          member.joinedAt.slice(0, 10),
                          language,
                        ),
                      })}
                    </p>
                  </div>
                  {member.self && canLeave && (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => setAction({ kind: 'leave' })}
                      data-testid="member-leave"
                    >
                      {t('parties.leaveTable')}
                    </Button>
                  )}
                  {canManageMembers && !member.self && member.role !== 'gm' && (
                    <Button
                      size="xs"
                      variant="ghost"
                      className="text-destructive-soft-foreground"
                      onClick={() => setAction({ kind: 'remove', member })}
                      data-testid="member-remove"
                    >
                      {t('parties.removeMember')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <AlertDialog
        open={action !== null}
        onOpenChange={(open) => !open && !actionBusy && setAction(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {action?.kind === 'leave'
                ? t('parties.leaveTitle')
                : t('parties.removeMemberTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {action?.kind === 'leave'
                ? t('parties.leaveDesc')
                : t('parties.removeMemberDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={actionBusy}>
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={actionBusy}
              onClick={(event) => {
                event.preventDefault();
                void performAction();
              }}
              data-testid="member-action-confirm"
            >
              {action?.kind === 'leave'
                ? t('parties.leaveTable')
                : t('parties.removeMember')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {canEdit && (
        <InviteDialog
          party={party}
          members={members}
          open={inviteOpen}
          onOpenChange={setInviteOpen}
          onSettingsChanged={onPartyUpdated}
        />
      )}
    </div>
  );
}
