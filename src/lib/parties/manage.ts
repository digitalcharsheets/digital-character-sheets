import path from 'node:path';

import { publishChange } from '@/lib/events';
import {
  afterDataLock,
  getPartyDir,
  getPartyFile,
  getPartyTrashDir,
  invalidateCachedFile,
  movePath,
  withDataLock,
  writeJsonAtomic,
} from '@/lib/storage';
import { createPartyTrashMeta } from '@/lib/trash';

import { getPartyForMember, requireGm } from './access';
import { parsePartySettings, PartyValidationError } from './record';
import { listPartyRecords, PartyStoreError, updateParty } from './store';
import type { PartyView } from './types';
import { toPartyView } from './views';

/**
 * ─── LANDMARK: PARTY MANAGEMENT ───────────────────────────────────────────
 * Правка карточки стола, архив и удаление. Менять стол может только
 * владелец-gm; `systemId` неизменяем (другая редакция — новый стол). Архив —
 * метка на записи, а не корзина: участники читают стол, но любая мутация
 * получает `403 party_archived`.
 *
 * Удаление — не `rm -rf`: каталог уезжает в `<data-dir>/.trash/parties/
 * <id>-<ts>/` с `meta.json` на 14 дней, как корзина аккаунтов и листов.
 * Владелец восстанавливает стол из корзины сам, пока не истёк срок; участники
 * теряют доступ сразу, потому что каталога в `data/parties` больше нет.
 */

export interface PartyDetailsInput {
  name?: unknown;
  description?: unknown;
  settings?: unknown;
  systemId?: unknown;
}

export type PartyDetailsOutcome =
  | { ok: true; party: PartyView }
  | { ok: false; status: 400 | 403 | 404 | 409; reason: string; error: string };

function invalid(reason: string, error: string): PartyDetailsOutcome {
  return { ok: false, status: 400, reason, error };
}

export async function updatePartyDetails(
  partyId: string,
  actorUid: string,
  input: PartyDetailsInput,
  options: { expectedRev?: number } = {},
): Promise<PartyDetailsOutcome> {
  const membership = await getPartyForMember(partyId, actorUid);
  if (!membership) {
    return {
      ok: false,
      status: 404,
      reason: 'not_found',
      error: 'Party not found.',
    };
  }
  const { party, member } = membership;
  if (!requireGm(party, actorUid)) {
    return {
      ok: false,
      status: 403,
      reason: 'gm_required',
      error: 'Only the GM can edit the party.',
    };
  }
  if (party.archivedAt) {
    return {
      ok: false,
      status: 403,
      reason: 'party_archived',
      error: 'An archived party is read-only.',
    };
  }

  // Редакция — часть идентичности стола: смена редакции это новый стол.
  if (input.systemId !== undefined && input.systemId !== party.systemId) {
    return invalid(
      'system_immutable',
      'The game edition of a party cannot be changed.',
    );
  }

  let name = party.name;
  if (input.name !== undefined) {
    if (typeof input.name !== 'string') {
      return invalid('invalid_name', 'name must be a string.');
    }
    name = input.name.trim();
    if (name.length === 0 || name.length > 80) {
      return invalid('invalid_name', 'name must be 1..80 characters.');
    }
  }

  let description = party.description;
  if (input.description !== undefined) {
    if (
      typeof input.description !== 'string' ||
      input.description.length > 500
    ) {
      return invalid(
        'invalid_description',
        'description must be a string up to 500 characters.',
      );
    }
    description = input.description;
  }

  let settings = party.settings;
  if (input.settings !== undefined) {
    try {
      settings = parsePartySettings(input.settings);
    } catch (error) {
      if (error instanceof PartyValidationError) {
        return invalid('invalid_settings', 'settings are invalid.');
      }
      throw error;
    }
  }

  if (
    input.name === undefined &&
    input.description === undefined &&
    input.settings === undefined &&
    input.systemId === undefined
  ) {
    return invalid('invalid_payload', 'Nothing to update.');
  }

  let saved: Awaited<ReturnType<typeof updateParty>>;
  try {
    saved = await updateParty(
      partyId,
      (current) => ({ ...current, name, description, settings }),
      { expectedRev: options.expectedRev },
    );
  } catch (error) {
    if (error instanceof PartyStoreError && error.code === 'rev_mismatch') {
      return {
        ok: false,
        status: 409,
        reason: 'rev_mismatch',
        error: 'The table changed in another request.',
      };
    }
    throw error;
  }
  if (!saved) {
    return {
      ok: false,
      status: 404,
      reason: 'not_found',
      error: 'Party not found.',
    };
  }
  return { ok: true, party: await toPartyView(saved, member) };
}

/**
 * ─── LANDMARK: PARTY ARCHIVE ───────────────────────────────────────────────
 * Архив ставится меткой `archivedAt`/`archivedBy` и снимается ею же; каталог
 * остаётся в `data/parties`, поэтому участники по-прежнему читают стол, а все
 * мутации отвечают `403 party_archived`. Повторный archive/restore — `409`, а
 * не тихий `200`: иначе два открытых окна расходятся в том, что считают
 * текущим состоянием.
 */
export type PartyLifecycleReason =
  'not_found' | 'gm_required' | 'party_already_archived' | 'party_not_archived';

export type PartyLifecycleOutcome =
  | { ok: true; party: PartyView }
  | {
      ok: false;
      status: 403 | 404 | 409;
      reason: PartyLifecycleReason;
      error: string;
    };

function lifecycleNotFound(): PartyLifecycleOutcome {
  return {
    ok: false,
    status: 404,
    reason: 'not_found',
    error: 'Party not found.',
  };
}

function lifecycleGmRequired(): PartyLifecycleOutcome {
  return {
    ok: false,
    status: 403,
    reason: 'gm_required',
    error: 'Only the owner can change the archive state.',
  };
}

