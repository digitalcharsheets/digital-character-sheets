import { NextResponse } from 'next/server';

import { jsonError, NO_STORE } from '@/lib/api/respond';
import { isRuntimeSceneSave, SCENE_SAVE_HEADER } from '@/lib/scene';
import { readJsonObject } from '@/lib/security/payload';

import {
  handleCreatedItem,
  parseRequiredIfMatch,
  withPartyContext,
  type PartyRouteContext,
} from './http';
import { collapseExpectedRev, type ExpectedRev } from './if-match';
import { MAX_PARTY_BODY_BYTES } from './limits';
import { PartySceneError } from './scenes';

/**
 * ─── LANDMARK: SCENE ROUTES ───────────────────────────────────────────────
 * Общая обвязка роутов сцен: сессия/членство уже проверены
 * `withPartyContext`, а здесь живут разбор тела, `If-Match` и один конверт
 * ошибок. Роуты остаются тонкими и отличаются только сервисной функцией.
 *
 * `If-Match` обязателен для правки: редактор держит кадр и не должен молча
 * затирать более свежую карту другого устройства того же мастера.
 */

function sceneFailure(error: unknown): NextResponse | null {
  if (error instanceof PartySceneError) {
    return jsonError(
      error.status,
      error.message,
      error.reason,
      undefined,
      error.extra,
    );
  }
  return null;
}

function sceneListJson(list: {
  scenes: unknown;
  activeSceneId: string | null;
  scenesRev: number;
  chapters?: unknown;
  locations?: unknown;
}): NextResponse {
  return NextResponse.json(
    {
      success: true,
      scenes: list.scenes,
      ...(list.chapters === undefined ? {} : { chapters: list.chapters }),
      ...(list.locations === undefined ? {} : { locations: list.locations }),
      activeSceneId: list.activeSceneId,
      scenesRev: list.scenesRev,
    },
    { headers: NO_STORE },
  );
}

export async function handleSceneList(
  request: Request,
  params: Promise<{ id: string }>,
  load: (context: PartyRouteContext) => Promise<unknown>,
): Promise<Response> {
  return withPartyContext(request, params, async (context) => {
    try {
      return sceneListJson(
        (await load(context)) as {
          scenes: unknown;
          activeSceneId: string | null;
          scenesRev: number;
          chapters?: unknown;
          locations?: unknown;
        },
      );
    } catch (error) {
      const response = sceneFailure(error);
      if (response) return response;
      throw error;
    }
  });
}

export async function handleSceneReorder(
  request: Request,
  params: Promise<{ id: string }>,
  reorder: (
    context: PartyRouteContext,
    ids: unknown,
  ) => Promise<{
    scenes: unknown;
    activeSceneId: string | null;
    scenesRev: number;
  }>,
): Promise<Response> {
  return withPartyContext(request, params, async (context) => {
    try {
      const parsed = await readJsonObject(request, MAX_PARTY_BODY_BYTES);
      if (!parsed.ok) {
        return jsonError(parsed.status, parsed.error, parsed.reason);
      }
      return sceneListJson(await reorder(context, parsed.body.ids));
    } catch (error) {
      const response = sceneFailure(error);
      if (response) return response;
      throw error;
    }
  });
}

export async function handleSceneCreate(
  request: Request,
  params: Promise<{ id: string }>,
  create: (
    context: PartyRouteContext,
    body: Record<string, unknown>,
  ) => Promise<unknown>,
): Promise<Response> {
  return handleCreatedItem(request, params, {
    key: 'scene',
    failure: sceneFailure,
    create,
  });
}

export async function handleSceneRead<
  P extends { id: string; sceneId: string },
>(
  request: Request,
  params: Promise<P>,
  read: (context: PartyRouteContext, sceneId: string) => Promise<unknown>,
): Promise<Response> {
  return withPartyContext(request, params, async (context) => {
    const sceneId = (await params).sceneId;
    try {
      const scene = await read(context, sceneId);
      return NextResponse.json({ success: true, scene }, { headers: NO_STORE });
    } catch (error) {
      const response = sceneFailure(error);
      if (response) return response;
      throw error;
    }
  });
}

/**
 * `If-Match` сцены: `"7"` — конкретная версия, `"1", "2"` — список (текущая
 * ревизия должна входить в него), `*` — любая текущая. Отсутствие заголовка
 * — `428`, битый формат — `400`, как у листов.
 */
function parseSceneIfMatch(request: Request) {
  return parseRequiredIfMatch(
    request,
    'If-Match is required for updating a scene.',
  );
}

export async function handleSceneUpdate<
  P extends { id: string; sceneId: string },
