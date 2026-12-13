// src/components/parties/settings-panel.tsx
'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import type { PartySettings, PartyView } from '@/lib/parties/shared';

import {
  GrantAccessFields,
  type GrantAccessValue,
} from './grant-access-fields';

/**
 * ─── LANDMARK: TABLE SETTINGS ─────────────────────────────────────────────
 * Настройки стола в одной GM-вкладке: видимость состава, чужих персонажей,
 * раздаток и журнала плюс доступ по умолчанию для новых грантов. Раньше
 * `playersSeeRoster` и `defaultGrant` жили в «Участниках», а видимости
 * раздаток/журнала не было вовсе.
 *
 * Заметки мастера не настраиваются: игрок не получает их никогда. Архивный
 * стол настройки сохраняет, но менять их нельзя — read-only до восстановления.
 * Сервер проверяет те же флаги: скрытие вкладки в UI не заменяет 403.
 */
export function SettingsPanel({
  party,
  canEdit,
  onPartyUpdated,
}: {
  party: PartyView;
  /** GM. На архивном столе панель только для чтения. */
  canEdit: boolean;
  onPartyUpdated: (party: PartyView) => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [values, setValues] = useState({
    playersSeeRoster: party.settings.playersSeeRoster,
    playersSeeOtherCharacters: party.settings.playersSeeOtherCharacters,
    playersSeeHandouts: party.settings.playersSeeHandouts,
    playersSeeJournal: party.settings.playersSeeJournal,
  });
  const [access, setAccess] = useState<GrantAccessValue>({
    mode: party.settings.defaultGrant.mode,
    permissions: { ...party.settings.defaultGrant.permissions },
  });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const readOnly = !canEdit || Boolean(party.archivedAt);

  const toggles = [
    {
      key: 'playersSeeRoster',
      label: t('parties.playersSeeRoster'),
      hint: t('parties.playersSeeRosterHint'),
    },
    {
      key: 'playersSeeOtherCharacters',
      label: t('parties.playersSeeOtherCharacters'),
      hint: t('parties.playersSeeOtherCharactersHint'),
    },
    {
      key: 'playersSeeHandouts',
      label: t('parties.playersSeeHandouts'),
      hint: t('parties.playersSeeHandoutsHint'),
    },
    {
      key: 'playersSeeJournal',
      label: t('parties.playersSeeJournal'),
      hint: t('parties.playersSeeJournalHint'),
    },
  ] as const;

  const save = async () => {
    if (busy || readOnly) return;
    setBusy(true);
    setFailed(false);
    const settings: PartySettings = {
      ...values,
      defaultGrant: access,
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
      toast({ title: t('parties.settingsSaved') });
    } catch {
      setFailed(true);
      toast({
        title: t('common.error'),
        description: t('parties.settingsFailed'),
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="settings-panel">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t('parties.settingsTitle')}
          </CardTitle>
          <p className="text-muted-foreground text-sm">
            {t('parties.settingsHint')}
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {toggles.map((item) => (
            <div key={item.key} className="flex items-start gap-3">
              <Switch
                id={`settings-${item.key}`}
                checked={values[item.key]}
                disabled={busy || readOnly}
                onCheckedChange={(next) =>
                  setValues((current) => ({ ...current, [item.key]: next }))
                }
                data-testid={`settings-${item.key}`}
              />
              <div>
                <Label htmlFor={`settings-${item.key}`}>{item.label}</Label>
                <p className="text-muted-foreground text-xs">{item.hint}</p>
              </div>
            </div>
          ))}

          <div className="space-y-2">
            <p className="text-sm font-medium">{t('parties.defaultAccess')}</p>
            <GrantAccessFields
              testIdPrefix="settings"
              suffix="grant"
              value={access}
              onChange={setAccess}
              disabled={busy || readOnly}
            />
          </div>

          {party.archivedAt && (
            <p className="text-muted-foreground text-sm">
              {t('parties.archivedSettingsHint')}
            </p>
          )}

          {failed && (
            <p
              className="text-destructive-soft-foreground text-sm"
              role="alert"
            >
              {t('parties.settingsFailed')}
            </p>
          )}

          <Button
            onClick={() => void save()}
            disabled={busy || readOnly}
            data-testid="settings-save"
          >
            {t('common.save')}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
