import {
  createShared,
  handleDocCreate,
  handleDocList,
  listShared,
  sharedListSignature,
} from '@/lib/parties';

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
    ({ party, member }) => sharedListSignature(party, member),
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
