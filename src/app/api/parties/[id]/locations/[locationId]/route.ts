import {
  deleteLocation,
  handleLayoutMutation,
  updateLocation,
  type LayoutMutationOptions,
} from '@/lib/parties';

/**
 * ─── LANDMARK: /api/parties/[id]/locations/[locationId] ──────────────────
 * Переименование локации, смена общей сетки/фона (с явным `applyToScenes`)
 * и удаление: сцены удалённой локации становятся одиночными в её главе
 * (D14), поэтому DELETE возвращает их id.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; locationId: string }> },
) {
  return handleLayoutMutation(request, params, {
    run: ({ party, uid }, { body, expected, params: routeParams }) =>
      updateLocation(
        party,
        uid,
        routeParams.locationId,
        body,
        expected as LayoutMutationOptions,
      ),
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string; locationId: string }> },
) {
  return handleLayoutMutation(request, params, {
    readBody: false,
    run: ({ party, uid }, { expected, params: routeParams }) =>
      deleteLocation(
        party,
        uid,
        routeParams.locationId,
        expected as LayoutMutationOptions,
      ),
  });
}
