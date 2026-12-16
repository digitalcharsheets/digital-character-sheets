import {
  handleLayoutMutation,
  reorderChapters,
  type LayoutMutationOptions,
} from '@/lib/parties';

/** Порядок глав: `ids` перечисляют все главы ровно один раз. */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleLayoutMutation(request, params, {
    run: ({ party, uid }, { body, expected }) =>
      reorderChapters(party, uid, body.ids, expected as LayoutMutationOptions),
  });
}
