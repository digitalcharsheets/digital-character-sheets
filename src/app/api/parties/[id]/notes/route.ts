import {
  createNote,
  handleDocCreate,
  handleDocList,
  listNotes,
  notesListSignature,
} from '@/lib/parties';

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
    ({ party, uid }) => notesListSignature(party, uid),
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
