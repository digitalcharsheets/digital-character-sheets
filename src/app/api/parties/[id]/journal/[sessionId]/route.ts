import {
  handleDocDelete,
  handleDocUpdate,
  type DocItemOptions,
} from '@/lib/parties/doc-http';
import { deleteSession, updateSession } from '@/lib/parties/docs';
import { isSessionId } from '@/lib/parties/ids';

type Params = { id: string; sessionId: string };

const options: DocItemOptions<Params> = {
  idFrom: (params) => params.sessionId,
  isId: isSessionId,
  key: 'session',
  update: (context, id, body, rev) =>
    updateSession(context.party, context.uid, id, body, rev),
  remove: (context, id) => deleteSession(context.party, context.uid, id),
};

/** Изменить сессию журнала: `If-Match` с `rev` сессии, GM only. */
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
