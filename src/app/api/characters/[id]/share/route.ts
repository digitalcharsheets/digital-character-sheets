import { NextResponse } from 'next/server';

import { jsonError, NO_STORE, withOwner } from '@/lib/api/respond';
import {
  DEFAULT_SHARE_EXPIRY_DAYS,
  getShareForCharacter,
  isShareExpiryDays,
  issueShareToken,
  revokeShareForCharacter,
  updateShareForCharacter,
  withOwnedCharacter,
} from '@/lib/characters';
import { logFailure } from '@/lib/log';
import { sharePath } from '@/lib/routes';
import { readJsonObject } from '@/lib/security/payload';
import {
  parseSharePermissions,
  parseSharePermissionsPatch,
} from '@/lib/share-permissions';

/**
 * ─── LANDMARK: SHARE API (/api/characters/[id]/share) ──────────────────────
 * Управление гостевой ссылкой листа: выдать, посмотреть статус, изменить
 * видимость и отозвать. uid берётся только из подписанной cookie, id листа
 * проверяется до диска.
 *
 * Токен возвращается ровно один раз в ответе POST: на диске лежит только
 * SHA-256, поэтому GET не может показать ссылку повторно. Потеряли — значит
 * перевыпустили; старая ссылка при этом умирает. PATCH меняет только права и
 * флаг истории: уже отправленный гостю URL остаётся рабочим.
 *
 * Коды:
 *   200/201 — успех;
 *   400 — небезопасный id, недопустимый срок или права;
 *   401 — нет сессии;
 *   404 — листа нет/он чужой (PATCH — активной ссылки нет);
 *   500 — не удалось прочитать/записать реестр ссылок.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withOwnedCharacter(request, params, async ({ uid, id }) => {
    const share = await getShareForCharacter(uid, id);
    return NextResponse.json(
      share
        ? {
            success: true,
            active: true,
            createdAt: share.createdAt,
            expiresAt: share.expiresAt,
            includeHistory: share.includeHistory,
            permissions: share.permissions,
          }
        : { success: true, active: false },
      { headers: NO_STORE },
    );
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withOwnedCharacter(request, params, async ({ uid, id }) => {
    const parsedBody = await readJsonObject(request);
    if (!parsedBody.ok) {
      return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
    }

    const rawExpiry = parsedBody.body.expiresInDays;
    const expiresInDays =
      rawExpiry === undefined ? DEFAULT_SHARE_EXPIRY_DAYS : rawExpiry;
    if (!isShareExpiryDays(expiresInDays)) {
      return jsonError(
        400,
        'expiresInDays must be 7, 30, 90 or null.',
        'invalid_expiry',
      );
    }

    const rawIncludeHistory = parsedBody.body.includeHistory;
    if (
      rawIncludeHistory !== undefined &&
      typeof rawIncludeHistory !== 'boolean'
    ) {
      return jsonError(
        400,
        'includeHistory must be a boolean.',
        'invalid_include_history',
      );
    }
    const includeHistory = rawIncludeHistory === true;

    const rawPermissions = parsedBody.body.permissions;
    const permissions =
      rawPermissions === undefined
        ? undefined
        : parseSharePermissions(rawPermissions);
    if (rawPermissions !== undefined && !permissions) {
      return jsonError(
        400,
        'permissions must contain only boolean notes, sheetNotes, backstory and quests.',
        'invalid_permissions',
      );
    }

    try {
      const share = await issueShareToken(uid, id, {
        expiresInDays,
        includeHistory,
        ...(permissions ? { permissions } : {}),
      });
      return NextResponse.json(
        {
          success: true,
          token: share.token,
          path: sharePath(share.token),
          createdAt: share.createdAt,
          expiresAt: share.expiresAt,
          includeHistory,
          permissions: share.permissions,
        },
        { status: 201, headers: NO_STORE },
      );
    } catch (cause) {
      logFailure('share.issue.failed', cause, { characterId: id, uid });
      return jsonError(500, 'Failed to create share link.', 'failed');
    }
  });
}

/**
 * Обновить настройки активной ссылки. Токен не меняется, поэтому ссылку не
 * нужно рассылать заново; при отсутствии активной ссылки — 404, чтобы клиент
 * не думал, что настройки сохранены.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withOwnedCharacter(request, params, async ({ uid, id }) => {
    const parsedBody = await readJsonObject(request);
    if (!parsedBody.ok) {
      return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
    }

    const rawPermissions = parsedBody.body.permissions;
    // PATCH меняет только присланные ключи: остальные настройки активной
    // ссылки должны пережить правку.
    const permissions =
      rawPermissions === undefined
        ? undefined
        : parseSharePermissionsPatch(rawPermissions);
    if (rawPermissions !== undefined && !permissions) {
      return jsonError(
        400,
        'permissions must contain only boolean notes, sheetNotes, backstory and quests.',
        'invalid_permissions',
      );
    }

    const rawIncludeHistory = parsedBody.body.includeHistory;
    if (
      rawIncludeHistory !== undefined &&
      typeof rawIncludeHistory !== 'boolean'
    ) {
      return jsonError(
        400,
        'includeHistory must be a boolean.',
        'invalid_include_history',
      );
    }

    if (permissions === undefined && rawIncludeHistory === undefined) {
      return jsonError(
        400,
        'Provide permissions or includeHistory.',
        'no_changes',
      );
    }

    try {
      const share = await updateShareForCharacter(uid, id, {
        ...(permissions ? { permissions } : {}),
        ...(rawIncludeHistory === undefined
          ? {}
          : { includeHistory: rawIncludeHistory }),
      });
      if (!share) {
        return jsonError(404, 'No active share link.', 'share_not_found');
      }
      return NextResponse.json(
        {
          success: true,
          active: true,
          createdAt: share.createdAt,
          expiresAt: share.expiresAt,
          includeHistory: share.includeHistory,
          permissions: share.permissions,
        },
        { headers: NO_STORE },
      );
    } catch (cause) {
      logFailure('share.update.failed', cause, { characterId: id, uid });
      return jsonError(500, 'Failed to update share link.', 'failed');
    }
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withOwner(request, params, async ({ uid, id }) => {
    try {
      // Идемпотентно: даже если ссылки уже нет или лист удалён, ответ успешный.
      await revokeShareForCharacter(uid, id);
      return NextResponse.json({ success: true }, { headers: NO_STORE });
    } catch (cause) {
      logFailure('share.revoke.failed', cause, { characterId: id, uid });
      return jsonError(500, 'Failed to revoke share link.', 'failed');
    }
  });
}
