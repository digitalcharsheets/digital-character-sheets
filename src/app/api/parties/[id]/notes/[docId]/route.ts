import {
  handleDocDelete,
  handleDocUpdate,
  type DocItemOptions,
} from '@/lib/parties/doc-http';
import { deleteNote, updateNote } from '@/lib/parties/docs';
import { isNoteId } from '@/lib/parties/ids';

type Params = { id: string; docId: string };

const options: DocItemOptions<Params> = {
  idFrom: (params) => params.docId,
  isId: isNoteId,
  key: 'doc',
  update: (context, id, body, rev) =>
    updateNote(context.party, context.uid, id, body, rev),
  remove: (context, id) => deleteNote(context.party, context.uid, id),
};

/** Изменить заметку мастера: `If-Match` с `rev` документа. */
export async function PUT(
  request: Request,
  { params }: { params: Promise<Params> },
) {
  return handleDocUpdate(request, params, options);
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<Params> },
) {
  return handleDocDelete(request, params, options);
}
