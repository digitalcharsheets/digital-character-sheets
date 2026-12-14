import {
  deleteShared,
  handleDocDelete,
  handleDocUpdate,
  updateShared,
  type DocItemOptions,
} from '@/lib/parties';
import { isSharedId } from '@/lib/storage/shared';

type Params = { id: string; docId: string };

const options: DocItemOptions<Params> = {
  idFrom: (params) => params.docId,
  isId: isSharedId,
  key: 'doc',
  update: (context, id, body, rev) =>
    updateShared(context.party, context.uid, id, body, rev),
  remove: (context, id) => deleteShared(context.party, context.uid, id),
};

/** Изменить общий документ: `If-Match` с `rev` документа, GM only. */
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
