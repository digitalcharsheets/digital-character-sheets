import {
  deletePartyScene,
  getPartyScene,
  handleSceneDelete,
  handleSceneRead,
  handleSceneUpdate,
  updatePartyScene,
} from '@/lib/parties';

/**
 * ─── LANDMARK: /api/parties/[id]/scenes/[sceneId] ────────────────────────
 * Одна сцена: чтение целиком (мастер видит скрытые токены), правка по
 * `If-Match` и удаление. Контентная правка меняет только `scene.rev`, а
 * `scenesRev` стола двигают удаление и auto-fit раскладки; `rev` стола не
 * меняется.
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
    ({ party, uid }, sceneId, body, rev, options) =>
      updatePartyScene(party, uid, sceneId, body, rev, options),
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
