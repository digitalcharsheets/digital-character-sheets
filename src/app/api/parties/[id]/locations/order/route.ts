import {
  handleLayoutMutation,
  reorderLocations,
  type LayoutMutationOptions,
} from '@/lib/parties';

/** Порядок локаций: `ids` перечисляют все локации ровно один раз. */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleLayoutMutation(request, params, {
    run: ({ party, uid }, { body, expected }) =>
      reorderLocations(party, uid, body.ids, expected as LayoutMutationOptions),
  });
}
