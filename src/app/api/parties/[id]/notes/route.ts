import { handleDocCreate, handleDocList } from '@/lib/parties/doc-http';
import { createNote, listNotes } from '@/lib/parties/docs';

/**
 * ─── LANDMARK: /api/parties/[id]/notes ────────────────────────────────────
 * Заметки мастера: отдельный `notes.json`, игроку недоступны ни списком, ни
 * по одному. Сервис требует gm, поэтому закрытие не зависит от UI.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleDocList(
    request,
    params,
    ({ party, uid }) => listNotes(party, uid),
    'docs',
  );
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleDocCreate(request, params, 'doc', ({ party, uid }, body) =>
    createNote(party, uid, body),
  );
}
