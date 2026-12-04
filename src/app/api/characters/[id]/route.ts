import { NextResponse } from 'next/server';

import { getCharacterModule } from '@/games/character-system';
import { entityTag, respondWithEntityTag } from '@/lib/api/etag';
import { jsonError, withOwnedCharacter } from '@/lib/api/respond';
import {
  parseIfMatchHeader,
  RevisionMismatchError,
  type IfMatch,
} from '@/lib/character-conflict';
import { validateCharacterPatch } from '@/lib/character-payload';
import { QuotaExceededError } from '@/lib/quotas';
import { isSafeId } from '@/lib/security/paths';
import { readJsonObject } from '@/lib/security/payload';
import {
  getCharacterFromServer,
  trashArchivedCharacterFromServer,
  trashCharacterFromServer,
  updateCharacterOnServer,
  type WriteToken,
} from '@/lib/server-storage';
import { getSessionUid } from '@/lib/session';
import type { Character } from '@/lib/types';

/**
 * ─── LANDMARK: GET /api/characters/[id] ─────────────────────────────────────
 * Один лист целиком, включая серверный `rev`.
 *
 * `ETag` считается по телу **без** `rev`: сильный валидатор «номер версии»
 * держался бы на инварианте «одна версия — одно содержимое», а любая запись
 * мимо штампа (ручная правка, восстановление из бэкапа, скрипт) молча ломала
 * бы его — клиент получал бы `304` и не видел правку. Хэш тела стоит
 * микросекунды и снимает этот класс отказа; `rev` остаётся для событий,
 * порядка и проверки конфликта.
 *
 * `Cache-Control: private, no-cache` разрешает браузеру хранить копию, но
 * требует ревалидации; подпути (`/history`, `/share`) остаются `no-store`.
 * Коды: 200 — лист; 304 — не изменился; 400 — небезопасный id; 401 — нет
 * сессии; 404 — листа нет.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withOwnedCharacter(request, params, async ({ character }) => {
    const body = JSON.stringify(character);
    const withoutRevision = { ...character } as Record<string, unknown>;
    delete withoutRevision.rev;
    return respondWithEntityTag(
      request,
      body,
      entityTag(JSON.stringify(withoutRevision)),
      'private, no-cache',
    );
  });
}

/**
 * ─── LANDMARK: PUT /api/characters/[id] ─────────────────────────────────────
 * Клиент шлёт частичный патч листа. В теле, кроме данных, приходят служебные
 * поля:
 *   • `__page`  — идентификатор загрузки страницы;
 *   • `__seq`   — монотонный номер правки внутри этой загрузки.
 *
 * Пользователь определяется сессионной cookie, а не телом запроса. Поле
 * `userId` из старых клиентов игнорируется и в файл не попадает.
 *
 * `id` из URL — внешнее значение, из которого строится путь файла, поэтому он
 * проверяется до любых обращений к диску: `..%2Fuser` и подобное — `400`, а не
 * запись в чужой профиль.
 *
 * Патч валидируется схемой редакции поверх текущего листа
 * ([`src/lib/character-payload.ts`](../../../../lib/character-payload.ts)):
 * служебные поля и ключи вне схемы отбрасываются, неверная структура даёт
 * `400` со списком полей, тело больше 1 МБ — `413`.
 *
 * `__page`/`__seq` позволяют отбросить запоздавшую запись: при уходе со
 * страницы keepalive-досылка со свежим снимком и обычный PUT со старыми
 * данными могут прийти в любом порядке, и раньше «побеждал» тот, кто пришёл
 * последним, а не тот, кто сделан последним.
 *
 * Коды ответа:
 *   200 — записано (в т.ч. если запись отброшена как устаревшая);
 *   400 — битое тело, недопустимый id или данные не по схеме;
 *   401 — нет/просрочена сессия;
 *   404 — листа нет;
 *   413 — тело больше лимита;
 *   500 — ошибка чтения/записи файла (клиент повторит: 5xx ретраится).
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const uid = await getSessionUid(request);
  if (!uid) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!isSafeId(id)) {
    return NextResponse.json(
      { error: 'Invalid character id', reason: 'invalid_id' },
      { status: 400 },
    );
  }

  // `If-Match` — версия, на которой клиент сделал правку. Отсутствие пока
  // допустимо: старые клиенты работают, но получают `Warning`; следующий
  // релиз ответит на пропуск `428`.
  const ifMatchHeader = request.headers.get('if-match');
  let ifMatch: IfMatch | undefined;
  if (ifMatchHeader !== null) {
    const parsed = parseIfMatchHeader(ifMatchHeader);
    if (!parsed) {
      return jsonError(
        400,
        'If-Match must be a quoted revision (for example "7") or *.',
        'invalid_if_match',
      );
    }
    ifMatch = parsed;
  }

  // keepalive-запрос при уходе со страницы может прийти без тела —
  // это не повод для 500 со стектрейсом, отвечаем понятным 400.
  const parsedBody = await readJsonObject(request);
  if (!parsedBody.ok) {
    return NextResponse.json(
      {
        error: parsedBody.error,
        reason: parsedBody.reason,
      },
      { status: parsedBody.status },
    );
  }
  const body = parsedBody.body;

  const rawPage = body.__page;
  const rawSeq = body.__seq;
  const writeToken: WriteToken | undefined =
    typeof rawPage === 'string' &&
    rawPage.length > 0 &&
    typeof rawSeq === 'number'
      ? { page: rawPage, seq: rawSeq }
      : undefined;

  // Служебные поля не должны попадать в файл листа. `userId` прилетает от
  // старых клиентов — тоже выбрасываем: владелец берётся из сессии.
  const { __page: _page, __seq: _seq, userId: _ignoredUserId, ...patch } = body;

  const current = await getCharacterFromServer(uid, id);
  if (!current) {
    return NextResponse.json({ error: 'Character not found' }, { status: 404 });
  }

  const gameModule = getCharacterModule(
    current as unknown as Record<string, string>,
  );
  if (!gameModule) {
    return NextResponse.json(
      { error: 'Unknown game module for this sheet', reason: 'unknown_system' },
      { status: 400 },
    );
  }

  const validatedPatch = validateCharacterPatch(
    gameModule,
    current as unknown as Record<string, unknown>,
    patch,
  );
  if (!validatedPatch.ok) {
    return NextResponse.json(
      {
        error: 'Character data does not match the game schema.',
        reason: 'invalid_payload',
        issues: validatedPatch.issues,
      },
      { status: 400 },
    );
  }

  let updated;
  try {
    updated = await updateCharacterOnServer(
      uid,
      id,
      validatedPatch.data as Partial<Character>,
      { writeToken, ifMatch },
    );
  } catch (error) {
    if (error instanceof RevisionMismatchError) {
      // Не 5xx: повторять вслепую нельзя. Лист отдаём целиком, чтобы клиент
      // мог показать диалог или повторить патч без отдельного GET.
      return jsonError(
        409,
        'The sheet was changed by another save.',
        'rev_mismatch',
        undefined,
        { rev: error.rev, character: error.character },
      );
    }
    if (error instanceof QuotaExceededError) {
      return NextResponse.json(
        {
          error: error.message,
          reason: 'quota_exceeded',
          limit: error.reason,
          sheets: error.usage.sheets,
          bytes: error.usage.bytes,
        },
        { status: 409 },
      );
    }
    console.error(`Failed to write character ${id} for ${uid}:`, error);
    return NextResponse.json(
      { error: 'Failed to write character' },
      { status: 500 },
    );
  }

  if (!updated) {
    return NextResponse.json({ error: 'Character not found' }, { status: 404 });
  }

  if (ifMatch) return NextResponse.json(updated);
  // Переходный период: предупреждаем клиента, что защита от конфликта пока
  // не обязательна, но скоро станет.
  return NextResponse.json(updated, {
    headers: {
      Warning:
        '299 - "If-Match is not required yet; it will be required in the next release"',
    },
  });
}

// DELETE: перенести лист в корзину; окончательное удаление — trash/archive API.
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const uid = await getSessionUid(request);
  if (!uid) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!isSafeId(id)) {
    return NextResponse.json(
      { error: 'Invalid character id', reason: 'invalid_id' },
      { status: 400 },
    );
  }

  const trashed =
    (await trashCharacterFromServer(uid, id)) ??
    (await trashArchivedCharacterFromServer(uid, id));
  if (!trashed) {
    return NextResponse.json({ error: 'Character not found' }, { status: 404 });
  }

  return NextResponse.json({
    success: true,
    trashed: true,
    id: trashed.id,
    deletedAt: trashed.deletedAt,
    expiresAt: trashed.expiresAt,
  });
}
