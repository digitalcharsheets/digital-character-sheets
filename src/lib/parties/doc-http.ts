import { NextResponse } from 'next/server';

import { jsonError, NO_STORE } from '@/lib/api/respond';
import { readJsonObject } from '@/lib/security/payload';

import { PartyDocsError } from './docs';
import {
  docsErrorResponse,
  parseDocIfMatch,
  withPartyContext,
  type PartyRouteContext,
} from './http';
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
): Promise<Response> {
  return withPartyContext(request, params, async (context) => {
    try {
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
  return withPartyContext(request, params, async (context) => {
    const parsed = await readJsonObject(request, MAX_PARTY_BODY_BYTES);
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error, parsed.reason);
    }
    try {
      const item = await create(context, parsed.body);
      return NextResponse.json(
        { success: true, [key]: item },
        { status: 201, headers: NO_STORE },
      );
    } catch (error) {
      const response = docsFailure(error);
      if (response) return response;
      throw error;
    }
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
    rev: number | 'any',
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
