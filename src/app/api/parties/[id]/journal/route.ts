import { handleDocCreate, handleDocList } from '@/lib/parties/doc-http';
import { createSession, listJournal } from '@/lib/parties/docs';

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
