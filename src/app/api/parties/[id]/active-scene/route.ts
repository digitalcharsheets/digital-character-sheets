import { handleActiveSceneSet } from '@/lib/parties/scene-http';
import { setPartyActiveScene } from '@/lib/parties/scenes';

/**
 * ─── LANDMARK: /api/parties/[id]/active-scene ────────────────────────────
 * Какая сцена на экране игроков. Мастер ставит `{sceneId: "sc_…"}` или
 * `{sceneId: null}`, чтобы оставить экран пустым. Активная сцена одна на
 * стол; переключение видно следующему poll-у ТВ по `scenesRev`.
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleActiveSceneSet(request, params, ({ party, uid }, sceneId) =>
    setPartyActiveScene(party, uid, sceneId),
  );
}
