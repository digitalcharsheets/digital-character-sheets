import { NextResponse } from 'next/server';

import { jsonError, NO_STORE } from '@/lib/api/respond';
import { readPlayerVisibleLocation, withPartyContext } from '@/lib/parties';

/**
 * ─── LANDMARK: /api/parties/[id]/locations/visible/[locationId] ──────────
 * Композитная карта открытой игрокам локации: все её сцены (примитивы и
 * позиции) без токенов, порталов, инициативы и uid. Скрытая и чужая локация
 * отвечают одинаковым `404`, чтобы не подтверждать её существование.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; locationId: string }> },
) {
  return withPartyContext(request, params, async ({ party }) => {
    const { locationId } = await params;
    const location = await readPlayerVisibleLocation(party, locationId);
    if (!location) {
      return jsonError(404, 'Location not found.', 'not_found');
    }
    return NextResponse.json(
      { success: true, location },
      { headers: NO_STORE },
    );
  });
}
