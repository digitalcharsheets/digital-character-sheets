import { handleSceneCreate, handleSceneList } from '@/lib/parties/scene-http';
import { createPartyScene, listPartyScenes } from '@/lib/parties/scenes';

/**
 * ─── LANDMARK: /api/parties/[id]/scenes ──────────────────────────────────
 * Список сцен и создание новой. Оба — только мастер: сцены не отдаются
 * игроку ни списком, ни по одной, экран игроков собирается display-слоем.
 * Архивный стол читается, но не создаётся (`403 party_archived`).
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleSceneList(request, params, ({ party, uid }) =>
    listPartyScenes(party, uid),
  );
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleSceneCreate(request, params, ({ party, uid }, body) =>
    createPartyScene(party, uid, body),
  );
}
