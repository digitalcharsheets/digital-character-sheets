'use client';

import { useSearchParams } from 'next/navigation';

import { GmScenesLauncher } from '@/components/parties/gm-scenes-launcher';
import { PlayerSceneView } from '@/components/parties/player-scene-view';
import { SceneEditor } from '@/components/parties/scene-editor';
import { TabsContent } from '@/components/ui/tabs';

/**
 * ─── LANDMARK: TABLE SCENES SECTION ─────────────────────────────────────
 * Вкладка сцен: мастер получает редактор, игрок — read-only витрину. Обе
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
  const legacy = useSearchParams().get('legacy') === '1';
  return (
    <TabsContent value="scenes">
      {isGm ? (
        legacy ? (
          <SceneEditor partyId={partyId} archived={archived} />
        ) : (
          <GmScenesLauncher partyId={partyId} archived={archived} />
        )
      ) : (
        <PlayerSceneView partyId={partyId} />
      )}
    </TabsContent>
  );
}
