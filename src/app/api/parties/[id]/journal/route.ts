import {
  createSession,
  handleDocCreate,
  handleDocList,
  journalListSignature,
  listJournal,
} from '@/lib/parties';

/**
 * ─── LANDMARK: /api/parties/[id]/journal ──────────────────────────────────
 * Журнал сессий: игрок читает recap, посещение, xp и добычу, но не
 * `gmNotes` — поле не попадает в player payload вовсе.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleDocList(
    request,
    params,
    ({ party, member }) => listJournal(party, member),
    'sessions',
    ({ party, member }) => journalListSignature(party, member),
  );
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleDocCreate(request, params, 'session', ({ party, uid }, body) =>
    createSession(party, uid, body),
  );
}