>(
  request: Request,
  params: Promise<P>,
  update: (
    context: PartyRouteContext,
    sceneId: string,
    body: Record<string, unknown>,
    rev: ExpectedRev,
    options: { runtimeSave: boolean },
  ) => Promise<unknown>,
): Promise<Response> {
  return withPartyContext(request, params, async (context) => {
    const sceneId = (await params).sceneId;
    const ifMatch = parseSceneIfMatch(request);
    if (!ifMatch.ok) return ifMatch.response;
    const runtimeSave = isRuntimeSceneSave(
      request.headers.get(SCENE_SAVE_HEADER),
    );

    const parsed = await readJsonObject(request, MAX_PARTY_BODY_BYTES);
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error, parsed.reason);
    }
    try {
      const scene = await update(context, sceneId, parsed.body, ifMatch.rev, {
        runtimeSave,
      });
      return NextResponse.json({ success: true, scene }, { headers: NO_STORE });
    } catch (error) {
      const response = sceneFailure(error);
      if (response) return response;
      throw error;
    }
  });
}

export async function handleSceneDelete<
  P extends { id: string; sceneId: string },
>(
  request: Request,
  params: Promise<P>,
  remove: (
    context: PartyRouteContext,
    sceneId: string,
  ) => Promise<{ activeSceneId: string | null; scenesRev: number }>,
): Promise<Response> {
  return withPartyContext(request, params, async (context) => {
    const sceneId = (await params).sceneId;
    try {
      const state = await remove(context, sceneId);
      return NextResponse.json(
        {
          success: true,
          activeSceneId: state.activeSceneId,
          scenesRev: state.scenesRev,
        },
        { headers: NO_STORE },
      );
    } catch (error) {
      const response = sceneFailure(error);
      if (response) return response;
      throw error;
    }
  });
}

export async function handleActiveSceneSet(
  request: Request,
  params: Promise<{ id: string }>,
  set: (
    context: PartyRouteContext,
    sceneId: string | null,
  ) => Promise<{ activeSceneId: string | null; scenesRev: number }>,
): Promise<Response> {
  return withPartyContext(request, params, async (context) => {
    const parsed = await readJsonObject(request, MAX_PARTY_BODY_BYTES);
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error, parsed.reason);
    }
    if (!('sceneId' in parsed.body)) {
      return jsonError(400, 'sceneId is required.', 'invalid_payload');
    }
    const raw = parsed.body.sceneId;
    if (raw !== null && typeof raw !== 'string') {
      return jsonError(
        400,
        'sceneId must be a string or null.',
        'invalid_payload',
      );
    }
    try {
      const state = await set(context, raw);
      return NextResponse.json(
        {
          success: true,
          activeSceneId: state.activeSceneId,
          scenesRev: state.scenesRev,
        },
        { headers: NO_STORE },
      );
    } catch (error) {
      const response = sceneFailure(error);
      if (response) return response;
      throw error;
    }
  });
}

/**
 * Общая обвязка layout-мутаций: `If-Match` несёт `scenesRev`, тело — JSON
 * объект (кроме DELETE), ответ — `{success:true, ...}`. Ошибки сервиса
 * раскладки уже размечены `PartySceneError`, поэтому конверт тот же, что у
 * сцен; роуты остаются тонкими.
 */
export async function handleLayoutMutation<P extends { id: string }>(
  request: Request,
  params: Promise<P>,
  options: {
    /** DELETE не читает тело; create/PATCH/PUT читают. */
    readBody?: boolean;
    /** 201 для создания главы/локации; по умолчанию 200. */
    status?: number;
    run: (
      context: PartyRouteContext,
      input: {
        body: Record<string, unknown>;
        rev: number | 'any';
        params: P;
        expected: { expectedScenesRev?: number };
      },
    ) => Promise<object>;
  },
): Promise<Response> {
  return withPartyContext(request, params, async (context) => {
    const ifMatch = parseSceneIfMatch(request);
    if (!ifMatch.ok) return ifMatch.response;
    // Список `If-Match` для layout сводится к текущему `scenesRev` (как у
    // грантов): совпал какой-то тег — передаём его, иначе первый, и лок
    // ответит `rev_mismatch`.
    const rev = collapseExpectedRev(ifMatch.rev, context.party.scenesRev);
    let body: Record<string, unknown> = {};
    if (options.readBody !== false) {
      const parsed = await readJsonObject(request, MAX_PARTY_BODY_BYTES);
      if (!parsed.ok) {
        return jsonError(parsed.status, parsed.error, parsed.reason);
      }
      body = parsed.body;
    }
    try {
      const resolved = await params;
      const result = await options.run(context, {
        body,
        rev,
        params: resolved,
        expected: rev === 'any' ? {} : { expectedScenesRev: rev },
      });
      return NextResponse.json(
        { success: true, ...result },
        { status: options.status ?? 200, headers: NO_STORE },
      );
    } catch (error) {
      const response = sceneFailure(error);
      if (response) return response;
      throw error;
    }
  });
}
