import { NextResponse } from 'next/server';

import { jsonError, NO_STORE } from '@/lib/api/respond';
import { buildPublicSceneView } from '@/lib/parties/display-payload';
import { withPartyContext } from '@/lib/parties/http';
import { readPlayerVisibleScene } from '@/lib/parties/scenes';

/**
 * ─── LANDMARK: /api/parties/[id]/scenes/visible/[sceneId] ────────────────
 * Одна разрешённая сцена для вкладки игрока. Отдаётся allowlist-вид: без
 * скрытых токенов, без uid/заметок/полных листов; неоткрытая сцена и чужая
 * сцена отвечают одинаковым `404`, чтобы не подтверждать её существование.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; sceneId: string }> },
) {
  return withPartyContext(request, params, async ({ party }) => {
    const { sceneId } = await params;
    const scene = await readPlayerVisibleScene(party, sceneId);
    if (!scene) {
      return jsonError(404, 'Scene not found.', 'not_found');
    }
    const view = await buildPublicSceneView(party, scene);
    return NextResponse.json(
      { success: true, scene: view },
      { headers: NO_STORE },
    );
  });
}
