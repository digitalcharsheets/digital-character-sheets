'use client';

import { GmScenesLauncher } from '@/components/parties/gm-scenes-launcher';
import { PlayerSceneView } from '@/components/parties/player-scene-view';
import { TabsContent } from '@/components/ui/tabs';

/**
 * ─── LANDMARK: TABLE SCENES SECTION ─────────────────────────────────────
 * Вкладка сцен: мастер получает лаунчер, игрок — read-only витрину. Обе
 * панели грузят сцены сами: странице не нужны ни список, ни открытая сцена.
 */
export function ScenesSection({
  partyId,
  isGm,
  archived,
}: {
  partyId: string;
  isGm: boolean;
  archived: boolean;
}) {
  return (
    <TabsContent value="scenes">
      {isGm ? (
        <GmScenesLauncher partyId={partyId} archived={archived} />
      ) : (
        <PlayerSceneView partyId={partyId} />
      )}
    </TabsContent>
  );
}
