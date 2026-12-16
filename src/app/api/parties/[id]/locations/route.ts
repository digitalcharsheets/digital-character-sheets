import {
  createLocation,
  handleLayoutMutation,
  type LayoutMutationOptions,
} from '@/lib/parties';

/**
 * ─── LANDMARK: /api/parties/[id]/locations ───────────────────────────────
 * Создание локации в главе. Сетка/фон по умолчанию — 1 m и `stone-dark`;
 * сцена внутри локации наследует их при добавлении (D18).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleLayoutMutation(request, params, {
    status: 201,
    run: ({ party, uid }, { body, expected }) =>
      createLocation(party, uid, body, expected as LayoutMutationOptions),
  });
}
