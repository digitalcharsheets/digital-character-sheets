import {
  createChapter,
  handleLayoutMutation,
  type LayoutMutationOptions,
} from '@/lib/parties';

/**
 * ─── LANDMARK: /api/parties/[id]/chapters ────────────────────────────────
 * Создание главы. Только GM; `If-Match` несёт `scenesRev`, чтобы два
 * устройства мастера не создавали главы поверх устаревшего дерева.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleLayoutMutation(request, params, {
    status: 201,
    run: ({ party, uid }, { body, expected }) =>
      createChapter(party, uid, body, expected as LayoutMutationOptions),
  });
}
