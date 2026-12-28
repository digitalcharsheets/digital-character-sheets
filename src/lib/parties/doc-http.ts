import { NextResponse } from 'next/server';

import { jsonError, NO_STORE } from '@/lib/api/respond';
import { readJsonObject } from '@/lib/security/payload';

import { conditionalJsonResponse } from './conditional-response';
import { PartyDocsError } from './docs';
import {
  docsErrorResponse,
  handleCreatedItem,
  parseDocIfMatch,
  withPartyContext,
  type PartyRouteContext,
} from './http';
import type { ExpectedRev } from './if-match';
import { MAX_PARTY_BODY_BYTES } from './limits';

/**
 * ─── LANDMARK: DOC ROUTES ─────────────────────────────────────────────────
 * Общая обвязка шести коллекций документов (notes/shared/journal): чтение,
 * создание, правка по `If-Match` и удаление. Роуты остаются тонкими и
 * отличаются только сервисной функцией и именем id, поэтому одинаковые
 * `try/catch` и разбор тела не расползаются по файлам.
 */

type CollectionKey = 'docs' | 'sessions';
type ItemKey = 'doc' | 'session';

function docsFailure(error: unknown): NextResponse | null {
  if (error instanceof PartyDocsError) return docsErrorResponse(error);
  return null;
}

export async function handleDocList<P extends { id: string }>(
  request: Request,
  params: Promise<P>,
  load: (context: PartyRouteContext) => Promise<unknown>,
  key: CollectionKey,
  signature?: (context: PartyRouteContext) => Promise<string>,
): Promise<Response> {
  return withPartyContext(request, params, async (context) => {
    try {
      if (signature) {
        // Права и дешёвая подпись входа проверяются до сборки списка и до
        // чтения файла: совпавший ETag отвечает 304, а запрет — прежним 403.
        const inputSignature = await signature(context);
        return await conditionalJsonResponse(request, {
          scope: `party-docs:${key}:${context.party.id}:${context.member.id}`,
          signature: inputSignature,
          build: async () => ({
            success: true,
            [key]: await load(context),
          }),
        });
      }
      const items = await load(context);
      return NextResponse.json(
        { success: true, [key]: items },
        { headers: NO_STORE },
      );
    } catch (error) {
      const response = docsFailure(error);
      if (response) return response;
      throw error;
    }
  });
}

export async function handleDocCreate<P extends { id: string }>(
  request: Request,
  params: Promise<P>,
  key: ItemKey,
  create: (
    context: PartyRouteContext,
    body: Record<string, unknown>,
  ) => Promise<unknown>,
): Promise<Response> {
  return handleCreatedItem(request, params, {
    key,
    failure: docsFailure,
    create,
  });
}

export interface DocItemOptions<P> {
  /** Достать id документа из сегментов маршрута. */
  idFrom: (params: P) => string;
  isId: (value: string) => boolean;
  key: ItemKey;
  update: (
    context: PartyRouteContext,
    id: string,
    body: Record<string, unknown>,
    rev: ExpectedRev,
  ) => Promise<unknown>;
  remove: (context: PartyRouteContext, id: string) => Promise<void>;
}

export async function handleDocUpdate<P extends { id: string }>(
  request: Request,
  params: Promise<P>,
  options: DocItemOptions<P>,
): Promise<Response> {
  return withPartyContext(request, params, async (context) => {
    const id = options.idFrom(await params);
    if (!options.isId(id)) {
      return jsonError(400, 'Invalid document id.', 'invalid_id');
    }
    const ifMatch = parseDocIfMatch(request);
    if (!ifMatch.ok) return ifMatch.response;

    const parsed = await readJsonObject(request, MAX_PARTY_BODY_BYTES);
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error, parsed.reason);
    }
    try {
      const item = await options.update(context, id, parsed.body, ifMatch.rev);
      return NextResponse.json(
        { success: true, [options.key]: item },
        { headers: NO_STORE },
      );
    } catch (error) {
      const response = docsFailure(error);
      if (response) return response;
      throw error;
    }
  });
}

export async function handleDocDelete<P extends { id: string }>(
  request: Request,
  params: Promise<P>,
  options: Pick<DocItemOptions<P>, 'idFrom' | 'isId' | 'remove'>,
): Promise<Response> {
  return withPartyContext(request, params, async (context) => {
    const id = options.idFrom(await params);
    if (!options.isId(id)) {
      return jsonError(400, 'Invalid document id.', 'invalid_id');
    }
    try {
      await options.remove(context, id);
      return NextResponse.json({ success: true }, { headers: NO_STORE });
    } catch (error) {
      const response = docsFailure(error);
      if (response) return response;
      throw error;
    }
  });
}
