import {
  deleteChapter,
  handleLayoutMutation,
  updateChapter,
  type LayoutMutationOptions,
} from '@/lib/parties';

/**
 * ─── LANDMARK: /api/parties/[id]/chapters/[chapterId] ────────────────────
 * Переименование и удаление главы. Удаляется только пустая глава: сцены и
 * локации не должны пропадать вместе с контейнером (D14).
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; chapterId: string }> },
) {
  return handleLayoutMutation(request, params, {
    run: ({ party, uid }, { body, expected, params: routeParams }) =>
      updateChapter(
        party,
        uid,
        routeParams.chapterId,
        body,
        expected as LayoutMutationOptions,
      ),
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string; chapterId: string }> },
) {
  return handleLayoutMutation(request, params, {
    readBody: false,
    run: ({ party, uid }, { expected, params: routeParams }) =>
      deleteChapter(
        party,
        uid,
        routeParams.chapterId,
        expected as LayoutMutationOptions,
      ),
  });
}
