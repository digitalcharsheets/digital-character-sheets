import { NextResponse } from 'next/server';

import { jsonError, NO_STORE, unauthorized } from '@/lib/api/respond';
import { readJsonObject } from '@/lib/security/payload';
import { getSessionUid } from '@/lib/session';
import { isPartyId, parseIfMatch } from '@/lib/storage/shared';

import { getPartyForMember } from './access';
import { PartyDocsError } from './docs';
import type { ReplaceGrantsOutcome } from './grants';
import { collapseExpectedRev, type ExpectedRev } from './if-match';
import { MAX_PARTY_BODY_BYTES } from './limits';
import type { PartyMemberRecord, PartyRecordV1 } from './record';
import { PartyStoreError } from './store';
import type { PartyGrantView } from './types';

/**
 * ─── LANDMARK: PARTY ROUTES ────────────────────────────────────────────────
 * Общая обвязка партийных роутов: сессия из cookie, проверка формата id и
 * членство. Нет членства — `404`, а не `403`: иначе чужой `partyId` подтвердил
 * бы существование стола (та же политика, что у листов).
 *
 * Отдельные ответы (`gm_required`, `storeError`) живут здесь, чтобы один и тот
 * же код не повторялся в шести роутах и не разъезжался по смыслу.
 */

export interface PartyRouteContext {
  uid: string;
  party: PartyRecordV1;
  member: PartyMemberRecord;
}

export async function withPartyContext(
  request: Request,
  params: Promise<{ id: string }>,
  handler: (context: PartyRouteContext) => Promise<Response>,
): Promise<Response> {
  const { id } = await params;
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();
  if (!isPartyId(id)) {
    return jsonError(400, 'Invalid party id.', 'invalid_id');
  }
  const membership = await getPartyForMember(id, uid);
  if (!membership) {
    return jsonError(404, 'Party not found.', 'not_found');
  }
  return handler({ uid, party: membership.party, member: membership.member });
}

export function gmRequired(): NextResponse {
  return jsonError(403, 'Only the GM can do this.', 'gm_required');
}

/** Отображение ошибок хранилища в коды API. */
export function storeErrorResponse(error: PartyStoreError): NextResponse {
  if (error.code === 'party_limit' || error.code === 'membership_limit') {
    return jsonError(409, error.message, 'quota_exceeded', undefined, {
      limit: error.code === 'party_limit' ? 'parties' : 'memberships',
    });
  }
  if (error.code === 'record_too_large') {
    return jsonError(413, error.message, 'payload_too_large');
  }
  return jsonError(400, error.message, 'invalid_payload');
}

export interface CreateItemOptions {
  /** Ключ в ответе: `doc`, `session`, `scene`. */
  key: string;
  /** Отображение сервисной ошибки в ответ; `null` — не наша ошибка. */
  failure: (error: unknown) => NextResponse | null;
  create: (
    context: PartyRouteContext,
    body: Record<string, unknown>,
  ) => Promise<unknown>;
}

/**
 * Создание вложенного ресурса: разбор тела и один конверт `201`.
 * Документы и сцены отличаются только ключом ответа и картой ошибок, поэтому
 * одинаковый `try/catch` не копируется в двух роутах.
 */
export async function handleCreatedItem<P extends { id: string }>(
  request: Request,
  params: Promise<P>,
  options: CreateItemOptions,
): Promise<Response> {
  return withPartyContext(request, params, async (context) => {
    const parsed = await readJsonObject(request, MAX_PARTY_BODY_BYTES);
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error, parsed.reason);
    }
    try {
      const item = await options.create(context, parsed.body);
      return NextResponse.json(
        { success: true, [options.key]: item },
        { status: 201, headers: NO_STORE },
      );
    } catch (error) {
      const response = options.failure(error);
      if (response) return response;
      throw error;
    }
  });
}

/** Ошибки документов: тот же конверт, что у остальных партийных роутов. */
export function docsErrorResponse(error: PartyDocsError): NextResponse {
  return jsonError(
    error.status,
    error.message,
    error.reason,
    undefined,
    error.extra,
  );
}

