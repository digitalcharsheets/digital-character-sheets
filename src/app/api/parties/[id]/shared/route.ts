import { handleDocCreate, handleDocList } from '@/lib/parties/doc-http';
import { createShared, listShared } from '@/lib/parties/docs';

/**
 * ─── LANDMARK: /api/parties/[id]/shared ───────────────────────────────────
 * Общие заметки и раздатки: игрок получает только документы, где
 * `visibility: 'all'` или его `memberId`; фильтрация идёт до отправки.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleDocList(
    request,
    params,
    ({ party, member }) => listShared(party, member),
    'docs',
  );
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleDocCreate(request, params, 'doc', ({ party, uid }, body) =>
    createShared(party, uid, body),
  );
}
