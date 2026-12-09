// src/components/parties/members-panel.tsx
'use client';

import { useState } from 'react';

import { UserPlus } from 'lucide-react';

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
} from '@/lib/parties/types';
import type { SharePermissionKey } from '@/lib/share-permissions';

import { InviteDialog } from './invite-dialog';

const PERMISSIONS: { key: SharePermissionKey; label: TranslationKey }[] = [
  { key: 'notes', label: 'share.permissionNotes' },
  { key: 'sheetNotes', label: 'share.permissionSheetNotes' },
  { key: 'backstory', label: 'share.permissionBackstory' },
  { key: 'quests', label: 'share.permissionQuests' },
];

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
  onPartyUpdated,
}: {
  party: PartyView;
  members: PartyMemberView[];
  canEdit: boolean;
  onPartyUpdated: (party: PartyView) => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [playersSeeRoster, setPlayersSeeRoster] = useState(
    party.settings.playersSeeRoster,
  );
  const [mode, setMode] = useState<PartyGrantMode>(
    party.settings.defaultGrant.mode,
  );
  const [permissions, setPermissions] = useState(
    party.settings.defaultGrant.permissions,
  );
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const togglePermission = (key: SharePermissionKey, value: boolean) => {
    setPermissions((current) => ({ ...current, [key]: value }));
  };

  const save = async () => {
    setBusy(true);
    setFailed(false);
    const settings: PartySettings = {
      playersSeeRoster,
      defaultGrant: { mode, permissions },
    };
    try {
      const response = await fetch(`/api/parties/${party.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ settings }),
      });
      if (!response.ok) throw new Error(`settings_${response.status}`);
      const body = (await response.json()) as { party: PartyView };
      onPartyUpdated(body.party);
      toast({ title: t('parties.accessSaved') });
    } catch {
      setFailed(true);
      toast({
        title: t('common.error'),
        description: t('parties.accessFailed'),
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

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
              {members.map((member) => (
                <li
                  key={member.id}
                  className="flex flex-wrap items-center gap-2 py-2 first:pt-0 last:pb-0"
                >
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
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t('parties.accessTitle')}
            </CardTitle>
            <p className="text-muted-foreground text-sm">
              {t('parties.accessHint')}
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-start gap-3">
              <Switch
                id="players-see-roster"
                checked={playersSeeRoster}
                disabled={busy || Boolean(party.archivedAt)}
                onCheckedChange={setPlayersSeeRoster}
              />
              <div>
                <Label htmlFor="players-see-roster">
                  {t('parties.playersSeeRoster')}
                </Label>
                <p className="text-muted-foreground text-xs">
                  {t('parties.playersSeeRosterHint')}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium">
                {t('parties.defaultAccess')}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <ChoiceTile
                  title={t('parties.accessModeSheet')}
                  description={t('tables.accessSheet')}
                  selected={mode === 'sheet'}
                  disabled={busy || Boolean(party.archivedAt)}
                  testId="access-mode-sheet"
                  onClick={() => setMode('sheet')}
                />
                <ChoiceTile
                  title={t('parties.accessModeSummary')}
                  description={t('tables.accessSummary')}
                  selected={mode === 'summary'}
                  disabled={busy || Boolean(party.archivedAt)}
                  testId="access-mode-summary"
                  onClick={() => setMode('summary')}
                />
              </div>
            </div>

            <fieldset
              className="space-y-2"
              disabled={mode !== 'sheet' || busy || Boolean(party.archivedAt)}
            >
              <legend className="text-sm font-medium">
                {t('share.permissionsTitle')}
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {PERMISSIONS.map((item) => (
                  <div key={item.key} className="flex items-center gap-2">
                    <Checkbox
                      id={`permission-${item.key}`}
                      checked={permissions[item.key]}
                      disabled={
                        mode !== 'sheet' || busy || Boolean(party.archivedAt)
                      }
                      onCheckedChange={(value) =>
                        togglePermission(item.key, value === true)
                      }
                    />
                    <Label htmlFor={`permission-${item.key}`}>
                      {t(item.label)}
                    </Label>
                  </div>
                ))}
              </div>
            </fieldset>

            {failed && (
              <p className="text-destructive-soft-foreground text-sm">
                {t('parties.accessFailed')}
              </p>
            )}

            <Button
              onClick={() => void save()}
              disabled={busy || Boolean(party.archivedAt)}
              data-testid="access-save"
            >
              {t('common.save')}
            </Button>
          </CardContent>
        </Card>
      )}

      {canEdit && (
        <InviteDialog
          party={party}
          open={inviteOpen}
          onOpenChange={setInviteOpen}
        />
      )}
    </div>
  );
}