export type RequiredIfMatchResult =
  { ok: true; rev: ExpectedRev } | { ok: false; response: NextResponse };

/**
 * Разобрать обязательный `If-Match`: `"7"` — конкретная версия, `"1", "2"` —
 * список (запись пройдёт, если текущая ревизия входит в него), `*` — любая
 * текущая. Отсутствие заголовка — `428`, битый формат — `400`; текст `428`
 * зависит от ресурса и передаётся вызывающим.
 */
export function parseRequiredIfMatch(
  request: Request,
  missingMessage: string,
): RequiredIfMatchResult {
  const header = request.headers.get('if-match');
  if (header === null) {
    return {
      ok: false,
      response: jsonError(428, missingMessage, 'if_match_required'),
    };
  }
  const parsed = parseIfMatch(header);
  if (!parsed) {
    return {
      ok: false,
      response: jsonError(400, 'Invalid If-Match header.', 'invalid_if_match'),
    };
  }
  return { ok: true, rev: 'any' in parsed ? 'any' : parsed.revs };
}

export type DocIfMatchResult = RequiredIfMatchResult;

/** `If-Match` для документа: одна версия, список версий или `*`. */
export function parseDocIfMatch(request: Request): DocIfMatchResult {
  return parseRequiredIfMatch(
    request,
    'If-Match is required for updating a document.',
  );
}

export type GrantsIfMatchResult =
  { ok: true; rev: number | 'any' } | { ok: false; response: NextResponse };

/**
 * `If-Match` для полной замены грантов (`/grants` и `/npcs`): без заголовка
 * `428`, битый формат `400`, `*` — любая текущая версия; список сводится к
 * текущему `grantsRev`, если он в списке. Одна реализация, чтобы два соседних
 * endpoint'а не расходились в кодах ошибок и семантике списка.
 */
export function parseGrantsIfMatch(
  request: Request,
  party: PartyRecordV1,
): GrantsIfMatchResult {
  const parsed = parseRequiredIfMatch(
    request,
    'If-Match is required for replacing grants.',
  );
  if (!parsed.ok) return parsed;
  return {
    ok: true,
    rev: collapseExpectedRev(parsed.rev, party.grantsRev),
  };
}

export interface ReplaceGrantsHandlerOptions {
  replace: (
    context: PartyRouteContext,
    body: Record<string, unknown>,
    expectedRev: number | 'any',
  ) => Promise<ReplaceGrantsOutcome>;
  select: (party: PartyRecordV1, member: PartyMemberRecord) => PartyGrantView[];
}

/**
 * Общий обработчик полной замены грантов (`/grants` и `/npcs`): сессия и
 * членство, `If-Match`, разбор тела, сервисная операция и один конверт
 * ответа. Роуты остаются тонкими и отличаются только тем, какие записи
 * вернуть и какую операцию вызвать.
 */
export async function handleReplaceGrants(
  request: Request,
  params: Promise<{ id: string }>,
  options: ReplaceGrantsHandlerOptions,
): Promise<Response> {
  return withPartyContext(request, params, async (context) => {
    const ifMatch = parseGrantsIfMatch(request, context.party);
    if (!ifMatch.ok) return ifMatch.response;

    const parsed = await readJsonObject(request, MAX_PARTY_BODY_BYTES);
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error, parsed.reason);
    }

    const outcome = await options.replace(context, parsed.body, ifMatch.rev);
    if (!outcome.ok) {
      return jsonError(
        outcome.status,
        outcome.error,
        outcome.reason,
        undefined,
        outcome.grantsRev === undefined
          ? undefined
          : { grantsRev: outcome.grantsRev },
      );
    }
    return NextResponse.json(
      {
        success: true,
        grantsRev: outcome.grantsRev,
        grants: options.select(outcome.party, context.member),
      },
      { headers: NO_STORE },
    );
  });
}
