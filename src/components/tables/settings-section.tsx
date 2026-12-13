'use client';

import { SettingsPanel } from '@/components/parties/settings-panel';
import { TabsContent } from '@/components/ui/tabs';
import type { PartyView } from '@/lib/parties/shared';

/**
 * ─── LANDMARK: TABLE SETTINGS SECTION ───────────────────────────────────
 * Вкладка настроек существует только у мастера; `canEdit={isGm}` не даёт
 * панели стать read-only на архивном столе: архив скрывает действия шапки,
 * но настройки стола мастеру по-прежнему доступны.
 */
export function SettingsSection({
  party,
  isGm,
  onPartyUpdated,
}: {
  party: PartyView;
  isGm: boolean;
  onPartyUpdated: (party: PartyView) => void;
}) {
  return (
    <TabsContent value="settings">
      <SettingsPanel
        party={party}
        canEdit={isGm}
        onPartyUpdated={onPartyUpdated}
      />
    </TabsContent>
  );
}
