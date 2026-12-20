import { NextResponse } from 'next/server';

import { getGameModuleAsync } from '@/games/registry-meta';
import {
  entityTag,
  matchesIfNoneMatch,
  respondWithEntityTag,
} from '@/lib/api/etag';
import { jsonError, unauthorized } from '@/lib/api/respond';
import {
  applyCharacterOrder,
  getCharacterListSnapshot,
  getCharactersFromServer,
  getCharacterSummariesFromServer,
  newCharacterId,
  prepareNewCharacter,
  sanitizeCharacterPayload,
  saveCharacterToServer,
} from '@/lib/characters';
import { getStoredUser } from '@/lib/identity';
import { resolveRequestLanguage } from '@/lib/language';
import {
  requireModuleAccess,
  resolveRequestedSystemId,
} from '@/lib/module-access';
import { QuotaExceededError } from '@/lib/quotas';
import { readJsonObject } from '@/lib/security/payload';
import { getSessionUid } from '@/lib/session';
import { Character } from '@/lib/types';

/**
 * ─── LANDMARK: CHARACTERS API (uid из сессии) ───────────────────────────────
 * Раньше uid приходил в query/body (`?userId=user-ivpdne`), то есть любой, кто
 * знал логин, мог прочитать чужие листы. Теперь uid берётся из подписанной
 * cookie, а `userId` из запроса игнорируется.
 *
 * POST проверяет видимость редакции для роли (user не может создать
 * test/hidden даже прямым запросом; tester — test; admin — любую) и валидирует
 * тело схемой модуля (`module.schema`): лишние поля отбрасываются, неверная
 * структура даёт `400` со списком полей, тело больше 1 МБ — `413`.
 */

/**
 * Список листов текущего пользователя; uid — только из сессии.
 *
 * `?view=summary` — аддитивный режим для карточек: id/name/systemId/updatedAt
 * и локализованная подпись `CardSummary` от плагина, без полного листа. Подпись
 * зависит от языка запроса (`dcs_language`/`Accept-Language`), поэтому язык
 * входит в ETag, а ответ помечается `Vary: Cookie, Accept-Language` — иначе
 * RU/EN-подпись залипла бы на 304. Без параметра ответ прежний (полные листы).
 *
 * ETag считается по подписи файлов и порядку, поэтому повторный GET с
 * `If-None-Match` получает 304 до чтения/parse листов. `private, no-cache`
 * разрешает браузеру хранить копию, но требует ревалидации; HTML и /share
 * остаются `no-store` (LANDMARK: HTML_MUST_REVALIDATE).
 */
export async function GET(request: Request) {
  const uid = await getSessionUid(request);
  if (!uid) {
    return unauthorized();
  }

  const { searchParams } = new URL(request.url);
  const summaryView = searchParams.get('view') === 'summary';
  // Язык нужен только summary-подписи; полный список от языка не зависит и
  // остаётся прежним контрактом.
  const language = resolveRequestLanguage(
    request.headers.get('cookie'),
    request.headers.get('accept-language'),
  );
  // Порядок карточек — из профиля: неизвестные id игнорируются, новые листы
  // идут после заданных. Для `?view=summary` действует то же правило.
  const profile = await getStoredUser(uid);
  const order = profile?.characterOrder;
  // ETag — по дешёвой подписи (readdir+stat) и порядку, а не по телу:
  // совпавший If-None-Match отдаёт 304 до чтения/parse/derive листов. Ту же
  // подпись получает кэш списка, чтобы не считать readdir+stat второй раз.
  // Summary-ответ локализован, поэтому язык входит в подпись: смена языка
  // обязана дать новый ETag и 200, а не 304 со старой подписью.
  const snapshot = await getCharacterListSnapshot(uid);
  const baseSignature = `${snapshot.signature}:${JSON.stringify(order ?? null)}`;
  const signature = summaryView
    ? `${baseSignature}:summary:${language}`
    : baseSignature;
  const etag = entityTag(signature);
  const vary = summaryView ? 'Cookie, Accept-Language' : null;
  const headers = {
    'Cache-Control': 'private, no-cache',
    ETag: etag,
    ...(vary ? { Vary: vary } : {}),
  };
  if (matchesIfNoneMatch(request.headers.get('if-none-match'), etag)) {
    return new NextResponse(null, { status: 304, headers });
  }

  const data = summaryView
    ? applyCharacterOrder(
        await getCharacterSummariesFromServer(
          uid,
          snapshot.signature,
          language,
          snapshot.files,
        ),
        order,
      )
    : applyCharacterOrder(
        await getCharactersFromServer(uid, snapshot.signature),
        order,
      );
  const response = respondWithEntityTag(
    request,
    JSON.stringify(data),
    etag,
    'private, no-cache',
  );
  if (vary) response.headers.set('Vary', vary);
  return response;
}

// Создание листа: владелец — из сессии, доступ к редакции — по роли.
export async function POST(request: Request) {
  const parsedBody = await readJsonObject(request);
  if (!parsedBody.ok) {
    return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
  }
  const body = parsedBody.body;

  const access = await requireModuleAccess(
    request,
    resolveRequestedSystemId(body),
  );
  if (!access.ok) {
    return jsonError(access.status, access.error, access.reason);
  }

  const gameModule = await getGameModuleAsync(access.systemId);
  if (!gameModule) {
    return jsonError(
      400,
      'Не удалось определить игру/редакцию персонажа.',
      'unknown_system',
    );
  }

  // Служебные поля (id/userId/systemId/__*) и ключи вне схемы модуля в файл не
  // попадают: сервер сам выдаёт id и владельца.
  const { data } = sanitizeCharacterPayload(gameModule, body);

  // Недостающие поля заполняет сама редакция (`createDefaults`): клиент может
  // прислать частичный лист (черновик), а на диске должен лежать полный по
  // схеме, иначе рендер упадёт на первом же отсутствующем поле.
  const prepared = prepareNewCharacter(gameModule, data, {
    systemId: access.systemId,
    id: newCharacterId(),
    userId: access.uid,
  });
  if (!prepared.ok) {
    return jsonError(
      400,
      prepared.reason === 'invalid_invariant'
        ? 'Character data violates a game rule.'
        : 'Character data does not match the game schema.',
      prepared.reason,
      undefined,
      { issues: prepared.issues },
    );
  }

  const character = prepared.character as unknown as Character;
  let created: Character;
  try {
    // Сервер возвращает запись с уже проставленным `rev`: клиент не должен
    // угадывать версию или присылать её обратно.
    created = await saveCharacterToServer(access.uid, character);
  } catch (error) {
    if (error instanceof QuotaExceededError) {
      return jsonError(409, error.message, 'quota_exceeded', undefined, {
        limit: error.reason,
        sheets: error.usage.sheets,
        bytes: error.usage.bytes,
      });
    }
    throw error;
  }
  return NextResponse.json(created, { status: 201 });
}
