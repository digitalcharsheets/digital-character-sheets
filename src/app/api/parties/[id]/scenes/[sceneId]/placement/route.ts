import {
  handleLayoutMutation,
  placeScene,
  type LayoutMutationOptions,
} from '@/lib/parties';

/**
 * ─── LANDMARK: /api/parties/[id]/scenes/[sceneId]/placement ──────────────
 * Назначить сцену в главу, в локацию с позицией или оставить без родителя.
 * `If-Match` несёт `scenesRev`; сам PATCH сцены родителя не меняет, чтобы
 * правка карты и перенос в библиотеке не спорили за один ETag.
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string; sceneId: string }> },
) {
  return handleLayoutMutation(request, params, {
    run: ({ party, uid }, { body, expected, params: routeParams }) =>
      placeScene(
        party,
        uid,
        routeParams.sceneId,
        body,
        expected as LayoutMutationOptions,
      ),
  });
}
