'use client';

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
  return (
    <TabsContent value="scenes">
      {isGm ? (
        <SceneEditor partyId={partyId} archived={archived} />
      ) : (
        <PlayerSceneView partyId={partyId} />
      )}
    </TabsContent>
  );
}