function lifecycleWrongState(archive: boolean): PartyLifecycleOutcome {
  return archive
    ? {
        ok: false,
        status: 409,
        reason: 'party_already_archived',
        error: 'The party is already archived.',
      }
    : {
        ok: false,
        status: 409,
        reason: 'party_not_archived',
        error: 'The party is not archived.',
      };
}

/** Общий путь archive/restore: отличается только целевым состоянием метки. */
async function changePartyArchive(
  partyId: string,
  actorUid: string,
  archive: boolean,
): Promise<PartyLifecycleOutcome> {
  const membership = await getPartyForMember(partyId, actorUid);
  if (!membership) return lifecycleNotFound();
  const { party, member } = membership;
  if (!requireGm(party, actorUid)) return lifecycleGmRequired();
  if (Boolean(party.archivedAt) === archive) {
    return lifecycleWrongState(archive);
  }

  // Состояние перепроверяется под локом записи: между чтением членства и
  // записью стол мог сменить состояние, и второй запрос обязан получить 409.
  let raced = false;
  const saved = await updateParty(partyId, (current) => {
    if (Boolean(current.archivedAt) === archive) {
      raced = true;
      return null;
    }
    if (archive) {
      return {
        ...current,
        archivedAt: new Date().toISOString(),
        archivedBy: actorUid,
      };
    }
    const restored = { ...current };
    delete restored.archivedAt;
    delete restored.archivedBy;
    return restored;
  });
  if (!saved) {
    return raced ? lifecycleWrongState(archive) : lifecycleNotFound();
  }
  return { ok: true, party: await toPartyView(saved, member) };
}

/** Убрать стол в архив; владелец остаётся участником и читает его. */
export async function archiveParty(
  partyId: string,
  actorUid: string,
): Promise<PartyLifecycleOutcome> {
  return changePartyArchive(partyId, actorUid, true);
}

/** Вернуть стол из архива; снимает `archivedAt` и `archivedBy`. */
export async function restoreParty(
  partyId: string,
  actorUid: string,
): Promise<PartyLifecycleOutcome> {
  return changePartyArchive(partyId, actorUid, false);
}

export type DeletePartyOutcome =
  | { ok: true; deletedAt: string }
  | {
      ok: false;
      status: 403 | 404;
      reason: 'not_found' | 'gm_required';
      error: string;
    };

function trashTarget(partyId: string, stamp: string): string {
  return path.join(getPartyTrashDir(), `${partyId}-${stamp}`);
}

/**
 * Общая часть удаления для одиночного DELETE и очистки архива: вызывающий уже
 * держит глобальный лок, поэтому перенос каталога и метаданных не гоняется с
 * восстановлением и очисткой корзины.
 */
async function deletePartyUnderLock(
  partyId: string,
  actorUid: string,
): Promise<DeletePartyOutcome> {
  const membership = await getPartyForMember(partyId, actorUid);
  if (!membership) {
    return {
      ok: false,
      status: 404,
      reason: 'not_found',
      error: 'Party not found.',
    };
  }
  if (!requireGm(membership.party, actorUid)) {
    return {
      ok: false,
      status: 403,
      reason: 'gm_required',
      error: 'Only the owner can delete the party.',
    };
  }

  const dir = getPartyDir(partyId);
  const file = getPartyFile(partyId);
  if (!dir || !file) {
    return {
      ok: false,
      status: 404,
      reason: 'not_found',
      error: 'Party not found.',
    };
  }

  const now = new Date();
  const deletedAt = now.toISOString();
  const stamp = deletedAt.replace(/[:.]/g, '-');

  // movePath создаёт каталог назначения и EXDEV-безопасен; EEXIST/ENOTEMPTY
  // пробрасываются, поэтому при совпадении имени берём новый суффикс.
  let target = trashTarget(partyId, stamp);
  try {
    await movePath(dir, target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code !== 'EEXIST' && code !== 'ENOTEMPTY') throw error;
    target = trashTarget(
      partyId,
      `${stamp}-${Math.random().toString(36).slice(2, 6)}`,
    );
    await movePath(dir, target);
  }
  invalidateCachedFile(file);
  afterDataLock(() => publishChange({ type: 'party', partyId, topics: [] }));

  // Метаданные общие с очисткой корзины: форма метки и срок хранения живут
  // в одном месте, иначе партия могла бы пережить собственный expiresAt.
  const meta = createPartyTrashMeta(partyId, {
    now: now.getTime(),
    name: membership.party.name,
    ownerUid: membership.party.ownerUid,
  });
  await writeJsonAtomic(path.join(target, 'meta.json'), meta);
  return { ok: true, deletedAt: meta.deletedAt };
}

/** Удалить стол в корзину. Owner-only; участники и инвайты исчезают вместе с
 * каталогом. `deletedAt` возвращается, чтобы API показал срок восстановления. */
export async function deleteParty(
  partyId: string,
  actorUid: string,
): Promise<DeletePartyOutcome> {
  return withDataLock(() => deletePartyUnderLock(partyId, actorUid));
}

/**
 * Очистить архив владельца: каждый его архивный стол уезжает в корзину на
 * общий срок. Чужие столы и активные столы не трогаем — архив многопользова-
 * тельский, а «очистить архив» относится к тому, чем человек владеет.
 */
export async function trashArchivedParties(actorUid: string): Promise<number> {
  return withDataLock(async () => {
    const archived = (await listPartyRecords()).filter(
      (party) => party.ownerUid === actorUid && party.archivedAt,
    );
    let removed = 0;
    for (const party of archived) {
      const outcome = await deletePartyUnderLock(party.id, actorUid);
      if (outcome.ok) removed += 1;
    }
    return removed;
  });
}
