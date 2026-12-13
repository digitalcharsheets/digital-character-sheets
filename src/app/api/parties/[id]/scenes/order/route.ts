import { handleSceneReorder, reorderPartyScenes } from '@/lib/parties';

/**
 * Порядок сцен в списке мастера. Только GM и только не архивный стол;
 * `ids` должны ровно совпадать с набором файлов, иначе 409 — список устарел.
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleSceneReorder(request, params, ({ party, uid }, ids) =>
    reorderPartyScenes(party, uid, ids),
  );
}
