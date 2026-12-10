import {
  handleSceneDelete,
  handleSceneRead,
  handleSceneUpdate,
} from '@/lib/parties/scene-http';
import {
  deletePartyScene,
  getPartyScene,
  updatePartyScene,
} from '@/lib/parties/scenes';

/**
 * ─── LANDMARK: /api/parties/[id]/scenes/[sceneId] ────────────────────────
 * Одна сцена: чтение целиком (мастер видит скрытые токены), правка по
 * `If-Match` и удаление. Правка и удаление двигают `scenesRev` стола, но не
 * его `rev`.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; sceneId: string }> },
) {
  return handleSceneRead(request, params, ({ party, uid }, sceneId) =>
    getPartyScene(party, uid, sceneId),
  );
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; sceneId: string }> },
) {
  return handleSceneUpdate(
    request,
    params,
    ({ party, uid }, sceneId, body, rev) =>
      updatePartyScene(party, uid, sceneId, body, rev),
  );
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string; sceneId: string }> },
) {
  return handleSceneDelete(request, params, ({ party, uid }, sceneId) =>
    deletePartyScene(party, uid, sceneId),
  );
}
